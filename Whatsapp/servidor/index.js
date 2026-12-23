import crypto from 'node:crypto'
import { finished } from 'node:stream/promises'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import express from 'express'
import {
  ALERTAS_CRM,
  BACKUP_CLAVE,
  CONSERVAR_EDICIONES,
  DATA_DIR,
  CONSERVAR_ELIMINADOS,
  DETRAS_DE_PROXY,
  HOST,
  LOGIN_CONFIGURADO,
  MEDIA_MAX_BYTES,
  SUBIDA_MAX_BYTES,
  SUBIDA_MAX_MB,
  MEDIA_MAX_MB,
  numeroLinea,
  ORIGENES_CRM,
  VENTANA_DIAS,
  PUERTO,
  SOLO_ESTA_PC,
  WEB_DIR,
} from './src/config.js'
import { abrirDescarga, esperarTurno, estadoRespaldo, pausarDescargas, seEstaBajando, seguirDescargas } from './src/descargas.js'
import { agentes, emitir, log, marcarViendo, ocupanteDe, suscribir, ultimosLogs } from './src/eventos.js'
import { ARRANQUE, CIERRE, copiarRegistroALaNube, diagnosticoArranque, guardarRegistro } from './src/registroNube.js'
import { cerrarSesion, exigirCabecera, exigirEscritura, exigirLinea, exigirSesion, iniciarSesion, sesionActual, sinUsuario } from './src/auth.js'
import { vigilarAlertas } from './src/alertas.js'
import { vigilarRespaldoMensajes, vistaRespaldoMensajes } from './src/respaldoMensajes.js'
import { anotarParte, desdeRespaldoLocal, empezarRespaldo, partirRespaldo, registrarRespaldoLocal, respaldosPendientes, vigilarRespaldoLocal, vistaRespaldoLocal } from './src/respaldoLocal.js'
import { crearCifrador, descifrarArchivo, esRespaldoCifrado } from './src/cifradoFlujo.js'
import { auditar, ultimasAcciones } from './src/auditoria.js'
import { buscarMensaje, buscarMensajes, cerrarAlmacen, claveMedia, config, iniciarAlmacen, listarChats, listarMensajes, organizarCarpetas, paginaDeMensajes, setConfig, usoAlmacenamiento, vistaMensaje } from './src/almacen.js'
import * as wa from './src/whatsapp.js'
import * as crm from './src/crm.js'
import { rutasBot } from './src/bot.js'
import { esDeSofia, sofiaVisto } from './src/sofia.js'
import { vistaSofia } from './src/sofiaEstado.js'
import { claveFoto, recuperarFoto } from './src/fotos.js'
import { DONDE, leer as leerGuardado, servir } from './src/archivos.js'
import { aMp3, enviarConRango } from './src/audio.js'
import { exportarConArchivos, nombreArchivo, textoDeChat, zipEnVivo } from './src/exportar.js'
import { importarRespaldo } from './src/importar.js'
import { cerrarLecturaAlApagar, guardarEstadoNube, reabrirLecturaAlEncender, registrarCrm, soltarServidor, tomarServidor } from './src/nube.js'

// Freno de seguridad: accesible desde otras PC o desde internet, sin login cualquiera
// podría escribir con el número de la concesionaria. En ese caso no se arranca.
if (!SOLO_ESTA_PC && !LOGIN_CONFIGURADO) {
  console.error(
    `HOST=${HOST} deja el panel abierto a otras computadoras, pero el login con el CRM no está configurado.
` +
      'Definí SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY (ver Whatsapp/docs/SERVIDOR.md), o volvé a HOST=127.0.0.1.',
  )
  process.exit(1)
}

// libsignal (el cifrado que usa Baileys) escribe en la consola cada sesión que cierra o
// renueva, con las claves adentro. Es normal, no sirve para nada en los registros y no
// conviene que las claves queden en un archivo.
const RUIDO_SIGNAL = /^(Closing (open )?session|Removing old closed session|Session already (closed|open)|Decrypted message with closed session|Migrating session)/
for (const metodo of ['log', 'info', 'warn']) {
  const original = console[metodo].bind(console)
  console[metodo] = (...args) => (typeof args[0] === 'string' && RUIDO_SIGNAL.test(args[0]) ? undefined : original(...args))
}

const INICIO = Date.now()
const app = express()
app.disable('x-powered-by')
// Solo detrás de un proxy (Cloudflare Tunnel, nginx) se cree lo que el proxy informa
// sobre https y la IP. Sin proxy, cualquiera podría inventarse esas cabeceras.
app.set('trust proxy', DETRAS_DE_PROXY)
app.use(express.json({ limit: '1mb' }))
// El panel solo se puede mostrar embebido dentro del CRM, nunca en una página ajena.
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', `frame-ancestors 'self' ${ORIGENES_CRM.join(' ')}`.trim())
  next()
})
// El panel siempre se pide de nuevo: tras una actualización del servidor nadie queda con
// el app.js viejo guardado en el navegador.
// El panel lleva su versión en los enlaces a app.js y a los .css (app.js?v=…). Cloudflare
// hace que el navegador guarde esos archivos hasta 4 horas: sin esto, después de una
// actualización un navegador quedaba con el HTML nuevo y el código viejo (y se veía distinto
// según la PC). Con la versión en el enlace, cuando el código cambia se baja el nuevo.
const versionPanel = (() => {
  const h = crypto.createHash('sha1')
  for (const f of ['app.js', 'globos.js', 'app.css', 'base.css', 'whatsapp.css']) {
    try {
      h.update(fs.readFileSync(path.join(WEB_DIR, f)))
    } catch {
      // Si falta alguno, la versión sale igual con los demás.
    }
  }
  return h.digest('hex').slice(0, 12)
})()
const htmlPanel = fs
  .readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8')
  .replace(/(src|href)="((?:app|globos|base|whatsapp)\.(?:js|css))"/g, `$1="$2?v=${versionPanel}"`)
