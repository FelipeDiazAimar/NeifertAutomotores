/**
 * WhatsApp en solo lectura, para cuando la PC servidor está apagada (o la app cerrada).
 *
 * Los chats y los mensajes ya quedan guardados en la base del WhatsApp (Supabase, esquema
 * `wa`) y los archivos en R2: acá se leen desde ahí, sin pasar por la PC. El CRM abre el
 * mismo panel del WhatsApp (copiado en /wa-lectura/) y este módulo contesta las mismas
 * rutas que el servidor, pero solo las de leer. Mandar, archivar o cualquier cambio
 * necesita el servidor encendido: esas rutas contestan 423.
 *
 * Entra el usuario logueado del CRM (su token se canjea por una cookie firmada, como en el
 * servidor) y solo si su rol tiene acceso al WhatsApp.
 *
 * Variables: WA_DATABASE_URL o WA_SUPABASE_URL (la base del WhatsApp), WA_R2_BUCKET / WA_R2_ENDPOINT /
 * WA_R2_ACCESS_KEY_ID / WA_R2_SECRET_ACCESS_KEY (los archivos), VITE_SUPABASE_URL /
 * VITE_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY (los usuarios del CRM). Opcionales:
 * WHATSAPP_ROLES / WHATSAPP_ROLES_LINEA / WHATSAPP_ROLES_LECTURA (los mismos del servidor).
 */
import crypto from 'node:crypto'
import path from 'node:path'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const COOKIE = 'nf_wa_lectura'
const SESION_HORAS = 12
const OCULTOS = new Set(['0@s.whatsapp.net'])
const SOLO_LECTURA = 'La PC servidor del WhatsApp está apagada: por ahora solo se pueden leer los chats.'

/* ---------------- Utilidades ---------------- */

const lista = (texto) => String(texto || '').split(',').map((s) => s.trim()).filter(Boolean)
const segundos = (v) => (v ? Math.floor(new Date(v).getTime() / 1000) : 0)
const clave = (jid) => jid.replace(/[^0-9a-z]+/gi, '_')
const esGrupo = (jid) => !!jid && jid.endsWith('@g.us')
const telefonoDe = (jid) => {
  const m = /^(\d+)@s\.whatsapp\.net$/.exec(jid || '')
  return m ? `+${m[1]}` : null
}
const chatValido = (jid) => /^[\w.+-]+@(s\.whatsapp\.net|lid|g\.us)$/.test(jid || '')
function silenciadoActivo(hasta) {
  if (!hasta) return false
  if (hasta < 0) return true
  return (hasta < 1e12 ? hasta * 1000 : hasta) > Date.now()
}
const fallo = (status, error, extra = {}) => Object.assign(new Error(error), { status, extra })

function leerCookies(req) {
  const out = {}
  for (const parte of String(req.headers.cookie || '').split(';')) {
    const i = parte.indexOf('=')
    if (i > 0) out[parte.slice(0, i).trim()] = decodeURIComponent(parte.slice(i + 1).trim())
  }
  return out
}

/* ---------------- Conexiones (se reusan entre pedidos) ---------------- */

/**
 * Conexión para funciones serverless. Con el pooler de Supabase se usa SIEMPRE el modo
 * transacción (puerto 6543): en modo sesión (5432) cada conexión abierta ocupa uno de los
 * pocos lugares del pool (15) aunque esté quieta, y Vercel congela las copias de la función
 * con sus conexiones abiertas. Al abrir la bandeja se piden muchas fotos a la vez, cada
 * copia abría las suyas y el servidor de la PC se quedaba sin lugar para arrancar
 * ("max clients reached in session mode"). En modo transacción las quietas no ocupan nada.
 */
export function urlParaFunciones(url) {
  try {
    const u = new URL(url)
    if (u.hostname.endsWith('.pooler.supabase.com') && (u.port === '' || u.port === '5432')) u.port = '6543'
    return u.toString()
  } catch {
    return url
  }
}

let pool = null
function base(env) {
  // Mismos nombres que acepta el servidor (Whatsapp/servidor/src/config.js).
  const url = env.WA_DATABASE_URL || env.WA_SUPABASE_URL
  if (!url) throw fallo(501, 'Falta WA_DATABASE_URL: no se puede leer el WhatsApp sin el servidor.')
  // Una conexión por copia de la función, que se suelta enseguida si queda sin uso.
  pool ??= new pg.Pool({
    connectionString: urlParaFunciones(url),
    ssl: { rejectUnauthorized: false },
    max: 1,
    idleTimeoutMillis: 2_000,
    allowExitOnIdle: true,
  })
  return pool
}