app.get(['/', '/index.html'], (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(htmlPanel))
app.use(express.static(WEB_DIR, { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }))
// Se cerró la sesión del CRM con el respaldo bajando: queda en pausa. Llega sin sesión ni cabecera
// (el CRM ya salió), así que la llave es el id, que solo conoce el navegador que lo está bajando.
app.post('/api/exportar/pausar', (req, res) => {
  if (pausarDescargas(String(req.query.id || ''))) log('aviso', 'Respaldo en pausa', 'Se cerró la sesión del CRM mientras bajaba. Se sigue desde el botón "Pausado".')
  res.status(204).end()
})
app.use('/api', exigirCabecera)

/** Envuelve un handler: devuelve JSON con lo que retorna, o { error } con el mensaje. */
const ruta = (fn) => async (req, res) => {
  try {
    const resultado = await fn(req, res)
    if (resultado !== undefined && !res.headersSent) res.json(resultado)
  } catch (err) {
    if (!res.headersSent) res.status(err.status || 400).json({ error: err.message, ...(err.datos || {}) })
  }
}

function chatId(req) {
  const id = req.params.id
  if (!/^[\w.+-]+@(s\.whatsapp\.net|lid|g\.us)$/.test(id || '')) throw Object.assign(new Error('Chat inválido'), { status: 400 })
  return id
}

/**
 * Una acción que cambia algo: además de responder, queda en la auditoría (quién, qué,
 * cuándo, en qué chat, desde qué IP). `detalle` arma lo que vale la pena guardar, nunca
 * el contenido de los mensajes.
 */
const accion = (nombre, fn, detalle = () => ({})) =>
  ruta(async (req, res) => {
    const id = req.params.id ? chatId(req) : null
    try {
      const r = await fn(req, res)
      auditar({ req, accion: nombre, chatId: id, detalle: detalle(req, r) || {} })
      return r
    } catch (err) {
      auditar({ req, accion: nombre, resultado: 'error', chatId: id, detalle: { error: err.message } })
      throw err
    }
  })

const binario = express.raw({ type: () => true, limit: SUBIDA_MAX_BYTES })
function archivoDe(req) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error('No llegó ningún archivo')
  return req.body
}

/* Público: lo único de /api que responde sin haber entrado */

// Para el monitoreo (Task Scheduler, un vigía externo): si el servicio está vivo y la
// línea conectada. No da datos de la cuenta.
app.get('/api/salud', (req, res) => {
  const { conexion, desde } = wa.estadoConexion(null)
  res.status(conexion === 'conectado' ? 200 : 503).json({
    ok: conexion === 'conectado',
    conexion,
    desdeSeg: Math.round((Date.now() - desde) / 1000),
    activoSeg: Math.round((Date.now() - INICIO) / 1000),
    // Con qué línea corre: el CRM que tiene configurado este servidor (VITE_WHATSAPP_PANEL_URL)
    // la anota para su vista sin conexión. Es el número de la concesionaria, no un secreto.
    linea: numeroLinea() || null,
  })
})
// Desde qué sitios puede llegar la sesión del CRM (el panel embebido solo acepta esos).
app.get('/api/publico', (req, res) => res.json({ origenesCrm: ORIGENES_CRM }))
app.post('/api/sesion', iniciarSesion)
app.post('/api/sesion/salir', cerrarSesion)

// Solo para la app de escritorio de esta PC (Whatsapp/escritorio): estado de la línea y el
// QR, sin login del CRM. Exige la clave que la app genera en cada arranque (WA_CLAVE_LOCAL)
// y que el pedido salga de esta misma PC, no por el túnel. Para cualquier otro no existe.
const CLAVE_LOCAL = Buffer.from(process.env.WA_CLAVE_LOCAL || '')
const esDeEstaPc = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.get('cf-connecting-ip') && !req.get('x-forwarded-for')
app.get('/api/local/estado', (req, res) => {
  const deEstaPc = esDeEstaPc(req)
  const clave = Buffer.from(String(req.get('x-nf-local') || ''))
  if (!CLAVE_LOCAL.length || !deEstaPc || clave.length !== CLAVE_LOCAL.length || !crypto.timingSafeEqual(clave, CLAVE_LOCAL)) {
    return res.status(404).json({ error: 'Ruta inexistente' })
  }
  const { conexion, desde, qr, numeroLinea: linea, rechazo, yo } = wa.estadoConexion({ linea: true })
  res.json({ conexion, desde, qr, numeroLinea: linea, rechazo, telefono: yo?.telefono || null, nombre: yo?.nombre || null })
})

// El bot de respuestas automáticas (otro programa, en esta misma PC) habla con el CRM por
// acá: exige WA_BOT_SECRETO y que el pedido salga de esta PC, no por el túnel. Sin el
// secreto configurado, la ruta no existe.
const SECRETO_BOT = Buffer.from(process.env.WA_BOT_SECRETO || '')
function exigirBot(req, res, next) {
  const clave = Buffer.from(String(req.get('authorization') || '').replace(/^Bearer\s+/i, ''))
  if (!SECRETO_BOT.length || !esDeEstaPc(req) || clave.length !== SECRETO_BOT.length || !crypto.timingSafeEqual(clave, SECRETO_BOT)) {
    return res.status(404).json({ error: 'Ruta inexistente' })
  }
  req.usuario = null
  next()
}
app.use('/api/bot', exigirBot, rutasBot({ ruta, accion }))

// Todo lo demás exige haber entrado desde el CRM.
app.use('/api', exigirSesion)
app.get('/api/sesion', ruta((req) => sesionActual(req)))

/* Quién más está usando el panel */
app.get('/api/agentes', ruta(() => agentes()))
app.post('/api/viendo', ruta((req) => marcarViendo(req.body?.pestana, req.body?.chatId || null, { forzar: !!req.body?.forzar })))

// Un chat lo atiende una sola persona: mientras otra lo tiene abierto, no se puede mandar,
// archivar ni cambiar nada en él (solo mirar la presencia, que no toca el chat).
const SIN_BLOQUEO = new Set(['presencia'])
app.use('/api/chats/:id', (req, res, next) => {
  if (req.method === 'GET' || !req.usuario || SIN_BLOQUEO.has(req.path.split('/')[1])) return next()
  const ocupante = ocupanteDe(req.params.id, req.usuario.id)
  if (!ocupante) return next()
  res.status(423).json({ error: `${ocupante.nombre} está atendiendo este chat: mientras tanto no se puede cambiar nada.`, ocupado: ocupante })
})
// Los mensajes de Sofía son de otra línea: no se les contesta, reacciona, reenvía ni borra desde acá.
app.use('/api/chats/:id', (req, res, next) => {
  if (req.method === 'GET') return next()
  // Rutas /salida/:msgId/... y /media/:msgId/...: el id es el segundo tramo (puede venir codificado).
  const enRuta = req.path.split('/')[2]
  let decodificado = enRuta
  try { decodificado = enRuta && decodeURIComponent(enRuta) } catch { /* queda como vino */ }
  const ids = [decodificado, req.body?.id, req.body?.citadoId, ...(Array.isArray(req.body?.ids) ? req.body.ids : [])]
  if (ids.some(esDeSofia)) return res.status(400).json({ error: 'Ese mensaje es de la charla con el asistente: no se puede usar desde esta línea.' })
  next()
})

/* Estado y conexión */
app.get('/api/eventos', async (req, res) => {
  suscribir(req, res)
  // Si tiene un respaldo sin terminar (entró de nuevo, prendió la PC), lo ve enseguida.
  // Van los de todas sus PCs: cada panel mira el suyo.
  for (const respaldo of await respaldosPendientes(duenoRespaldo(req)).catch(() => [])) if (!res.destroyed) res.write(`event: exportacion\ndata: ${JSON.stringify(estadoRespaldo(respaldo))}\n\n`)
})
// Lo que el panel necesita saber de la configuración del servidor (límite de archivos y
// la definición de privacidad: si se conservan los eliminados y las ediciones).
const configPublica = () => ({ ...config(), mediaMaxMb: MEDIA_MAX_MB, subidaMaxMb: SUBIDA_MAX_MB, conservarEliminados: CONSERVAR_ELIMINADOS, conservarEdiciones: CONSERVAR_EDICIONES, ventanaDias: VENTANA_DIAS, crm: crm.CRM_CONFIGURADO, respaldoCifrado: Boolean(BACKUP_CLAVE) })
app.get('/api/estado', ruta((req) => ({ ...wa.estadoConexion(req.usuario), config: configPublica() })))
app.get('/api/log', exigirLinea, ruta(() => ultimosLogs()))
app.get('/api/auditoria', exigirLinea, ruta((req) => ultimasAcciones(Math.min(Number(req.query.limite) || 100, 500))))
app.get('/api/almacenamiento', ruta(() => usoAlmacenamiento()))
// Estado de Sofía (asistente con IA): conexión del bot, uso del cupo y recuento de lo que atendió.
app.get('/api/sofia', ruta(() => vistaSofia()))
// "Descargar multimedia al llegar" lo puede pausar cualquier usuario (para no guardar
// archivos de más); el resto de las preferencias, solo quien maneja la línea.
const PREFS_PARA_TODOS = ['descargarMedia']
const exigirPreferencias = (req, res, next) =>
  Object.keys(req.body || {}).every((k) => PREFS_PARA_TODOS.includes(k)) ? next() : exigirLinea(req, res, next)
app.post('/api/config', exigirPreferencias, accion('preferencias', (req) => {
  setConfig(req.body || {})
  const c = configPublica()
  emitir('config', c)
  return c
}, (req) => ({ cambios: req.body })))
app.post('/api/desvincular', exigirLinea, accion('desvincular', async () => {
  await wa.desvincular()
  return { ok: true }
}))
app.post('/api/reconectar', exigirLinea, accion('reconectar', async () => {
  await wa.reconectar()
  return { ok: true }
}))
app.post('/api/sincronizar-chats', exigirEscritura, accion('sincronizar_chats', () => wa.sincronizarChats()))
app.post('/api/sincronizar-grupos', exigirEscritura, accion('sincronizar_grupos', () => wa.sincronizarGrupos()))

/* Chats y mensajes */
app.get('/api/chats', ruta(() => listarChats()))
// Búsqueda de texto. Sin `chat` busca en todas las conversaciones.
app.get('/api/buscar', ruta((req) => buscarMensajes(req.query.q, { jid: req.query.chat || null, desde: req.query.desde, limite: req.query.limite })))
app.post('/api/chats', exigirEscritura, accion('abrir_chat', async (req) => ({ id: await wa.abrirChat(req.body?.telefono) }), (req, r) => ({ chat: r.id })))
// Por páginas: los últimos `limite` (400), o los anteriores al mensaje `antes`.
app.get('/api/chats/:id/mensajes', ruta((req) => paginaDeMensajes(chatId(req), { limite: req.query.limite, antes: req.query.antes || null })))
// Un mensaje suelto (por ejemplo, el citado en una respuesta que no está en la página).
app.get('/api/chats/:id/mensajes/:msgId', ruta((req) => {
  const m = buscarMensaje(chatId(req), req.params.msgId)
  if (!m) throw Object.assign(new Error('El mensaje no está guardado'), { status: 404 })
  return vistaMensaje(m)
}))
// Exportar: un chat como .txt (cualquiera que lo puede ver) o todos en un .zip (solo administradores).
// El contenido no va a la auditoría: solo queda quién exportó y cuándo.
/*
 * Exportar con los archivos (?archivos=1): un .zip con una carpeta por chat (número y
 * nombre) con el texto y las fotos, audios, videos, stickers y documentos descargados. Sale
 * de a un archivo por vez mientras se arma, así que la descarga empieza enseguida.
 */
const leerMedia = (jid, m) => leerGuardado(claveMedia(jid, m.media.archivo))
async function exportarZip(req, res, chats, nombre, { cifrarCon = null, mensajesDe = listarMensajes, avance, descarga } = {}) {
  res.attachment(nombre).type(cifrarCon ? 'application/octet-stream' : 'application/zip')
  res.setHeader('Cache-Control', 'no-store')
  // Con clave, el .zip sale cifrado de a trozos (src/cifradoFlujo.js): nunca pasa sin cifrar por la red ni por el disco.
  const cifrador = cifrarCon ? crearCifrador(cifrarCon) : null
  if (cifrador) {
    cifrador.pipe(res)
    res.on('close', () => cifrador.destroy()) // si se cancela la descarga, se frena todo
  }
  const turno = descarga && (() => esperarTurno(descarga, { latido: () => cifrador?.latido(), cortada: () => res.destroyed }))
  const zip = zipEnVivo(cifrador || res, { turno })
  try {
    const r = await exportarConArchivos(zip, chats, { mensajesDe, leerMedia, avance })
    await zip.terminar()
    // Con cifrado, "terminó" es cuando salió el último byte: recién ahí cuenta como respaldo hecho.
    if (cifrador) await finished(res)
    return { chats: chats.length, ...r }
  } catch (err) {
    // La descarga ya empezó: no se puede avisar con un error, se corta.
    cifrador?.destroy()
    res.destroy(err)
    throw err
  }
}
const hoyIso = () => new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD

app.get('/api/chats/:id/exportar', accion('exportar_chat', async (req, res) => {
  const jid = chatId(req)
  const chat = listarChats().find((c) => c.id === jid)
  if (!chat) throw Object.assign(new Error('El chat no está guardado'), { status: 404 })
  if (req.query.archivos === '1') {
    await exportarZip(req, res, [chat], nombreArchivo(`Chat de WhatsApp con ${chat.nombre} ${hoyIso()}`, 'zip'))
    return
  }
  res.attachment(nombreArchivo(`Chat de WhatsApp con ${chat.nombre}`, 'txt')).type('text/plain; charset=utf-8').send(textoDeChat(chat, listarMensajes(jid)))
}))
/*
 * Cargar un respaldo (.zip o .rar, ver src/importar.js). Se sube de a partes (el túnel no
 * deja pasar archivos enormes en un solo pedido), se junta en DATA_DIR/importar y se
 * procesa en segundo plano: el avance y el resultado llegan por el canal en vivo
 * (evento "importacion"). Uno por vez, y solo los que manejan la línea.
 */