let s3 = null
function r2(env) {
  const endpoint = env.WA_R2_ENDPOINT || env.R2_ENDPOINT
  const accessKeyId = env.WA_R2_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID
  const secretAccessKey = env.WA_R2_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY
  if (!env.WA_R2_BUCKET || !endpoint || !accessKeyId || !secretAccessKey) return null
  s3 ??= new S3Client({ endpoint, region: 'auto', credentials: { accessKeyId, secretAccessKey } })
  return s3
}

/*
 * Qué línea mostrar: la de este CRM, nunca la de otro. El servidor de prueba y el de la
 * concesionaria guardan en la misma base, así que "la línea con el mensaje más reciente"
 * podía mostrarle a la concesionaria los chats de la línea de prueba.
 *
 * La relación CRM → línea queda en wa.estado (clave 'crm', { hosts: [...] }) y se anota sola
 * por dos caminos:
 *   - el servidor, al arrancar, con su CRM_URL (registrarCrm, en Whatsapp/servidor/src/nube.js);
 *   - este CRM, cada vez que ve encendido a SU servidor (VITE_WHATSAPP_PANEL_URL): /api/salud
 *     dice con qué línea corre (anotarLineaDelCrm).
 * Sin ninguna anotación no se muestra ninguna línea: el panel avisa que falta encender el
 * servidor.
 */
const SIN_LINEA = 'Este CRM todavía no tiene una línea de WhatsApp asignada: se asigna sola cuando se enciende su servidor.'
// "www.ejemplo.com:443" → "ejemplo.com". Igual que hostDeCrm del servidor.
export const hostNormalizado = (host) => String(host || '').split(',')[0].trim().toLowerCase().replace(/^www\./, '').replace(/:(80|443)$/, '')
const hostDelPedido = (req) => hostNormalizado(req?.headers?.['x-forwarded-host'] || req?.headers?.host)

const lineasCache = new Map() // host → { ts, linea }
async function lineaActual(env, req) {
  const host = hostDelPedido(req)
  const guardada = lineasCache.get(host)
  if (guardada && Date.now() - guardada.ts < 60_000) return guardada.linea
  let linea = null
  if (host) {
    const { rows } = await base(env).query(
      "select linea from wa.estado where clave = 'crm' and valor->'hosts' ? $1 order by actualizado_en desc limit 1",
      [host],
    )
    linea = rows[0]?.linea || null
  }
  if (!linea) throw fallo(409, SIN_LINEA, { sinLinea: true })
  lineasCache.set(host, { ts: Date.now(), linea })
  return linea
}

/** Este CRM (host) muestra `linea`. Se escribe solo si cambió (el CRM pregunta seguido). */
async function anotarLineaDelCrm(env, host, linea) {
  if (!host || !linea || lineasCache.get(host)?.linea === linea) return
  const db = base(env)
  await db.query(
    `insert into wa.estado (linea, clave, valor, actualizado_en) values ($1, 'crm', jsonb_build_object('hosts', jsonb_build_array($2::text)), now())
     on conflict (linea, clave) do update
       set valor = jsonb_set(coalesce(wa.estado.valor, '{}'::jsonb), '{hosts}', (coalesce(wa.estado.valor->'hosts', '[]'::jsonb) - $2::text) || jsonb_build_array($2::text)),
           actualizado_en = now()`,
    [linea, host],
  )
  // Un CRM muestra una sola línea: se le saca a cualquier otra que lo tuviera.
  await db.query(
    `update wa.estado set valor = jsonb_set(valor, '{hosts}', (valor->'hosts') - $2::text), actualizado_en = now()
     where clave = 'crm' and linea <> $1 and valor->'hosts' ? $2`,
    [linea, host],
  )
  lineasCache.set(host, { ts: Date.now(), linea })
}

/* ---------------- Ajuste: ¿se puede usar la vista sin conexión? ---------------- */

/*
 * Guardado en wa.estado con la clave 'lectura' (el servidor de la PC no la toca):
 *   { habilitada, borradoEn, motivo, por, ts }
 * - habilitada: si es false, la vista sin conexión no entrega chats a nadie.
 * - borradoEn: cuándo se pidió borrar los chats guardados en los navegadores. Cada
 *   navegador que tenga una copia más vieja la borra al entrar.
 * - motivo: 'admin' (lo cerró un administrador desde el CRM: queda así hasta que lo
 *   reactive) o 'apagado' (se eligió al apagar el servidor: se reabre al volver a encenderlo).
 */
const LECTURA_POR_DEFECTO = { habilitada: true, borradoEn: 0, motivo: null }
let ajusteCache = { ts: 0, linea: null, valor: null }
/**
 * Se lee fresco de la base en cada pedido: cada copia de la función recordaba el ajuste
 * unos segundos y, justo después de volver a mostrar los chats, alguna seguía creyendo que
 * estaban ocultos y devolvía la lista vacía. Solo las fotos y los archivos (cientos de
 * pedidos al abrir la bandeja) usan lo recordado (`rapido`), unos segundos.
 */