const DIR_IMPORTAR = path.join(DATA_DIR, 'importar')
let importando = null
// Lo que quedó de una carga cortada a la mitad (se cerró la pestaña, se apagó la PC).
fs.rmSync(DIR_IMPORTAR, { recursive: true, force: true })
const subidaDe = (id) => {
  if (!/^[a-z0-9]{8,40}$/i.test(String(id || ''))) throw Object.assign(new Error('Carga inválida'), { status: 400 })
  return path.join(DIR_IMPORTAR, `${id}.subida`)
}
app.post('/api/importar/parte', exigirLinea, binario, ruta((req) => {
  if (importando) throw Object.assign(new Error('Ya se está cargando un respaldo. Esperá a que termine.'), { status: 409 })
  const archivo = subidaDe(req.query.id)
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw Object.assign(new Error('La parte llegó vacía'), { status: 400 })
  fs.mkdirSync(DIR_IMPORTAR, { recursive: true })
  if (Number(req.query.n) === 0) fs.writeFileSync(archivo, req.body)
  else if (fs.existsSync(archivo)) fs.appendFileSync(archivo, req.body)
  else throw Object.assign(new Error('Se perdió la carga: volvé a empezar'), { status: 409 })
  return { bytes: fs.statSync(archivo).size }
}))
app.post('/api/importar/procesar', exigirLinea, accion('importar_respaldo', (req) => {
  if (importando) throw Object.assign(new Error('Ya se está cargando un respaldo. Esperá a que termine.'), { status: 409 })
  const id = String(req.body?.id || '')
  const archivo = subidaDe(id)
  if (!fs.existsSync(archivo)) throw Object.assign(new Error('No llegó el archivo: volvé a cargarlo'), { status: 404 })
  const nombre = String(req.body?.nombre || '').slice(0, 200)
  const quien = req.usuario?.nombre || null
  importando = { nombre, desde: Date.now() }
  const carpetaTmp = path.join(DIR_IMPORTAR, `${id}-descomprimido`)
  emitir('importacion', { estado: 'cargando', nombre })
  ;(async () => {
    try {
      // Un respaldo local (.enc) viene cifrado: se descifra de a trozos a un .zip temporal y se carga ese.
      let aCargar = archivo
      if (esRespaldoCifrado(archivo)) {
        if (!BACKUP_CLAVE) throw new Error('El respaldo está cifrado y falta WA_BACKUP_CLAVE en el servidor.')
        aCargar = `${archivo}.zip`
        emitir('importacion', { estado: 'cargando', nombre, paso: 0, total: 1, chat: 'Descifrando…' })
        await descifrarArchivo(archivo, aCargar, BACKUP_CLAVE)
      }
      const r = await importarRespaldo(aCargar, {
        nombreArchivo: nombre.replace(/\.enc$/i, '.zip'),
        nombrePropio: wa.estadoConexion(null).yo?.nombre || '',
        carpetaTmp,
        avance: (a) => emitir('importacion', { estado: 'cargando', nombre, ...a }),
      })
      log('ok', 'Respaldo cargado', `${nombre} · ${r.mensajes} mensajes y ${r.archivos} archivos en ${r.chats} chats · ${r.yaEstaban} ya estaban${r.salteados.length ? ` · ${r.salteados.length} chats salteados` : ''}${quien ? ` (${quien})` : ''}`)
      emitir('importacion', { estado: 'listo', nombre, resumen: r })
    } catch (err) {
      log('aviso', 'No se pudo cargar el respaldo', `${nombre} · ${err.message}`)
      emitir('importacion', { estado: 'error', nombre, error: err.message })
    } finally {
      importando = null
      fs.rmSync(archivo, { force: true })
      fs.rmSync(`${archivo}.zip`, { force: true })
      fs.rmSync(carpetaTmp, { recursive: true, force: true })
    }
  })()
  return { ok: true }
}, (req) => ({ nombre: String(req.body?.nombre || '').slice(0, 200) })))
// Todos los chats = el respaldo LOCAL (src/respaldoLocal.js): al pedirlo se anota en la base (sin esperar a
// que termine la descarga) y de ahí sale el aviso si pasan días sin ninguno.
const resumenDeExportacion = (chats, mensajesDe) => {
  let mensajes = 0
  let hasta = 0
  let bytes = 0
  for (const c of chats) {
    const lista = mensajesDe(c.id)
    mensajes += lista.length
    for (const m of lista) {
      if (m.ts > hasta) hasta = m.ts
      if (m.media?.estado === 'ok' && m.media.archivo) bytes += m.media.tamano || 0
    }
  }
  return { chats: chats.length, mensajes, hasta, bytes }
}
// El primer respaldo local es completo (todos los chats con sus archivos); los siguientes traen solo lo nuevo desde
// el último que terminó de bajarse, repitiendo 2 días. Siempre va cifrado con WA_BACKUP_CLAVE, igual que el de la nube. Sin la clave no se hace: nunca sale uno sin cifrar.
// Se abre con "Cargar respaldo" en el panel o con `npm run descifrar-respaldo`.
// Lo puede bajar cualquiera que entra a la bandeja (ya ve esos chats); cargar uno sigue siendo de administradores.
// Sale en partes: el panel pide empezar (o seguir) y después baja cada parte que falta. Cada PC
// (`pc`, el navegador) baja y sigue el suyo, también con el mismo usuario: así la copia queda entera en cada una.
const duenoRespaldo = (req) => req.usuario?.id || 'local'
const avisarRespaldo = (dueno, datos) => emitir('exportacion', (u) => ((u?.id || 'local') === dueno ? datos : undefined))
app.post('/api/exportar/iniciar', ruta(async (req) => {
  if (!BACKUP_CLAVE) throw Object.assign(new Error('Falta WA_BACKUP_CLAVE en la configuración del servidor: el respaldo local va siempre cifrado.'), { status: 400 })
  const pc = String(req.body?.pc || '')
  if (!/^[a-z0-9]{16,64}$/i.test(pc)) throw new Error('Navegador inválido')
  const dueno = duenoRespaldo(req)
  let r = (await respaldosPendientes(dueno)).find((x) => x.pc === pc)
  if (r && seEstaBajando(r.id)) return { id: r.id, partes: r.partes.length, faltan: [], bajando: !seguirDescargas(r.id) }
  if (!r) {
    const desde = await desdeRespaldoLocal(pc)
    const mensajesDe = desde ? (id) => listarMensajes(id).filter((m) => m.ts >= desde) : listarMensajes
    const chats = desde ? listarChats().filter((c) => mensajesDe(c.id).length) : listarChats()
    const resumen = resumenDeExportacion(chats, mensajesDe)
    const registro = await registrarRespaldoLocal({ ...resumen, desde, pc, usuario: req.usuario?.nombre || null, conArchivos: true, cifrado: true })
    r = await empezarRespaldo({ usuarioId: dueno, ts: registro?.ts || new Date().toISOString(), pc, desde, total: resumen.bytes, partes: partirRespaldo(chats.flatMap((c) => mensajesDe(c.id)), desde) })
  }
  return { id: r.id, partes: r.partes.length, faltan: r.partes.map((_, n) => n).filter((n) => !r.hechas.includes(n)) }
}))
app.get('/api/exportar', accion('exportar_chats', async (req, res) => {
  const dueno = duenoRespaldo(req)
  const respaldo = (await respaldosPendientes(dueno)).find((x) => x.id === req.query.id)
  const n = Number(req.query.parte)
  const parte = respaldo && !respaldo.hechas.includes(n) && respaldo.partes[n]
  if (!parte) throw Object.assign(new Error('Esa parte del respaldo ya se bajó o no existe.'), { status: 404 })
  const mensajesDe = (id) => listarMensajes(id).filter((m) => (m.ts || 0) >= parte.desde && (m.ts || 0) < parte.hasta)
  // Los chats sin ningún mensaje van en la primera parte del respaldo completo.
  const vacios = n === 0 && !respaldo.desde
  const chats = listarChats().filter((c) => mensajesDe(c.id).length || (vacios && !listarMensajes(c.id).length))
  const dos = (x) => String(x).padStart(2, '0')
  const dia = (fecha) => new Date(fecha).toLocaleDateString('sv-SE')
  const nombre = `Respaldo de WhatsApp Neifert ${dia(respaldo.ts)}${respaldo.desde ? ` (desde ${dia(respaldo.desde * 1000)})` : ''}${respaldo.partes.length > 1 ? ` - parte ${dos(n + 1)} de ${dos(respaldo.partes.length)}` : ''}.enc`
  // El servidor manda al ritmo en que el navegador recibe: lo enviado es lo descargado.
  const avisar = () => avisarRespaldo(dueno, estadoRespaldo(respaldo))
  const descarga = abrirDescarga({
    respaldo,
    parte: n,
    avisar,
    cortar: () => res.destroy(),
    salida: () => (res.writableNeedDrain ? res.socket?.bytesWritten ?? null : null),
  })
  let ultimoAviso = Date.now()
  const avance = (bytes) => {
    descarga.hechos += bytes
    if (Date.now() - ultimoAviso < 1000) return
    ultimoAviso = Date.now()
    avisar()
  }
  avisar()
  try {
    const r = await exportarZip(req, res, chats, nombre, { cifrarCon: BACKUP_CLAVE, mensajesDe, avance, descarga })
    await anotarParte(respaldo, n, r)
  } finally {
    descarga.cerrar()
    if (respaldo.hechas.length === respaldo.partes.length) avisarRespaldo(dueno, { estado: 'lista', partes: respaldo.partes.length, pc: respaldo.pc })
    else avisar()
  }
}, (req) => ({ parte: Number(req.query.parte) + 1 })))
// Estado de los respaldos. El de la nube (src/respaldoMensajes.js) se hace solo: no se puede pedir a mano.
app.get('/api/respaldo/mensajes', exigirLinea, ruta(async () => ({ ...vistaRespaldoMensajes(), local: await vistaRespaldoLocal() })))
// Archivar, fijar, silenciar y marcar como no leído. Viaja al celular vía chatModify.
app.get('/api/chats/:id/info', ruta((req) => wa.fichaChat(chatId(req))))
app.post('/api/chats/:id/reenviar', exigirEscritura, accion('reenviar', (req) => wa.reenviarMensajes(chatId(req), req.body?.ids, req.body?.destinos), (req) => ({ mensajes: req.body?.ids?.length || 0, destinos: req.body?.destinos })))
app.post('/api/chats/:id/salir', exigirLinea, accion('salir_grupo', (req) => wa.salirDelGrupo(chatId(req))))
// Borra el chat del respaldo (mensajes, archivos en R2, foto). En el celular sigue estando.
app.post('/api/chats/:id/borrar', exigirLinea, accion('borrar_chat', (req) => wa.borrarChat(chatId(req)), (req, r) => r))
app.post('/api/chats/:id/marca', exigirEscritura, accion('marca', (req) => wa.cambiarMarca(chatId(req), req.body?.accion, req.body?.valor ?? null), (req) => ({ marca: req.body?.accion, valor: req.body?.valor ?? null })))
app.post('/api/chats/:id/leido', exigirEscritura, ruta(async (req) => {
  sofiaVisto(chatId(req))
  await wa.confirmarLectura(chatId(req))
  return { ok: true }
}))
// Los envíos devuelven { id, enCola }: sin conexión el mensaje queda en la bandeja de salida.
app.post('/api/chats/:id/texto', exigirEscritura, accion('enviar_texto', (req) => wa.enviarTexto(chatId(req), req.body?.texto, req.body?.citadoId, req.body?.menciones), (req, r) => ({ mensaje: r.id, enCola: !!r.enCola, largo: String(req.body?.texto || '').length })))
app.post('/api/chats/:id/contacto', exigirEscritura, accion('enviar_contacto', (req) => wa.enviarContactos(chatId(req), req.body?.contactos, req.body?.citadoId), (req, r) => ({ mensaje: r.id, enCola: !!r.enCola, contactos: (req.body?.contactos || []).length })))
app.post('/api/chats/:id/producto', exigirEscritura, accion('enviar_producto', (req) => wa.enviarProducto(chatId(req), req.body?.id), (req, r) => ({ mensaje: r.id, producto: req.body?.id })))
app.post('/api/chats/:id/catalogo-web', exigirEscritura, accion('enviar_catalogo_web', (req) => wa.enviarCatalogoWeb(chatId(req), req.body?.cual, req.body?.texto), (req, r) => ({ mensaje: r.id, cual: req.body?.cual })))
app.post('/api/chats/:id/catalogo', exigirEscritura, accion('enviar_catalogo', (req) => wa.enviarCatalogo(chatId(req), req.body?.texto), (req, r) => ({ mensaje: r.id })))
// Catálogo de WhatsApp Business y respuestas rápidas: los mismos del celular.
app.get('/api/catalogo', ruta((req) => wa.catalogo({ fresco: req.query.fresco === '1' })))
// Los autos de la página web: se listan y se mandan como tarjeta con el enlace a su ficha.
app.get('/api/vehiculos-web', ruta(() => wa.vehiculosWeb()))
app.get('/api/vehiculos-web/:id/foto', ruta(async (req, res) => {
  const jpg = await wa.fotoVehiculoWeb(req.params.id)
  if (!jpg) throw Object.assign(new Error('Sin foto'), { status: 404 })
  res.set('Cache-Control', 'private, max-age=86400').type('image/jpeg').send(jpg)
}))
app.post('/api/chats/:id/vehiculo-web', exigirEscritura, accion('enviar_vehiculo_web', (req) => wa.enviarVehiculoWeb(chatId(req), req.body?.id), (req, r) => ({ mensaje: r.id, vehiculo: req.body?.id })))
app.get('/api/respuestas', ruta(() => wa.listarRespuestasRapidas()))
// Las respuestas rápidas son las mismas para todos (y las del celular): las cambia un administrador
// ("Administrar respuestas", en el botón de respuestas rápidas del chat).
app.post('/api/respuestas/traer', exigirLinea, accion('traer_respuestas', () => wa.cargarRespuestasRapidas()))
app.post('/api/respuestas', exigirLinea, accion('guardar_respuesta', (req) => wa.guardarRespuestaRapida(req.body || {}), (req, r) => ({ atajo: r.atajo, nueva: !req.body?.id })))
app.delete('/api/respuestas/:rid', exigirLinea, accion('borrar_respuesta', (req) => wa.borrarRespuestaRapida(req.params.rid), (req) => ({ id: req.params.rid })))
app.post('/api/chats/:id/salida/:msgId/reintentar', exigirEscritura, accion('reintentar_envio', (req) => wa.reintentarSalida(chatId(req), req.params.msgId), (req) => ({ mensaje: req.params.msgId })))
app.post('/api/chats/:id/salida/:msgId/descartar', exigirEscritura, accion('descartar_envio', (req) => wa.descartarSalida(chatId(req), req.params.msgId), (req) => ({ mensaje: req.params.msgId })))
// Integrantes de un grupo, para el "@" del cuadro de texto.
// CRM: de qué cliente es el chat y acciones que quedan en el CRM a nombre de quien las hace.
app.get('/api/crm/clientes', ruta((req) => crm.buscarClientes(req.query.q)))
app.get('/api/crm/usuarios', ruta(() => crm.usuariosCrm()))
app.get('/api/chats/:id/crm', ruta((req) => crm.fichaCrm(chatId(req))))
app.post('/api/chats/:id/crm/vincular', exigirEscritura, accion('crm_vincular', (req) => crm.vincularCliente(chatId(req), req.body?.clienteId || null), (req) => ({ cliente: req.body?.clienteId || null })))
app.post('/api/chats/:id/crm/cliente', exigirEscritura, accion('crm_crear_cliente', async (req) => {
  const ficha = await crm.crearCliente(chatId(req), req.body || {}, req.usuario)
  // El mismo contacto queda en la agenda de WhatsApp de la línea (no frena si WhatsApp falla).
  await wa.guardarContactoEnLinea(chatId(req), ficha.cliente?.nombre)
  return ficha
}, (req, r) => ({ cliente: r.cliente?.id })))
app.post('/api/chats/:id/crm/seguimiento', exigirEscritura, accion('crm_seguimiento', (req) => crm.registrarSeguimiento(chatId(req), req.body?.texto, req.usuario), (req, r) => ({ cliente: r.clienteId })))
app.post('/api/chats/:id/crm/tarea', exigirEscritura, accion('crm_tarea', (req) => crm.crearTarea(chatId(req), req.body || {}, req.usuario), (req, r) => ({ cliente: r.clienteId, tarea: r.tareaId })))
app.post('/api/chats/:id/crm/alerta', exigirEscritura, accion('crm_alerta', (req) => crm.crearAlerta(chatId(req), req.body || {}, req.usuario), (req, r) => ({ cliente: r.clienteId, alerta: r.alertaId })))