async function ajusteLectura(env, linea, { rapido = false } = {}) {
  if (rapido && ajusteCache.linea === linea && Date.now() - ajusteCache.ts < 5_000) return ajusteCache.valor
  const { rows } = await base(env).query("select valor from wa.estado where linea = $1 and clave = 'lectura'", [linea])
  const valor = { ...LECTURA_POR_DEFECTO, ...(rows[0]?.valor || {}) }
  ajusteCache = { ts: Date.now(), linea, valor }
  return valor
}

async function guardarAjusteLectura(env, linea, valor) {
  await base(env).query(
    `insert into wa.estado (linea, clave, valor, actualizado_en) values ($1, 'lectura', $2::jsonb, now())
     on conflict (linea, clave) do update set valor = excluded.valor, actualizado_en = now()`,
    [linea, JSON.stringify(valor)],
  )
  ajusteCache = { ts: Date.now(), linea, valor }
}

/**
 * POST ajustes { habilitada } con el token del CRM (Authorization: Bearer). Solo
 * los que manejan la línea (admin y dueño, como en el servidor).
 */
async function cambiarAjusteLectura(env, req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  const usuario = await usuarioDelCrm(env, token)
  const rolesLinea = lista(env.WHATSAPP_ROLES_LINEA ?? 'admin,dueno')
  if (!rolesLinea.includes(usuario.rol)) throw fallo(403, 'Solo un administrador puede cambiar la vista sin conexión.')
  const linea = await lineaActual(env, req)
  const actual = await ajusteLectura(env, linea)
  const body = req.body || {}
  const nuevo = { ...actual, por: usuario.nombre, ts: Date.now() }
  if (typeof body.habilitada === 'boolean') {
    nuevo.habilitada = body.habilitada
    nuevo.motivo = body.habilitada ? null : 'admin'
  }
  await guardarAjusteLectura(env, linea, nuevo)
  return { lectura: nuevo }
}

/* ---------------- Sesión ---------------- */

const secreto = (env) => crypto.createHash('sha256').update(`nf-wa-lectura:${env.WA_LECTURA_SECRETO || env.SUPABASE_SERVICE_ROLE_KEY || ''}`).digest()
const firmar = (env, datos) => crypto.createHmac('sha256', secreto(env)).update(datos).digest('base64url')

function crearCookie(env, usuario) {
  const datos = Buffer.from(JSON.stringify({ u: usuario, exp: Date.now() + SESION_HORAS * 3600e3 })).toString('base64url')
  return `${datos}.${firmar(env, datos)}`
}