app.get('/api/chats/:id/integrantes',ruta((req) => wa.integrantesDe(chatId(req))))
app.post('/api/chats/:id/reaccion', exigirEscritura, accion('reaccion', (req) => wa.enviarReaccion(chatId(req), req.body?.id, req.body?.emoji), (req) => ({ mensaje: req.body?.id })))
app.post('/api/chats/:id/eliminar', exigirEscritura, accion('eliminar_mensaje', (req) => wa.eliminarMensaje(chatId(req), req.body?.id), (req) => ({ mensaje: req.body?.id })))
app.post('/api/chats/:id/destacar', exigirEscritura, accion('destacar', (req) => wa.destacarMensaje(chatId(req), req.body?.id, req.body?.destacar), (req) => ({ mensaje: req.body?.id })))
app.post('/api/chats/:id/presencia', ruta((req) => wa.suscribirPresencia(chatId(req))))
app.get('/api/chats/:id/foto', ruta(async (req, res) => {
  const jid = chatId(req)
  try {
    await servir(req, res, claveFoto(jid), { mime: 'image/jpeg', cache: 'private, max-age=604800', faltante: 'Sin foto de perfil' })
  } catch (err) {
    // Figura como guardada pero no está: se vuelve a bajar y la pantalla la actualiza sola.
    if (err.status === 404) recuperarFoto(jid)
    throw err
  }
}))
app.post('/api/chats/:id/archivo', exigirEscritura, binario, accion('enviar_archivo', (req) => wa.enviarArchivo(chatId(req), archivoDe(req), {
  mime: req.get('content-type'),
  nombre: req.query.nombre,
  caption: req.query.texto,
}), (req, r) => ({ mensaje: r.id, enCola: !!r.enCola, tipo: req.get('content-type'), bytes: req.body?.length || 0 })))
app.post('/api/chats/:id/nota-voz', exigirEscritura, binario, accion('enviar_nota_voz', (req) =>
  wa.enviarNotaDeVoz(chatId(req), archivoDe(req), Number(req.query.segundos) || 0),
(req, r) => ({ mensaje: r.id, enCola: !!r.enCola, segundos: Number(req.query.segundos) || 0 })))
// Vista previa liviana de fotos y videos (480 px, o la que trae el mensaje si todavía no se bajó).
app.get('/api/chats/:id/media/:msgId/miniatura', ruta(async (req, res) => {
  const jpg = await wa.obtenerMiniatura(chatId(req), req.params.msgId)
  if (!jpg) throw Object.assign(new Error('Sin miniatura'), { status: 404 })
  res.set('Cache-Control', 'private, max-age=86400').type('image/jpeg').send(jpg)
}))
// Sirve solo archivos ya descargados; nunca dispara una descarga (evita reintentos en loop desde la pantalla).
app.get('/api/chats/:id/media/:msgId', ruta(async (req, res) => {
  const { clave, mime, nombre } = wa.obtenerMedia(chatId(req), req.params.msgId)
  // El panel pide ?formato=mp3 si el navegador no reproduce ogg (iPhone con iOS viejo).
  if (req.query.formato === 'mp3' && /^audio\//.test(mime || '')) return enviarConRango(req, res, await audioMp3(clave), 'audio/mpeg')
  try {
    await servir(req, res, clave, { mime, nombre, descargar: !!req.query.descargar })
  } catch (err) {
    // El mensaje decía que estaba guardado y no está: vuelve a "sin descargar" para poder bajarlo de nuevo.
    if (err.status === 404) wa.archivoPerdido(chatId(req), req.params.msgId)
    throw err
  }
}))
// Audios ya pasados a MP3: Safari pide el mismo audio varias veces (por partes) y no se
// convierte cada vez. shortcut: los últimos 30 en memoria; si pesa, pasar a disco o R2.
const mp3Hechos = new Map()
async function audioMp3(clave) {
  if (mp3Hechos.has(clave)) return mp3Hechos.get(clave)
  const original = await leerGuardado(clave)
  if (!original) throw Object.assign(new Error('El archivo no está'), { status: 404 })
  const mp3 = await aMp3(original)
  mp3Hechos.set(clave, mp3)
  if (mp3Hechos.size > 30) mp3Hechos.delete(mp3Hechos.keys().next().value)
  return mp3
}
app.post('/api/chats/:id/descargar-todo', ruta((req) => wa.descargarTodo(chatId(req), { reintentar: !!req.body?.reintentar })))
app.post('/api/chats/:id/media/:msgId/descargar', ruta((req) => wa.descargarAhora(chatId(req), req.params.msgId)))
// El panel avisa que un audio no se pudo escuchar (fuera de /api/chats/:id: lo avisa también quien solo mira el chat).
app.post('/api/audio-no-se-escucho', ruta((req) => wa.audioQueNoSeEscucho(req.body?.chatId, req.body?.id, req.body?.motivo)))

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta inexistente' }))

/* Arranque: primero el almacén (en modo supabase trae todo de la base), después el panel y WhatsApp. */
// El registro como quedó de la corrida anterior, antes de anotar nada en esta.
const registroAnterior = [...ultimosLogs()]
let almacen
try {
  almacen = await iniciarAlmacen()
} catch (err) {
  console.error(`No se pudo cargar el almacén desde Supabase: ${err.message}`)
  console.error('Revisá WA_DATABASE_URL en Whatsapp/servidor/.env, o arrancá con ALMACEN=local para trabajar con archivos.')
  process.exit(1)
}

let ultimoLatido = 0
// Una línea, un servidor: si otro ya la tiene, este no arranca (así no se pisan ni se desvinculan).
if (almacen.modo === 'supabase') {
  const toma = await tomarServidor().catch((err) => {
    console.error(`No se pudo verificar si la línea está en uso: ${err.message}`)
    process.exit(1)
  })
  if (!toma.ok) {
    const o = toma.ocupada
    console.error(`La línea +${numeroLinea()} ya está en uso por otro servidor (${o.host || '?'}, ${o.carpeta || '?'}). Este no arranca para no desvincularla.`)
    console.error('Usá la app de escritorio de la concesionaria, o apagá el otro servidor. Si ese servidor ya no existe, esperá 90 segundos o arrancá con WA_TOMAR_CONTROL=1.')
    await cerrarAlmacen().catch(() => {})
    process.exit(3)
  }
  ultimoLatido = toma.ultimoLatido
  copiarRegistroALaNube()
}

// La versión publicada (version.json lo pone el paquete); en desarrollo no hay.
const versionServidor = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'version.json'), 'utf8')).version
  } catch {
    return 'desarrollo'
  }
}