function usuarioDeCookie(env, req) {
  const valor = leerCookies(req)[COOKIE]
  if (!valor) return null
  const [datos, firma] = valor.split('.')
  const esperada = firmar(env, datos || '')
  if (!firma || firma.length !== esperada.length || !crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null
  try {
    const { u, exp } = JSON.parse(Buffer.from(datos, 'base64url').toString('utf8'))
    return exp > Date.now() ? u : null
  } catch {
    return null
  }
}

function ponerCookie(req, res, valor, maxAge) {
  const segura = (req.headers['x-forwarded-proto'] || '').includes('https') || /^https/.test(req.headers.origin || '')
  res.setHeader('Set-Cookie', `${COOKIE}=${valor}; Path=/wa-lectura; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${segura ? '; Secure' : ''}`)
}

/**
 * Historial de respaldos de la línea de este CRM (Admin → Respaldos de WhatsApp): los que se
 * bajan a mano ("local", wa.estado clave respaldo_local) y los automáticos a R2 ("nube", clave
 * respaldo_nube). Los escribe el servidor de la PC (Whatsapp/servidor/src/historialRespaldos.js);
 * acá solo se leen. Más nuevos primero.
 */
export async function historialRespaldos(env, req) {
  const linea = await lineaActual(env, req)
  const { rows } = await base(env).query(
    "select clave, valor from wa.estado where linea = $1 and clave in ('respaldo_local', 'respaldo_nube')",
    [linea],
  )
  const por = Object.fromEntries(rows.map((r) => [r.clave, r.valor || {}]))
  const lista = (clave, tipo) => (por[clave]?.historial || []).map((h) => ({ tipo, ok: h.ok !== false, ...h }))
  const items = [...lista('respaldo_local', 'local'), ...lista('respaldo_nube', 'nube')].sort((a, b) => String(b.ts).localeCompare(String(a.ts)))
  return { linea, items }
}

/**
 * Estado de Sofía (el asistente con IA) con lo último que el servidor guardó en wa.estado (clave sofia_estado): el
 * reporte del bot y el recuento de lo que atendió. Con la PC apagada no llegan reportes nuevos, así que se ve como "sin
 * señal del bot" con lo último que se supo. Misma forma que GET /api/sofia del servidor de la PC.
 */
const SIN_SENAL_MS = 3 * 60e3
const periodoVacio = () => ({ clientes: 0, conversaciones: 0, mensajesCliente: 0, mensajesSofia: 0, caracteresCliente: 0, caracteresSofia: 0, derivadas: 0 })
export function vistaSofiaGuardada(guardado, ahora = Date.now()) {
  const reporte = guardado?.reporte || null
  let conexion = { estado: 'nunca', respondiendo: false }
  if (reporte) {
    const hace = ahora - (reporte.recibidoEn || 0)
    if (hace > SIN_SENAL_MS) conexion = { estado: 'sin_senal', respondiendo: false, hace }
    else if (!reporte.vinculado) conexion = { estado: 'sin_numero', respondiendo: false, hace }
    else if (!reporte.conectado) conexion = { estado: 'desconectado', respondiendo: false, hace }
    else if (!reporte.activo) conexion = { estado: 'apagado', respondiendo: false, hace }
    else conexion = { estado: 'conectado', respondiendo: !reporte.horario?.dentro, hace }
  }
  const estadisticas = guardado?.estadisticas || { hoy: periodoVacio(), mes: periodoVacio(), total: periodoVacio(), porDia: [], desde: null }
  return { conexion, reporte, estadisticas, ahora }
}

async function estadoSofia(env, linea) {
  const { rows } = await base(env).query("select valor from wa.estado where linea = $1 and clave = 'sofia_estado'", [linea])
  return vistaSofiaGuardada(rows[0]?.valor, Date.now())
}

/**
 * Actividad del servidor con la PC apagada: lo último que copió a la base (Whatsapp/servidor/src/registroNube.js)
 * y, arriba de todo, qué se sabe del corte. `latido` es el ts del último latido (cada 30 s); si el servidor
 * cerró bien, no hay.
 */
const LATIDO_VENCE_MS = 90e3
export function vistaRegistroGuardado(registro, latido, ahora = Date.now()) {
  const items = registro?.items || []
  if (!latido) return items
  const vivo = ahora - latido < LATIDO_VENCE_MS
  const corte = vivo
    ? {
        ts: ahora, nivel: 'error', origen: 'Túnel', texto: 'La PC servidor está prendida pero no se llega a ella',
        que: 'El servidor sigue dando señales a la base, pero el CRM no puede entrar: lo que falla es el túnel de Cloudflare.',
        hacer: 'Suele volver solo. Si sigue, en la PC: ícono de la app → "Reiniciar el servidor", o cerrar y abrir la app.',
      }
    : {
        ts: latido, nivel: 'error', origen: 'PC servidor', texto: 'Sin señal de la PC servidor desde esta hora',
        que: 'Dejó de avisar que está viva sin cerrarse bien: se cortó la luz o internet, se suspendió o se apagó. Desde afuera no se puede distinguir cuál.',
        hacer: 'Fijate si la PC está prendida y con internet. Al volver, el servidor anota cuánto estuvo caído y qué se sabe del motivo.',
      }
  return [corte, ...items]
}

async function registroGuardado(env, linea) {
  const { rows } = await base(env).query("select clave, valor from wa.estado where linea = $1 and clave in ('registro', 'servidor')", [linea])
  const valor = Object.fromEntries(rows.map((r) => [r.clave, r.valor]))
  return vistaRegistroGuardado(valor.registro, valor.servidor?.ts)
}

/** Mismos roles que el servidor del WhatsApp. En modo lectura nadie escribe ni maneja la línea. */
function puedeEntrar(env, rol) {
  const roles = [
    ...lista(env.WHATSAPP_ROLES ?? 'admin,dueno,vendedor'),
    ...lista(env.WHATSAPP_ROLES_LINEA ?? 'admin,dueno'),
    ...lista(env.WHATSAPP_ROLES_LECTURA ?? ''),
  ]
  return roles.includes(rol)
}

async function iniciarSesion(env, req, res) {
  const usuario = await usuarioDelCrm(env, String(req.body?.token || ''))
  ponerCookie(req, res, crearCookie(env, usuario), SESION_HORAS * 3600)
  return { usuario, login: true }
}

/** El usuario del CRM dueño del token, si tiene acceso al WhatsApp. */
async function usuarioDelCrm(env, token) {
  if (!token) throw fallo(401, 'Falta el token del CRM', { login: true })
  const url = env.VITE_SUPABASE_URL
  if (!url || !env.VITE_SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) throw fallo(501, 'Faltan las credenciales de Supabase del CRM')
  const opciones = { auth: { persistSession: false, autoRefreshToken: false } }
  const { data, error } = await createClient(url, env.VITE_SUPABASE_ANON_KEY, opciones).auth.getUser(token)
  if (error || !data?.user?.id) throw fallo(401, 'La sesión del CRM venció. Volvé a abrir el WhatsApp desde el CRM.', { login: true })
  const { data: fila } = await createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, opciones)
    .schema('crm')
    .from('usuarios')
    .select('id,usuario,nombre,rol,activo')
    .eq('id', data.user.id)
    .maybeSingle()
  if (!fila?.activo || !puedeEntrar(env, fila.rol)) {
    throw fallo(403, 'Tu usuario del CRM no tiene acceso al WhatsApp. Pedíselo a un administrador.', { login: true })
  }
  return { id: fila.id, nombre: fila.nombre || fila.usuario || 'Sin nombre', rol: fila.rol, escribir: false, linea: false, registro: lista(env.WHATSAPP_ROLES_LINEA ?? 'admin,dueno').includes(fila.rol) }
}

/* ---------------- Lecturas ---------------- */

/**
 * El estado guardado de la línea (marcas, fotos, carpetas de archivos). Se guarda un minuto:
 * cada foto de perfil y cada archivo lo necesitan, y al abrir la bandeja se piden cientos.
 */
const estados = new Map() // linea → { ts, estado }
async function estadoGuardado(env, linea) {
  const guardado = estados.get(linea)
  if (guardado && Date.now() - guardado.ts < 60_000) return guardado.estado
  const { rows } = await base(env).query(
    "select clave, valor from wa.estado where linea = $1 and clave in ('marcas', 'fotos', 'carpetas')",
    [linea],
  )
  const valor = Object.fromEntries(rows.map((r) => [r.clave, r.valor]))
  const estado = { marcas: valor.marcas || {}, fotos: valor.fotos || {}, carpetas: valor.carpetas || {} }
  estados.set(linea, { ts: Date.now(), estado })
  return estado
}

/** Lo mismo que listarChats() del servidor (almacen.js → vistaChat). */
async function listarChats(env, linea) {
  const db = base(env)
  const [chats, contactos, estado] = await Promise.all([
    db.query('select jid, nombre_grupo, no_leidos, ultimo_ts, ultimo, datos from wa.chats where linea = $1', [linea]),
    db.query('select jid, nombre_agenda, nombre_propio from wa.contactos where linea = $1', [linea]),
    estadoGuardado(env, linea),
  ])
  const agenda = new Map(contactos.rows.map((f) => [f.jid, { nombre: f.nombre_agenda || null, notify: f.nombre_propio || null }]))
  const { archivados = {}, fijados = {}, silenciados = {} } = estado.marcas
  return chats.rows
    .filter((f) => !OCULTOS.has(f.jid))
    .map((f) => {
      const c = {
        id: f.jid,
        noLeidos: f.no_leidos || 0,
        ultimoTs: segundos(f.ultimo_ts),
        ultimo: f.ultimo || null,
        ...(f.nombre_grupo ? { grupoNombre: f.nombre_grupo } : {}),
        ...(f.datos || {}),
      }
      const contacto = agenda.get(c.id)
      return {
        ...c,
        nombre: esGrupo(c.id)
          ? c.grupoNombre || 'Grupo'
          : contacto?.nombre || c.pushName || contacto?.notify || telefonoDe(c.id) || c.id.split('@')[0],
        telefono: telefonoDe(c.id),
        esGrupo: esGrupo(c.id),
        guardadoEnAgenda: !!contacto?.nombre,
        notify: contacto?.notify || null,
        archivado: !!archivados[c.id],
        fijado: fijados[c.id] || null,
        silenciado: silenciadoActivo(silenciados[c.id]),
        foto: estado.fotos[c.id]?.tiene ? estado.fotos[c.id].ts : null,
      }
    })
    .sort((a, b) => (b.ultimoTs || 0) - (a.ultimoTs || 0))
}

const COLUMNAS = 'id, ts, de_mi, tipo, texto, autor_jid, enviado_por, estado, origen, eliminado_en, datos'

/** Lo mismo que mensajeDeFila() + vistaMensaje() del servidor: sin `raw`. */
function mensajeDeFila(f) {
  const m = {
    id: f.id,
    ts: segundos(f.ts),
    deMi: f.de_mi,
    tipo: f.tipo,
    texto: f.texto ?? undefined,
    origen: f.origen,
    ...(f.autor_jid ? { autor: f.autor_jid } : {}),
    ...(f.enviado_por ? { enviadoPor: f.enviado_por } : {}),
    ...(f.estado ? { estado: f.estado } : {}),
    ...(f.eliminado_en ? { eliminado: { ts: segundos(f.eliminado_en), por: 'contacto' } } : {}),
    ...(f.datos || {}),
  }
  if (m.texto === undefined) delete m.texto
  delete m.raw
  return m
}