const servidor = app.listen(PUERTO, HOST, () => {
  const encendidaDesde = Date.now() - os.uptime() * 1000
  const antes = diagnosticoArranque({ items: registroAnterior, latido: ultimoLatido, encendidaDesde })
  if (antes) log(antes.nivel, antes.texto, antes.detalle)
  log('ok', `${ARRANQUE} en http://localhost:${PUERTO}`, [
    SOLO_ESTA_PC ? 'solo desde esta PC' : `abierto en ${HOST} con login del CRM`,
    `versión ${versionServidor()}`,
    `PC ${os.hostname()}, prendida desde el ${new Date(encendidaDesde).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false })}`,
    `memoria libre ${(os.freemem() / 1024 ** 3).toFixed(1)} de ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB`,
  ].join(' · '))
  log(
    'info',
    almacen.modo === 'supabase' ? 'Mensajes guardados en Supabase' : 'Mensajes guardados en archivos locales (modo prueba)',
    almacen.modo === 'supabase' ? `${almacen.chats} chats · ${almacen.mensajes} mensajes cargados` : `${almacen.chats} chats`,
  )
  if (almacen.recuperadas) log('aviso', 'Se recuperó lo que había quedado sin guardar', `${almacen.recuperadas} cambios del diario local (el servicio se había cortado)`)
  if (!LOGIN_CONFIGURADO) log('aviso', 'Login con el CRM sin configurar', 'Solo se puede usar desde esta PC')
  log('info', 'Archivos (fotos, audios, videos, documentos)', DONDE)
  if (numeroLinea()) log('info', 'Solo se acepta el número de la concesionaria', `+${numeroLinea()}`)
  else log('aviso', 'WHATSAPP_NUMERO sin definir', 'Cualquiera que escanee el QR vincula su número')
  // Si al apagar se cerró la vista sin conexión del CRM, se reabre (no si la cerró un administrador).
  if (almacen.modo === 'supabase') {
    reabrirLecturaAlEncender()
      .then((si) => si && log('info', 'Vista sin conexión del CRM abierta de nuevo', 'Se había cerrado al apagar el servidor'))
      // Si se está apagando (se cerró la app justo al arrancar), la base ya se cerró: no es un error.
      .catch((err) => cerrando || log('aviso', 'No se pudo reabrir la vista sin conexión del CRM', err.message))
    // Este CRM (CRM_URL) muestra esta línea cuando el servidor está apagado.
    const anotarCrm = (primera) =>
      registrarCrm()
        .then((r) => {
          if (!r) return
          if (r.ocupada) primera && log('aviso', 'Vista sin conexión del CRM', `${r.host} muestra la línea +${r.ocupada}, que tiene su servidor andando`)
          else if (primera || r.antes) log('info', 'Vista sin conexión del CRM', `${r.host} muestra esta línea${r.antes ? ' (antes mostraba otra)' : ''}`)
        })
        .catch((err) => cerrando || (primera && log('aviso', 'No se pudo anotar qué línea muestra el CRM sin conexión', err.message)))
    anotarCrm(true)
    // Cada 10 min: si otra línea se la había quedado y su servidor ya se apagó, se recupera.
    setInterval(() => anotarCrm(false), 10 * 60e3).unref()
  }
  // Primero las carpetas de archivos al formato con nombre: así nada nuevo cae en una vieja.
  organizarCarpetas()
    .then((n) => n && log('ok', 'Carpetas de archivos con el nombre del contacto', `${n} renombradas`))
    .catch((err) => log('aviso', 'No se pudieron renombrar las carpetas de archivos', err.message))
    // Lo que se haya guardado de mensajes "para ver una vez" se borra.
    .then(() => wa.limpiarUnaVez())
    .then((n) => n && log('ok', 'Mensajes para ver una vez', `${n} archivos borrados; queda solo el aviso en el chat`))
    .catch((err) => log('aviso', 'No se pudieron borrar los mensajes para ver una vez', err.message))
    .then(() => limpiarVentana())
    // Tope de espacio en R2: se mide el bucket y, si pasó el 85 %, se borra lo más viejo.
    .then(() => wa.vigilarEspacio())
    .then((e) => e && log('info', 'Espacio en R2', `${(e.usado / 1024 ** 3).toFixed(2)} GB usados de un tope de ${(e.limite / 1024 ** 3).toFixed(0)} GB (WA_R2_LIMITE_GB)`))
    .catch((err) => log('aviso', 'No se pudo revisar el espacio de R2', err.message))
    .finally(() => wa.iniciar().catch((err) => log('error', 'No se pudo iniciar WhatsApp', err.message)))
  // Alertas del CRM por WhatsApp: solo el servidor de producción (base en Supabase).
  if (ALERTAS_CRM && crm.CRM_CONFIGURADO && almacen.modo === 'supabase') {
    vigilarAlertas({
      rest: crm.rest,
      abrirChat: (tel) => sinUsuario(() => wa.abrirChat(tel)),
      enviarTexto: (jid, texto) => sinUsuario(() => wa.enviarTexto(jid, texto)),
      conectado: () => wa.estadoConexion(null).conexion === 'conectado',
      anotar: (estado) => guardarEstadoNube('alertas', estado),
      log,
    })
  }
  // Respaldo de los mensajes cada 2 días (con aviso a admin/dueño si se atrasa): solo con la base en Supabase.
  if (almacen.modo === 'supabase') {
    vigilarRespaldoMensajes()
    vigilarRespaldoLocal()
  }
  // Y después, una vez por día.
  setInterval(limpiarVentana, 24 * 3600 * 1000)
})