/**
 * Una tanda de mensajes, igual que paginaDeMensajes() del servidor: los últimos `limite`, o
 * los anteriores al mensaje `antes`. Con `despuesTs` (segundos) trae los de esa hora en
 * adelante, de más viejo a más nuevo: es lo que usa el panel para pedir solo lo nuevo de lo
 * que ya tiene guardado en el navegador. Una sola consulta por tanda (sin contar el total).
 */
async function paginaDeMensajes(env, linea, jid, { limite, antes, despuesTs }) {
  const n = Math.min(Math.max(Number(limite) || 400, 1), 2000)
  const db = base(env)
  if (despuesTs !== undefined && despuesTs !== null && despuesTs !== '') {
    const { rows } = await db.query(
      `select ${COLUMNAS} from wa.mensajes where linea = $1 and chat_jid = $2 and ts >= to_timestamp($3) order by ts asc, id asc limit $4`,
      [linea, jid, Number(despuesTs) || 0, n + 1],
    )
    return { mensajes: rows.slice(0, n).map(mensajeDeFila), hayPosteriores: rows.length > n }
  }
  const filtro = antes
    ? 'and (ts, id) < (select ts, id from wa.mensajes where linea = $1 and chat_jid = $2 and id = $4)'
    : ''
  const pagina = await db.query(
    `select ${COLUMNAS} from wa.mensajes where linea = $1 and chat_jid = $2 ${filtro} order by ts desc, id desc limit $3`,
    antes ? [linea, jid, n + 1, antes] : [linea, jid, n + 1],
  )
  const filas = pagina.rows.slice(0, n).reverse()
  return { mensajes: filas.map(mensajeDeFila), hayAnteriores: pagina.rows.length > n }
}

async function unMensaje(env, linea, jid, id) {
  const { rows } = await base(env).query(`select ${COLUMNAS} from wa.mensajes where linea = $1 and chat_jid = $2 and id = $3`, [linea, jid, id])
  if (!rows[0]) throw fallo(404, 'El mensaje no está guardado')
  return mensajeDeFila(rows[0])
}

/** Búsqueda de texto en todos los chats (o en uno), como buscarMensajes() del servidor. */
async function buscar(env, linea, { q, chat, desde, limite }) {
  const texto = String(q || '').trim()
  if (texto.length < 2) return { resultados: [], truncado: false }
  const n = Math.min(Math.max(Number(limite) || 80, 1), 500)
  const inicio = Math.max(0, Number(desde) || 0)
  const parametros = [linea, `%${texto.replace(/[%_\\]/g, '\\$&')}%`, n + 1, inicio]
  const { rows } = await base(env).query(
    `select chat_jid, ${COLUMNAS} from wa.mensajes
      where linea = $1 and texto ilike $2 ${chat ? 'and chat_jid = $5' : ''}
      order by ts desc limit $3 offset $4`,
    chat ? [...parametros, chat] : parametros,
  )
  const resultados = rows.slice(0, n).map((f) => ({ chatId: f.chat_jid, ...mensajeDeFila(f) }))
  // Sin contar todos: alcanza con saber si hay más (el panel muestra "Ver más").
  return { resultados, truncado: rows.length > n, desde: inicio, total: inicio + resultados.length + (rows.length > n ? 1 : 0) }
}

/** Enlace temporal de R2 para un archivo de la línea (como servir() del servidor). */
async function enlaceR2(env, claveReal, { nombre, descargar, mime } = {}) {
  const cliente = r2(env)
  if (!cliente) throw fallo(501, 'Faltan las credenciales de R2 del WhatsApp: los archivos no se pueden ver sin el servidor.')
  const disposicion = nombre ? `${descargar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(nombre)}` : undefined
  return getSignedUrl(
    cliente,
    new GetObjectCommand({
      Bucket: env.WA_R2_BUCKET,
      Key: claveReal,
      ...(disposicion ? { ResponseContentDisposition: disposicion } : {}),
      ...(mime ? { ResponseContentType: mime } : {}),
    }),
    // Firmado con la hora en punto: durante esa hora el enlace es siempre el mismo y el
    // navegador reusa la foto o el archivo en vez de bajarlo de nuevo en cada refresco.
    { expiresIn: 2 * 3600, signingDate: new Date(Math.floor(Date.now() / 3600e3) * 3600e3) },
  )
}

async function enlaceMedia(env, linea, jid, id, descargar) {
  const m = await unMensaje(env, linea, jid, id)
  if (!m.media?.archivo || m.media.estado !== 'ok') throw fallo(404, 'El archivo no se había descargado antes de que se apagara el servidor.')
  const { carpetas } = await estadoGuardado(env, linea)
  const claveReal = `lineas/${linea}/media/${carpetas[jid] || clave(jid)}/${path.basename(m.media.archivo)}`
  return enlaceR2(env, claveReal, { nombre: m.media.nombre || path.basename(m.media.archivo), descargar, mime: m.media.mime })
}

/**
 * ¿Está andando el servidor del WhatsApp (la PC)? Se pregunta desde acá y no desde el
 * navegador: con el dominio en Cloudflare, aunque la PC esté apagada Cloudflare contesta
 * con su página de error (530/1033), y el navegador no puede leer esa respuesta para
 * distinguirla. Cuenta solo si contesta el servidor de verdad: su /api/salud trae `conexion`
 * (también con la línea desconectada, que es un 503 pero el servidor anda).
 */
async function servidorAnda(env) {
  const base = String(env.VITE_WHATSAPP_PANEL_URL || '').replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) return { responde: false, motivo: 'Falta VITE_WHATSAPP_PANEL_URL' }
  try {
    const r = await fetch(`${base}/api/salud`, { signal: AbortSignal.timeout(6000), headers: { 'Cache-Control': 'no-cache' } })
    const datos = await r.json().catch(() => null)
    const responde = typeof datos?.conexion === 'string'
    // Los servidores anteriores no dicen la línea: ahí cuenta solo lo que anotó el servidor.
    const linea = responde ? String(datos.linea || '').replace(/\D/g, '') || null : null
    return { responde, conexion: datos?.conexion || null, linea }
  } catch {
    return { responde: false }
  }
}

/* ---------------- Rutas ---------------- */

/**
 * Atiende `ruta` (lo que va después de /wa-lectura/api/, por ejemplo "chats/<jid>/mensajes").
 * Devuelve el cuerpo JSON, o null si ya respondió (redirecciones a R2).
 */