/**
 * Limpieza diaria: lo que quedó fuera de la ventana de días (mensajes, archivos y chats
 * vacíos) y después la conciliación de R2 (archivos que ya no usa ningún mensaje).
 */
async function limpiarVentana() {
  try {
    const r = await wa.purgarVentana()
    if (r.mensajes || r.chats) {
      log('ok', `Limpieza de lo anterior a ${VENTANA_DIAS} días`, `${r.mensajes} mensajes · ${r.archivos} archivos · ${r.chats} chats vacíos`)
    }
  } catch (err) {
    log('aviso', 'No se pudo hacer la limpieza diaria', err.message)
  }
  try {
    const c = await wa.reconciliarArchivos()
    if (c.borrados) log('ok', 'Archivos huérfanos borrados de R2', `${c.borrados} archivos · ${Math.round(c.bytes / 1024)} KB`)
  } catch (err) {
    log('aviso', 'No se pudo conciliar los archivos de R2', err.message)
  }
}

servidor.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`El puerto ${PUERTO} está ocupado: probablemente ya hay otro servicio abierto. Cerralo, o usá otro puerto (PUERTO=3101).`)
  } else {
    console.error(err)
  }
  process.exit(1)
})

let cerrando = false
/** `cerrarLectura`: además, cierra la vista sin conexión del CRM (nadie ve los chats sin el servidor). */
async function cerrar({ cerrarLectura = false, motivo = '' } = {}) {
  if (cerrando) return
  cerrando = true
  log('info', CIERRE, motivo)
  if (cerrarLectura && almacen?.modo === 'supabase') {
    await Promise.race([cerrarLecturaAlApagar(), new Promise((r) => setTimeout(r, 5000))])
      .then(() => log('info', 'Vista sin conexión del CRM cerrada', 'Nadie ve los chats hasta que el servidor vuelva'))
      .catch((err) => log('aviso', 'No se pudo cerrar la vista sin conexión del CRM', err.message))
  }
  await soltarServidor().catch(() => {})
  wa.detener()
  servidor.close()
  if (almacen?.modo === 'supabase') await Promise.race([guardarRegistro(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {})
  // Lo que falta guardar en Supabase se escribe antes de salir (con un tope de 8 s).
  await Promise.race([cerrarAlmacen(), new Promise((r) => setTimeout(r, 8000))]).catch(() => {})
  process.exit(0)
}
process.on('SIGINT', () => cerrar({ motivo: 'se cortó desde la consola' }))
process.on('SIGTERM', () => cerrar({ motivo: 'lo pidió el sistema' }))
// La app de escritorio (Whatsapp/escritorio) corre el servidor como proceso hijo; en
// Windows no hay SIGTERM entre procesos, así que pide el cierre por este canal.
process.on('message', (m) => m?.tipo === 'cerrar' && cerrar({ cerrarLectura: !!m.cerrarLectura, motivo: 'lo pidió la app (se cerró, se reinició o se actualizó)' }))
// Si la app se cerró de golpe, el servidor no queda huérfano ocupando el puerto.
process.on('disconnect', () => cerrar({ motivo: 'la app de escritorio se cerró de golpe' }))
// Con el código y el lugar del código donde pasó: sin eso no se sabe qué lo causó.
const dondeFue = (err) => {
  const m = String(err?.stack || '').match(/[\\/](src[\\/][\w.]+|index\.js):(\d+)/)
  return m ? `${m[1].replace(/\\/g, '/')}:${m[2]}` : null
}
const detalleDe = (err) => {
  const lugar = dondeFue(err)
  return [err?.message || String(err), err?.code, lugar && `en ${lugar}`].filter(Boolean).join(' · ')
}
process.on('unhandledRejection', (err) => log('error', 'Error no controlado', detalleDe(err)))
// Se cae igual que antes (la app lo levanta de nuevo), pero dejando anotado por qué.
process.on('uncaughtException', async (err) => {
  console.error(err)
  log('error', 'El servidor se cayó por un error', detalleDe(err))
  if (almacen?.modo === 'supabase') await Promise.race([guardarRegistro(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {})
  process.exit(1)
})