async function atender(env, req, res, ruta) {
  const metodo = req.method || 'GET'
  const partes = ruta.split('/').filter(Boolean).map(decodeURIComponent)
  const q = req.query || {}

  // Sin sesión: solo dice si la PC servidor contesta (lo usa el CRM para elegir qué abrir).
  if (partes[0] === 'servidor') {
    // Junto con si la vista sin conexión está abierta y cuándo se pidió borrar lo guardado.
    const { linea, ...estado } = await servidorAnda(env)
    // Su servidor está encendido y dice con qué línea corre: queda anotada para cuando se apague.
    if (linea) await anotarLineaDelCrm(env, hostDelPedido(req), linea).catch((err) => console.error('[whatsapp-lectura] anotar línea', err.message))
    const lectura = await lineaActual(env, req).then((l) => ajusteLectura(env, l)).catch(() => null)
    return { ...estado, lectura: lectura && { habilitada: lectura.habilitada, borradoEn: lectura.borradoEn, motivo: lectura.motivo } }
  }
  // Cambiar el ajuste: con el token del CRM (no la cookie), solo administradores.
  if (partes[0] === 'ajustes' && metodo === 'POST') return cambiarAjusteLectura(env, req)
  if (partes[0] === 'publico') {
    const host = req.headers['x-forwarded-host'] || req.headers.host
    // En Vercel llega x-forwarded-proto; en desarrollo (localhost) es http.
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host || '')
    const proto = String(req.headers['x-forwarded-proto'] || (local ? 'http' : 'https')).split(',')[0]
    return { origenesCrm: host ? [`${proto}://${host}`] : [] }
  }
  if (partes[0] === 'sesion' && partes[1] === 'salir') {
    ponerCookie(req, res, '', 0)
    return { ok: true }
  }
  if (partes[0] === 'sesion' && metodo === 'POST') return iniciarSesion(env, req, res)

  const usuario = usuarioDeCookie(env, req)
  if (!usuario) throw fallo(401, 'Volvé a abrir el WhatsApp desde el CRM.', { login: true })
  if (partes[0] === 'sesion') return { usuario, login: true }

  // Sin servidor no hay "quién está en cada chat": se acepta y no hace nada.
  if (partes[0] === 'viendo') return []
  if (metodo !== 'GET') throw fallo(423, SOLO_LECTURA)

  const [seccion, jid, sub, id, extra] = partes
  let linea
  try {
    linea = await lineaActual(env, req)
  } catch (err) {
    if (!err.extra?.sinLinea) throw err
    // Sin línea asignada: el panel abre igual, sin chats y con el aviso.
    if (seccion === 'estado') {
      return { conexion: 'nube', qr: null, puedeVincular: false, numeroLinea: null, yo: null, config: { descargarMedia: false, confirmarLectura: false, crm: false }, lecturaBorradoEn: 0, chatsOcultos: true, motivoOcultos: 'sinLinea' }
    }
    if (seccion === 'agentes' || seccion === 'log' || (seccion === 'chats' && !jid)) return []
    throw err
  }
  const lectura = await ajusteLectura(env, linea, { rapido: seccion === 'chats' && (sub === 'media' || sub === 'foto') })
  // Chats ocultos: el panel se sigue viendo (Conexión con el estado de la línea), pero no
  // se entrega ningún chat, mensaje, archivo ni foto.
  if (!lectura.habilitada) {
    if (seccion === 'chats' && !jid) return []
    if (seccion === 'chats' || seccion === 'buscar') {
      throw fallo(403, 'Los chats están ocultos: se ven solo con la PC servidor encendida.', { lecturaDesactivada: true })
    }
  }
  if (seccion === 'estado') {
    return {
      conexion: 'nube',
      qr: null,
      puedeVincular: false,
      numeroLinea: `+${linea}`,
      yo: { id: `${linea}@s.whatsapp.net`, telefono: `+${linea}`, nombre: null },
      config: { descargarMedia: false, confirmarLectura: false, crm: false },
      // Si se pidió borrar lo guardado después de que este navegador lo guardó, lo borra.
      lecturaBorradoEn: lectura.borradoEn || 0,
      // El panel muestra el aviso en Bandeja y no guarda nada en el navegador.
      chatsOcultos: !lectura.habilitada,
      motivoOcultos: lectura.habilitada ? null : lectura.motivo || 'admin',
    }
  }
  if (seccion === 'agentes') return []
  // La actividad del servidor, solo para los que manejan la línea (como en el servidor).
  if (seccion === 'log') return usuario.registro ? registroGuardado(env, linea) : []
  if (seccion === 'sofia') return estadoSofia(env, linea)
  if (seccion === 'buscar') return buscar(env, linea, q)
  if (seccion === 'chats' && !jid) return listarChats(env, linea)
  if (seccion === 'chats' && chatValido(jid)) {
    if (sub === 'mensajes' && !id) return paginaDeMensajes(env, linea, jid, { limite: q.limite, antes: q.antes || null, despuesTs: q.despuesTs })
    if (sub === 'mensajes' && id) return unMensaje(env, linea, jid, id)
    if (sub === 'media' && id && extra === 'miniatura') {
      // La miniatura de 480 px que armó el servidor al bajar la foto o el video.
      const m = await unMensaje(env, linea, jid, id)
      if (!m.media?.miniatura) throw fallo(404, 'Sin miniatura')
      res.statusCode = 302
      res.setHeader('Location', await enlaceR2(env, `lineas/${linea}/${m.media.miniatura}`, { mime: 'image/jpeg' }))
      res.setHeader('Cache-Control', 'private, max-age=3600')
      res.end()
      return null
    }
    if (sub === 'media' && id) {
      res.statusCode = 302
      res.setHeader('Location', await enlaceMedia(env, linea, jid, id, !!q.descargar))
      res.setHeader('Cache-Control', 'private, max-age=600')
      res.end()
      return null
    }
    if (sub === 'foto') {
      const { fotos } = await estadoGuardado(env, linea)
      if (!fotos[jid]?.tiene) throw fallo(404, 'Sin foto de perfil')
      res.statusCode = 302
      res.setHeader('Location', await enlaceR2(env, `lineas/${linea}/fotos/${clave(jid)}.jpg`, { mime: 'image/jpeg' }))
      res.setHeader('Cache-Control', 'private, max-age=3600')
      res.end()
      return null
    }
  }
  throw fallo(404, 'Esto no está disponible mientras el servidor del WhatsApp está apagado.')
}

/**
 * Handler para Vercel (y el servidor de desarrollo). `ruta` sale de ?wa= (la reescritura
 * de /wa-lectura/api/* en vercel.json) o del final de la URL.
 */
export async function handleWhatsappLectura(req, res, { env = process.env, ruta } = {}) {
  const enviar = (status, cuerpo) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(cuerpo))
  }
  try {
    const camino = String(ruta ?? (Array.isArray(req.query?.wa) ? req.query.wa.join('/') : req.query?.wa) ?? '')
    const cuerpo = await atender(env, req, res, camino)
    if (cuerpo !== null) enviar(200, cuerpo)
  } catch (err) {
    if (!err.status) console.error('[whatsapp-lectura]', err)
    enviar(err.status || 500, { error: err.status ? err.message : 'No se pudo leer el WhatsApp guardado.', ...(err.extra || {}) })
  }
}
