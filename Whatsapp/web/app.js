/* Bandeja de WhatsApp de la concesionaria. Habla con el servidor en /api y recibe los cambios en vivo por /api/eventos. */

/*
 * Solo lectura desde la base (NUBE): con la PC servidor apagada, el CRM abre una copia de
 * este panel en /wa-lectura/, que lee los chats guardados en vez de hablar con el servidor.
 * Todo /api/... va a /wa-lectura/api/... y no hay eventos en vivo. Servido por la PC
 * servidor (la ruta normal) esto no cambia nada.
 */
const NUBE = location.pathname.startsWith('/wa-lectura/')
// Celular: estilo de la app de WhatsApp de cada sistema (ver whatsapp.css, .ios / .android).
const SISTEMA = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : ''
if (SISTEMA) document.documentElement.classList.add(SISTEMA)
// Celular: buscador corto como la app. iPhone: barra fija arriba y título grande que se va con la lista.
if (matchMedia('(max-width: 720px)').matches) {
  const buscador = document.getElementById('search') // el script va al final del body: ya existe
  if (buscador) {
    buscador.placeholder = 'Buscar'
    // Como la app: al tocar el buscador aparece "‹" a la izquierda y se va el resto de arriba.
    const atras = document.createElement('button')
    atras.type = 'button'
    atras.className = 'icon-btn buscar-atras'
    atras.setAttribute('aria-label', 'Dejar de buscar')
    atras.innerHTML = SISTEMA === 'ios' // iPhone: "‹"; Android: "←"
      ? '<svg class="i" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>'
      : '<svg class="i"><use href="#i-back"/></svg>'
    buscador.closest('.search').before(atras)
    const pane = buscador.closest('.list-pane')
    const salirDeBuscar = () => {
      buscador.value = ''
      buscador.dispatchEvent(new Event('input', { bubbles: true }))
      buscador.blur()
      pane.classList.remove('buscando')
    }
    buscador.addEventListener('focus', () => {
      if (pane.classList.contains('buscando')) return
      pane.classList.add('buscando')
      pane.scrollTop = 0
      // El "atrás" del teléfono (gesto o botón) también sale de buscar, como la flecha.
      marcarEnHistorial({ nfBusqueda: true })
    })
    atras.addEventListener('click', () => (history.state?.nfBusqueda ? history.back() : salirDeBuscar()))
    addEventListener('popstate', (e) => {
      if (pane.classList.contains('buscando') && !e.state?.nfBusqueda) salirDeBuscar()
    })
  }
  const panel = document.querySelector('.list-pane')
  if (SISTEMA === 'ios' && panel) {
    // La barra de arriba: "•••" (modo teléfono), el "Chats" chico y el "+".
    const barra = document.createElement('div')
    barra.className = 'tel-top'
    barra.innerHTML = '<span class="tel-top-titulo" aria-hidden="true">Chats</span>'
    barra.prepend(document.querySelector('.tel-barra'))
    barra.append(document.querySelector('.new-chat'))
    panel.prepend(barra)
    let plegado = false
    panel.addEventListener('scroll', () => {
      const y = Math.max(0, panel.scrollTop)
      const caja = buscador?.closest('.search')
      if (caja) {
        // El buscador se desvanece, se achica y cierra su hueco apenas empieza el deslizamiento.
        const h = caja.offsetHeight
        const p = Math.min(1, y / h)
        caja.style.opacity = String(1 - p)
        caja.style.transform = p ? `scale(${1 - p * 0.06})` : ''
        caja.style.marginBottom = p ? `${-p * (h + 4)}px` : ''
      }
      // "Chats" chico: cuando el grande ya quedó debajo de la barra.
      const ahora = y >= clampTitulo()
      if (ahora !== plegado) panel.classList.toggle('plegado', (plegado = ahora))
    }, { passive: true })
  }
}
/** Alto del "Chats" grande (el ::before de la cabecera), para saber cuándo quedó tapado. */
function clampTitulo() {
  return Math.min(Math.max(26, innerWidth * 0.08), 34) * 1.1
}
const rutaApi = (ruta) => (NUBE && ruta.startsWith('/api/') ? `/wa-lectura${ruta}` : ruta)
if (NUBE) {
  const fetchOriginal = window.fetch.bind(window)
  window.fetch = (url, opciones) => fetchOriginal(typeof url === 'string' ? rutaApi(url) : url, opciones)
}

const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const ic = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pad = (n) => String(n).padStart(2, '0')
const fmtDur = (s) => `${Math.floor((s || 0) / 60)}:${pad(Math.floor((s || 0) % 60))}`
const fmtNum = (n) => new Intl.NumberFormat('es-AR').format(n || 0)
const domId = (id) => `m-${String(id).replace(/[^\w-]/g, '_')}`
const enc = encodeURIComponent

// Mensajes que se dibujan de a tandas: al subir en la conversación se agregan los anteriores.
const PAGINA = 60
// Techo de burbujas en pantalla: más arriba de esto, se sacan las más nuevas de abajo.
const MAX_DIBUJADOS = 500
// Mensajes que se piden al servidor por vez (al abrir un chat y al subir más allá).
const PAGINA_SERVIDOR = 400
const REACCIONES = ['👍', '❤️', '😂', '😮', '😢', '🙏']
const VELOCIDADES = [1, 1.5, 2]

function leerLocal(clave, porDefecto) {
  try {
    return JSON.parse(localStorage.getItem(clave)) ?? porDefecto
  } catch {
    return porDefecto
  }
}
function guardarLocal(clave, valor) {
  try {
    localStorage.setItem(clave, JSON.stringify(valor))
  } catch {}
}

/** Límites de archivos (los informa el servidor): bajar, como WhatsApp (2 GB); mandar desde acá. */
const limiteMb = () => state.config?.mediaMaxMb || 2048
const limiteSubidaMb = () => state.config?.subidaMaxMb || limiteMb()
const textoMb = (mb) => (mb >= 1024 && mb % 1024 === 0 ? `${mb / 1024} GB` : `${mb} MB`)

function fmtBytes(b) {
  if (!b) return '0 KB'
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++ }
  return `${b.toFixed(b < 10 && i > 0 ? 1 : 0).replace('.', ',')} ${u[i]}`
}
function hora(ts) {
  const d = new Date(ts * 1000)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** Como WhatsApp: Hoy, Ayer, el día de la semana si fue esta semana, o la fecha. */
function diaDe(ts) {
  const d = new Date(ts * 1000)
  const hoy = new Date()
  const dias = Math.round((new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000)
  if (dias <= 0) return 'Hoy'
  if (dias === 1) return 'Ayer'
  if (dias < 7) {
    const w = d.toLocaleDateString('es-AR', { weekday: 'long' })
    return w[0].toUpperCase() + w.slice(1)
  }
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
}
function horaLista(ts) {
  if (!ts) return ''
  const dia = diaDe(ts)
  if (dia === 'Hoy') return hora(ts)
  if (!dia.includes('/')) return dia
  return dia.slice(0, 6) + dia.slice(8)
}

const state = {
  view: 'inbox', filter: 'todos', q: '', verArchivados: false,
  chats: new Map(), activo: null, mensajes: new Map(), citados: new Map(), hayAnteriores: false, recorte: 0,
  visibles: PAGINA, pegadoAbajo: true, nuevosAbajo: 0, sinLeerDesde: null, sinLeerCantidad: 0,
  presencias: new Map(), respondiendo: null, menuBoton: null, velocidades: new Map(),
  conn: { conexion: 'iniciando', qr: null, yo: null }, config: {}, logs: [],
  grabacion: null, composerOff: null, revelados: new Set(), agentes: [],
}
const borradores = new Map(Object.entries(leerLocal('wa-borradores', {})))
const conectado = () => state.conn.conexion === 'conectado'

// Todo pedido lleva esta cabecera: el servidor rechaza los que cambian algo sin ella (ver exigirCabecera).
const CABECERA = { 'X-NF-WA': '1' }

async function api(ruta, { method = 'GET', json, body, headers } = {}) {
  const res = await fetch(ruta, {
    method,
    headers: { ...CABECERA, ...(json ? { 'Content-Type': 'application/json' } : headers) },
    body: json ? JSON.stringify(json) : body,
  })
  const data = await res.json().catch(() => ({}))
  if ((res.status === 401 || res.status === 403) && data.login) pantallaSinSesion(data, res.status)
  if (!res.ok) throw Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status, data })
  return data
}

/** Baja un archivo de la API (que exige la cabecera) con el nombre que le pone el servidor. */
/**
 * Descarga directa (el navegador la va guardando mientras llega): para los .zip con
 * archivos, que pueden pesar varios GB y no entran en la memoria de la página.
 */
function bajarDirecto(ruta) {
  const a = Object.assign(document.createElement('a'), { href: rutaApi(ruta), download: '' })
  document.body.append(a)
  a.click()
  a.remove()
}

/** ¿Con los archivos o solo el texto? null si se canceló. */
async function elegirExportacion(titulo) {
  const r = await confirmar('Con los archivos sale un .zip con una carpeta por chat (el número y el nombre) con el texto y las fotos, audios, videos, stickers y documentos que estén descargados. Puede pesar bastante.', {
    titulo, aceptar: 'Con los archivos', alternativa: 'Solo texto', icono: 'download',
  })
  return r === true ? 'archivos' : r === 'alternativa' ? 'texto' : null
}

/**
 * El respaldo local: todos los chats con todos sus archivos, siempre cifrado (descarga directa).
 * El servidor lo anota en el historial; si le falta la clave de cifrado, avisa en vez de bajar uno sin cifrar.
 */
async function exportarTodo() {
  if (NUBE) return toast('La PC servidor está apagada: el respaldo se baja con el servidor encendido.', 6000)
  // Sin la clave de cifrado el servidor no hace el respaldo (nunca sale uno sin cifrar): se avisa antes de bajar.
  if (state.config && state.config.respaldoCifrado === false) return toast('Falta WA_BACKUP_CLAVE en la configuración del servidor: el respaldo local va siempre cifrado.', 9000)
  if (matchMedia('(hover: none)').matches && !(await confirmar('Baja los chats con sus fotos, audios y videos (la primera vez, todo): puede pesar varios GB. Conviene hacerlo desde una computadora, o con wifi.', { titulo: '¿Descargar el respaldo en este teléfono?', aceptar: 'Descargar', icono: 'download' }))) return
  if (descargaEstado === 'bajando') return toast('El respaldo ya se está bajando en esta PC.')
  if (descargaEstado === 'pausada') return seguirRespaldo()
  // El CRM guarda este id: si se cierra la sesión, con él la pausa (src/crm/lib/descargaRespaldo.js).
  const id = idAlAzar()
  bajarDirecto(`/api/exportar?id=${id}&pc=${esteNavegador()}`)
  avisarAlCrm({ tipo: 'nf-wa:descarga-propia', id })
  descargaOculta = false
  avanceDescarga({ estado: 'bajando' })
}

const idAlAzar = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
// Este navegador, para el servidor: cada PC hace su propio respaldo.
const esteNavegador = () => {
  const id = leerLocal('nf-wa-pc', null) || idAlAzar()
  guardarLocal('nf-wa-pc', id)
  return id
}

/** Sigue el respaldo que quedó en pausa. */
async function seguirRespaldo() {
  try {
    const { sigue } = await api('/api/exportar/seguir', { method: 'POST', json: { pc: esteNavegador() } })
    if (!sigue) avanceDescarga({ estado: 'cortada', recien: true })
  } catch (err) {
    toast(err.message)
  }
}

/**
 * Avance de la descarga del respaldo: el servidor informa cuánto mandó (evento "exportacion"). Dentro del
 * CRM se pinta el botón "Historial"; la tarjeta queda para el teléfono y el panel suelto (ver .descarga).
 */
let descargaTimer = null
let descargaEstado = null
let descargaOculta = false // escondieron la tarjeta: no vuelve hasta que termine o quede en pausa
function avanceDescarga({ estado, hechos = 0, total = 0, recien = false }) {
  descargaEstado = estado
  const pausada = estado === 'pausada'
  const poner = (titulo, texto, pct = null) => {
    avisarAlCrm({ tipo: 'nf-wa:descarga', pct, texto, estado })
    // El título se lee en voz alta (role="status"): solo se toca cuando cambia.
    if ($('#descargaTitulo').textContent !== titulo) $('#descargaTitulo').textContent = titulo
    $('#descargaTexto').textContent = texto
  }
  // Con la tarjeta escondida, cómo terminó se dice con un aviso corto.
  const terminar = (titulo, texto) => {
    poner(titulo, texto)
    if (!$('#descarga').getClientRects().length) toast(`${titulo}. ${texto}`, 10000)
  }
  clearTimeout(descargaTimer)
  const barra = $('#descargaBarra')
  $('#descargaSeguir').hidden = estado === 'bajando' || estado === 'lista'
  $('#descargaSeguir').textContent = pausada ? 'Seguir' : 'Reiniciar'
  if (estado === 'bajando' || pausada) {
    $('#descarga').hidden = descargaOculta && !pausada
    const pct = total ? Math.min(99, Math.floor((hechos / total) * 100)) : 0
    barra.value = pct
    const cuanto = total ? `${pct}% · ${fmtBytes(hechos)} de ${fmtBytes(total)}. ` : ''
    if (pausada) poner('Respaldo en pausa', `${cuanto}Se cerró la sesión del CRM. Tocá para seguir.`, pct)
    else poner('Descargando el respaldo…', `${cuanto}No cierres el CRM ni la sesión, ni apagues la PC, hasta que termine.`, pct)
    // El servidor avisa cada 20 s como mucho. Si se reinicia o se corta internet, no llega ningún aviso más.
    descargaTimer = setTimeout(() => {
      descargaEstado = null
      terminar('Sin noticias de la descarga', 'Fijate que la PC servidor esté encendida. Si la descarga se cortó, hay que empezar de nuevo.')
    }, 180_000)
    return
  }
  if (estado === 'cortada') {
    barra.value = 0
    const texto = 'El último respaldo se cortó y no quedó guardado. Hay que hacerlo de nuevo.'
    poner('El respaldo se cortó', texto, 0)
    if (!recien) return // se cortó antes de entrar: alcanza con el botón
    $('#descarga').hidden = false
    if (!$('#descarga').getClientRects().length) toast(texto, 10000)
  } else {
    // Terminó: se muestra aunque hayan ocultado la barra.
    $('#descarga').hidden = false
    barra.value = 100
    terminar('Respaldo descargado', 'Guardá el archivo .enc junto con los anteriores.')
  }
  if (state.view === 'connect') renderRespaldoMensajes()
}

/*
 * Cargar un respaldo (.zip o .rar): la exportación de este sistema o la del celular. Se
 * sube de a partes (el túnel corta los pedidos grandes) y el servidor lo procesa en
 * segundo plano: el avance llega por el canal en vivo (evento "importacion").
 */
const PARTE_MB = 20
async function cargarRespaldo(archivo) {
  if (!archivo || !/\.(zip|rar|enc)$/i.test(archivo.name)) return toast('Elegí un archivo .enc (respaldo de acá), .zip o .rar.', 5000)
  const mb = (archivo.size / 1024 / 1024).toFixed(1)
  const seguir = await confirmar(
    `Se suman al historial los mensajes, fotos, audios y documentos de "${archivo.name}" (${mb} MB) que todavía no estén guardados. No se borra ni se pisa nada, y cargarlo dos veces no duplica.\n\nSirve la exportación de este sistema y la de "Exportar chat" del celular. Un grupo se reconoce por su nombre.`,
    { titulo: '¿Cargar este respaldo?', aceptar: 'Cargar', icono: 'download' },
  )
  if (!seguir) return
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
  const parte = Math.max(1, Math.min(PARTE_MB, limiteSubidaMb() - 1)) * 1024 * 1024
  try {
    for (let desde = 0, n = 0; desde < archivo.size; desde += parte, n++) {
      toast(`Subiendo el respaldo… ${Math.min(100, Math.round(((desde + parte) / archivo.size) * 100))}%`, 600000)
      await api(`/api/importar/parte?id=${id}&n=${n}`, { method: 'POST', body: archivo.slice(desde, desde + parte), headers: { 'Content-Type': 'application/octet-stream' } })
    }
    await api('/api/importar/procesar', { method: 'POST', json: { id, nombre: archivo.name } })
    toast('Respaldo subido. Cargando los mensajes…', 600000)
  } catch (err) {
    toast(`No se pudo cargar el respaldo: ${err.message}`, 8000)
  }
}

function avanceRespaldo(d) {
  if (d.estado === 'cargando') {
    toast(d.total ? `Cargando el respaldo… chat ${d.paso} de ${d.total}${d.chat ? ` (${d.chat})` : ''}` : 'Cargando el respaldo…', 600000)
    return
  }
  if (d.estado === 'error') {
    toast(`No se pudo cargar el respaldo: ${d.error}`, 9000)
    return
  }
  const r = d.resumen || {}
  toast('Respaldo cargado.', 2500)
  sincronizar()
  const partes = [
    `${fmtNum(r.mensajes)} mensajes y ${fmtNum(r.archivos)} archivos sumados en ${fmtNum(r.chats)} chats.`,
    r.yaEstaban ? `${fmtNum(r.yaEstaban)} ya estaban guardados.` : '',
    r.viejos ? `${fmtNum(r.viejos)} eran más viejos que lo que se guarda y no se cargaron.` : '',
    r.archivosFaltantes ? `${fmtNum(r.archivosFaltantes)} archivos nombrados en el texto no venían en el respaldo.` : '',
    r.salteados?.length ? `Chats que no se cargaron:\n${r.salteados.slice(0, 8).map((s) => `• ${s.archivo}: ${s.motivo}`).join('\n')}${r.salteados.length > 8 ? `\n… y ${r.salteados.length - 8} más` : ''}` : '',
  ].filter(Boolean)
  // Solo quien lo cargó ve el resumen (los demás, el aviso corto).
  if (respaldoPropio) confirmar(partes.join('\n\n'), { titulo: 'Respaldo cargado', aceptar: 'Listo', cancelar: null, icono: 'circle-check' })
  respaldoPropio = false
}
let respaldoPropio = false

async function bajarArchivo(ruta, porDefecto) {
  const res = await fetch(ruta, { headers: CABECERA })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error || `Error ${res.status}`)
  }
  const disp = res.headers.get('content-disposition') || ''
  const m = /filename\*=UTF-8''([^;]+)/i.exec(disp) || /filename="([^"]+)"/i.exec(disp)
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: m ? decodeURIComponent(m[1]) : porDefecto })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

let toastTimer
function toast(texto, ms = 3200) {
  const el = $('#toast')
  el.textContent = texto
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), ms)
}

/**
 * Pregunta con un diálogo del panel (no el confirm() del navegador). Devuelve una promesa:
 * true si se tocó `aceptar`. Esc o tocar afuera es cancelar. Con `cancelar: null` es un
 * aviso de un solo botón. `icono`: un ícono grande arriba (por ejemplo 'lock').
 */
/** Devuelve true (aceptar), false (cancelar) o 'alternativa' (el tercer botón, si lo hay). */
function confirmar(texto, { titulo = '', aceptar = 'Aceptar', cancelar = 'Cancelar', alternativa = '', icono = '' } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog')
    dlg.className = 'dlg confirmar-dlg'
    dlg.innerHTML = `${icono ? `<div class="confirmar-icono">${ic(icono)}</div>` : ''}${titulo ? `<h2>${esc(titulo)}</h2>` : ''}<p class="confirmar-texto">${esc(texto)}</p>
      <div class="btn-row">
        ${cancelar ? `<button type="button" class="btn ghost" data-r="no">${esc(cancelar)}</button>` : ''}
        ${alternativa ? `<button type="button" class="btn ghost" data-r="alt">${esc(alternativa)}</button>` : ''}
        <button type="button" class="btn primary" data-r="si" autofocus>${esc(aceptar)}</button>
      </div>`
    let respuesta = false
    dlg.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]')?.dataset.r
      // Un clic en el fondo cae sobre el propio <dialog>, pero fuera de su recuadro.
      const c = dlg.getBoundingClientRect()
      const afuera = e.target === dlg && (e.clientX < c.left || e.clientX > c.right || e.clientY < c.top || e.clientY > c.bottom)
      if (r || afuera) {
        respuesta = r === 'si' ? true : r === 'alt' ? 'alternativa' : false
        dlg.close()
      }
    })
    dlg.addEventListener('close', () => {
      dlg.remove()
      resolve(respuesta)
    })
    document.body.append(dlg)
    dlg.showModal()
  })
}

/* ---------------- Formato de WhatsApp ---------------- */

/**
 * *negrita*, _cursiva_, ~tachado~, ```monoespaciado```, links y menciones, sobre texto ya
 * escapado. `menciones` ({ "549...": "Nombre" }) cambia cada "@número" por "@Nombre".
 */
function formatear(texto, menciones = null) {
  const links = []
  let html = esc(texto)
  if (menciones) {
    html = html.replace(/@(\d{6,15})/g, (todo, digitos) => (menciones[digitos] ? `<b class="mencion">@${esc(menciones[digitos])}</b>` : todo))
  }
  html = html.replace(/\b(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?]|www\.[^\s<]+[^\s<.,:;"')\]!?])/gi, (url) => {
    links.push(url)
    return `\u0000${links.length - 1}\u0000`
  })
  // Teléfonos: como en WhatsApp Web, al tocarlos sale "Chatear con…" / "Copiar número".
  // shortcut: sin libphonenumber; 8–15 dígitos, sin fechas ni montos con puntos de miles.
  html = html.replace(/(^|[^\w+.,/-])(\+?\d[\d ().-]{5,}\d)(?![\w-])/g, (todo, antes, num) => {
    const digitos = num.replace(/\D/g, '')
    if (digitos.length < 8 || digitos.length > 15 || /^\d{1,3}(\.\d{3})+$/.test(num) || /^\d{4}-\d\d-\d\d$/.test(num)) return todo
    return `${antes}<a href="#" class="tel" data-tel="${digitos}">${num}</a>`
  })
  html = html
    .replace(/```([\s\S]+?)```/g, '<code>$1</code>')
    .replace(/(^|[\s(>])\*(?=\S)([^*\n]*?\S)\*(?=$|[\s.,!?:;)<])/g, '$1<strong>$2</strong>')
    .replace(/(^|[\s(>])_(?=\S)([^_\n]*?\S)_(?=$|[\s.,!?:;)<])/g, '$1<em>$2</em>')
    .replace(/(^|[\s(>])~(?=\S)([^~\n]*?\S)~(?=$|[\s.,!?:;)<])/g, '$1<s>$2</s>')
  // El \u0000 es un centinela propio: marca dónde estaban los links mientras se escapa el
  // resto del texto. No puede aparecer en un mensaje de WhatsApp.
  // eslint-disable-next-line no-control-regex
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => {
    const url = links[i]
    const href = url.startsWith('www.') ? `https://${url}` : url
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`
  })
}

// Foto que no carga (la borraron de R2): prueba con la siguiente del auto y, si no queda ninguna, deja el ícono.
document.addEventListener('error', (e) => {
  const img = e.target
  if (!(img instanceof HTMLImageElement) || !img.closest?.('.vehiculo-foto')) return
  const [siguiente, ...resto] = (img.dataset.otras || '').split('|').filter(Boolean)
  if (siguiente) {
    img.dataset.otras = resto.join('|')
    img.src = siguiente
  } else {
    img.replaceWith(Object.assign(document.createElement('span'), { className: 'sin-foto', innerHTML: ic('store') }))
  }
}, true)

document.addEventListener('click', (e) => {
  document.querySelector('.menu-tel')?.remove()
  const a = e.target.closest?.('a.tel')
  if (!a) return
  e.preventDefault()
  const tel = a.dataset.tel
  // Un celular argentino suelto (sin 54) se completa con el código del país.
  const completo = tel.length === 10 ? `549${tel}` : /^54[1-8]\d{9}$/.test(tel) ? `549${tel.slice(2)}` : tel
  const menu = Object.assign(document.createElement('div'), { className: 'menu-msg menu-tel', role: 'menu' })
  menu.innerHTML = `<button class="item" role="menuitem" data-a="chat">${ic('chat')}Chatear con +${esc(completo)}</button><button class="item" role="menuitem" data-a="copiar">${ic('copy')}Copiar número de teléfono</button>`
  const r = a.getBoundingClientRect()
  menu.style.left = `${Math.min(r.left, innerWidth - 260)}px`
  menu.style.top = `${Math.min(r.bottom + 4, innerHeight - 110)}px`
  menu.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-a]')
    if (!b) return
    if (b.dataset.a === 'chat') escribirleA(completo)
    else navigator.clipboard?.writeText(`+${completo}`).then(() => toast('Número copiado'))
  })
  document.body.append(menu)
  e.stopPropagation()
})

const segmentador = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('es', { granularity: 'grapheme' }) : null
/** Mensajes de 1 a 3 emojis se muestran grandes, como en WhatsApp. */
function soloEmojis(texto) {
  const t = (texto || '').trim()
  if (!t || /[0-9#*a-z]/i.test(t) || !/\p{Extended_Pictographic}/u.test(t)) return false
  // El ZWJ (U+200D) y el selector de variación (U+FE0F) van a propósito: son las piezas
  // con las que WhatsApp arma los emojis compuestos (familias, banderas, tonos de piel).
  // eslint-disable-next-line no-misleading-character-class
  if (!/^[\p{Extended_Pictographic}\p{Emoji_Component}‍️\s]+$/u.test(t)) return false
  const cantidad = segmentador ? [...segmentador.segment(t.replace(/\s/g, ''))].length : t.length
  return cantidad <= 3
}

/* ---------------- Lista de chats ---------------- */

const FILTROS = [
  { id: 'todos', label: 'Todos', test: () => true },
  { id: 'no-leidos', label: 'No leídos', test: (c) => c.noLeidos > 0 },
  { id: 'grupos', label: 'Grupos', test: (c) => c.esGrupo },
  { id: 'sofia', label: 'Sofía', test: (c) => !!c.sofiaTs },
]
const PREVIA = {
  imagen: ['image', 'Foto'], video: ['video', 'Video'], gif: ['video', 'GIF'], nota_voz: ['mic', 'Nota de voz'],
  audio: ['mic', 'Audio'], documento: ['file', 'Documento'], sticker: ['image', 'Sticker'],
  ubicacion: ['pin', 'Ubicación'], contacto: ['user', 'Contacto'], producto: ['store', 'Producto'], una_vez: ['clock', 'Para ver una vez'],
}

function iniciales(c) {
  const n = c?.nombre || ''
  if (!n || n.startsWith('+') || /^\d/.test(n)) return ic('user')
  return esc(n.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase())
}
function avatarHtml(c) {
  const foto = c?.foto ? `<img src="${rutaApi(`/api/chats/${enc(c.id)}/foto?v=${c.foto}`)}" alt="" loading="lazy">` : ''
  return `<span class="avatar" data-jid="${esc(c?.id || '')}">${iniciales(c)}${foto}</span>`
}

function tickHtml(estado) {
  if (estado === 'leido' || estado === 'reproducido') return `<span class="tick read">${ic('checks')}</span>`
  if (estado === 'entregado') return `<span class="tick">${ic('checks')}</span>`
  if (estado === 'enviado') return `<span class="tick">${ic('check')}</span>`
  if (['pendiente', 'en_cola', 'enviando'].includes(estado)) return `<span class="tick">${ic('clock')}</span>`
  if (estado === 'error') return `<span class="tick err">${ic('alert')}</span>`
  return ''
}

/** "escribiendo…" y "grabando audio…" duran 25 s si WhatsApp no avisa que terminó. */
function actividadDe(chatId) {
  const p = state.presencias.get(chatId)
  if (!p || Date.now() - p.recibido > 25000) return null
  // En un grupo, con el nombre de quien escribe ("Seba está escribiendo…").
  const quien = p.quien ? `${p.quien} está ` : ''
  if (p.estado === 'composing') return `${quien}escribiendo…`
  if (p.estado === 'recording') return `${quien}grabando audio…`
  return null
}

/** Texto sin los símbolos de formato (*, _, ~, ```), como en las vistas previas de WhatsApp. */
function sinFormato(texto) {
  return String(texto || '')
    .replace(/```([\s\S]+?)```/g, '$1')
    .replace(/(^|[\s(])([*_~])(?=\S)([^*_~\n]*?\S)\2(?=$|[\s.,!?:;)])/g, '$1$3')
}

/** Última actividad del chat: la más nueva entre la línea de Neifert y Sofía (un chat solo de Sofía tiene ultimoTs 0). */
const actividadTs = (c) => Math.max(c.ultimoTs || 0, c.sofiaTs || 0)

/**
 * Agrupa los mensajes de Sofía consecutivos (ya ordenados por ts) en arreglos; un mensaje de
 * otro tipo, o un cambio de día según `claveDia`, corta el grupo. Los demás pasan tal cual.
 */
function bloquesSofia(mensajes, claveDia = () => '') {
  const salida = []
  for (const m of mensajes) {
    const previo = salida.at(-1)
    if (!m.sofia) salida.push(m)
    else if (Array.isArray(previo) && claveDia(previo.at(-1)) === claveDia(m)) previo.push(m)
    else salida.push([m])
  }
  return salida
}

/** Pie del recuadro de Sofía: derivó a una persona, sigue atendiendo (último y < 30 min) o terminó. */
function pieBloqueSofia(ms, esUltimo, ahoraSeg = Date.now() / 1000) {
  const asistente = ms.find((x) => x.sofia?.asistente)?.sofia.asistente || 'Asistente'
  const ultimoBot = [...ms].reverse().find((x) => x.sofia?.rol === 'bot')
  if (ultimoBot?.sofia.derivo) return { clase: 'derivo', texto: `${asistente} derivó a una persona · ${hora(ms.at(-1).ts)}` }
  if (esUltimo && ahoraSeg - ms.at(-1).ts < 1800) return { clase: 'atendiendo', texto: `${asistente} está atendiendo…` }
  return { clase: '', texto: `${asistente} terminó · ${hora(ms.at(-1).ts)}` }
}

function bloqueSofiaHtml(ms, esUltimo) {
  const asistente = ms.find((x) => x.sofia?.asistente)?.sofia.asistente || 'Asistente'
  const pie = pieBloqueSofia(ms, esUltimo)
  return `<div class="sofia-bloque"><div class="sofia-cab">🤖 ${esc(asistente)} inició la conversación · ${hora(ms[0].ts)}</div>${ms.map((m, i) => msgHtml(m, i === 0 || ms[i - 1].deMi !== m.deMi)).join('')}<div class="sofia-pie ${pie.clase}">${esc(pie.texto)}</div></div>`
}

function previaHtml(c) {
  const actividad = actividadDe(c.id)
  if (actividad) return `<span class="row-prev escribiendo">${actividad}</span>`
  const borrador = c.id !== state.activo && borradores.get(c.id)
  if (borrador) return `<span class="row-prev"><span class="borrador">Borrador:</span> ${esc(borrador)}</span>`
  // Si Sofía contestó después del último mensaje de la línea, la vista previa es su respuesta.
  if (c.sofiaTs > (c.ultimoTs || 0) && c.sofiaUltimo?.texto) return `<span class="row-prev sofia-prev"><i>${esc(c.sofiaAsistente || 'Sofía')}: ${esc(sinFormato(c.sofiaUltimo.texto))}</i></span>`
  const u = c.ultimo
  if (!u) return '<span class="row-prev"></span>'
  if (u.eliminado) return `<span class="row-prev deleted">${ic('history')}Se eliminó este mensaje</span>`
  const p = PREVIA[u.tipo]
  const texto = u.texto ? esc(sinFormato(u.texto)) : p ? p[1] : ''
  // En un grupo importa quién habló, igual que en WhatsApp: "Seba: buenas".
  const quien = c.esGrupo && !u.deMi && u.autorNombre ? `<b class="prev-autor">${esc(u.autorNombre)}:</b> ` : ''
  return `<span class="row-prev">${u.deMi ? tickHtml(u.estado) : ''}${quien}${p ? ic(p[0]) : ''}${texto}</span>`
}

/** Como WhatsApp: primero los fijados (el último fijado arriba), después por actividad. */
function ordenChats(a, b) {
  const fa = a.fijado || 0
  const fb = b.fijado || 0
  if (!fa !== !fb) return fa ? -1 : 1
  if (fa && fb && fa !== fb) return fb - fa
  return actividadTs(b) - actividadTs(a)
}

let listaPendiente = false
function pedirLista() {
  if (listaPendiente) return
  listaPendiente = true
  requestAnimationFrame(() => { listaPendiente = false; renderList() })
}

/**
 * Título y subtítulo de un chat. A un contacto que no está en la agenda se lo identifica
 * por su número, y debajo va el nombre que esa persona se puso en WhatsApp.
 */
function rotuloChat(c) {
  if (c.esGrupo) return { titulo: c.nombre, sub: '' }
  if (c.guardadoEnAgenda) {
    return { titulo: c.nombre, sub: c.telefono && c.nombre !== c.telefono ? c.telefono : '' }
  }
  const apodo = c.pushName || c.notify || ''
  return {
    titulo: c.telefono || c.nombre,
    sub: apodo && apodo !== c.telefono ? apodo : '',
    subEsNombre: true,
  }
}

function sofiaPillHtml(c) {
  const nombre = c.sofiaAsistente || 'Sofía'
  const n = c.sofiaNoVistos || 0
  const ultimo = c.sofiaUltimo?.texto ? String(c.sofiaUltimo.texto).replace(/\s+/g, ' ') : ''
  const titulo = [
    `${nombre} atendió este chat`,
    n > 0 && (n === 1 ? '1 mensaje sin ver' : `${n} mensajes sin ver`),
    ultimo && `Última respuesta: ${ultimo.length > 80 ? `${ultimo.slice(0, 80)}…` : ultimo}`,
  ].filter(Boolean).join(' · ')
  return `<span class="agente-tag sofia-tag" title="${esc(titulo)}">🤖<span>${esc(nombre)}${n > 0 ? ` ${n}` : ''}</span></span>`
}

function filaChat(c) {
  const r = rotuloChat(c)
  const sub = r.sub ? `<span class="row-sub ${r.subEsNombre ? '' : 'tnum'}">${esc(r.sub)}</span>` : ''
  const ocupante = sesion.login ? ocupanteDe(c.id) : null
  const otros = otrosEnChat(c.id)
  const iconos = [
    // Sin login no hay bloqueo: solo se avisa quién más lo tiene abierto.
    !ocupante && otros.length ? `<span class="agente-tag" title="${esc(nombresLista(otros))} ${otros.length === 1 ? 'está' : 'están'} en este chat">${ic('user')}<span>${esc(nombresLista(otros))}</span></span>` : '',
    c.sofiaTs ? sofiaPillHtml(c) : '',
    c.silenciado ? ic('mute') : '',
    c.fijado && !c.archivado ? ic('fijado') : '',
    c.noLeidos ? `<span class="unread tnum">${c.noLeidos}</span>` : '',
  ].join('')
  const clases = ['row', c.id === state.activo && 'active', c.noLeidos && 'has-unread', c.silenciado && 'silenciado', ocupante && 'ocupado'].filter(Boolean).join(' ')
  const titulo = ocupante ? ` title="${esc(ocupante.nombre)} está atendiendo este chat"` : ''
  return `<button class="${clases}" data-chat="${esc(c.id)}"${titulo}>
    ${ocupante ? `<span class="ocupado-cinta">${ic('lock')}<span>${esc(primerNombre(ocupante.nombre))}</span></span>` : ''}
    ${avatarHtml(c)}
    <span class="row-main">
      <span class="row-top"><span class="row-name ${r.subEsNombre ? 'tnum' : ''}">${esc(r.titulo)}</span></span>${sub}
      ${previaHtml(c)}
    </span>
    <span class="row-side"><span class="tnum">${horaLista(actividadTs(c))}</span><span class="row-icons">${iconos}</span></span>
  </button>`
}

/*
 * Cambia el contenido de una lista reusando las filas que no cambiaron (mismo HTML): así no se
 * vuelven a cargar las fotos y no parpadea al volver de un chat o cuando llega un mensaje.
 */
function pintar(contenedor, html) {
  if (Array.isArray(html)) return pintarPartes(contenedor, html)
  const plantilla = document.createElement('template')
  plantilla.innerHTML = html
  // Cada fila se reconoce por su chat / mensaje: si cambió algo, se corrige en el lugar.
  const clave = (el) => el.dataset.chat || el.id || el.dataset.act || el.outerHTML
  const libres = new Map()
  for (const viejo of contenedor.children) {
    const k = clave(viejo)
    libres.has(k) ? libres.get(k).push(viejo) : libres.set(k, [viejo])
  }
  const nuevos = []
  const final = [...plantilla.content.children].map((n) => {
    const viejo = libres.get(clave(n))?.shift()
    if (viejo) return igualar(viejo, n)
    nuevos.push(n)
    return n
  })
  if (final.length !== contenedor.children.length || final.some((n, i) => n !== contenedor.children[i])) contenedor.replaceChildren(...final)
  return nuevos
}

/*
 * Lo mismo que pintar, para listas largas (la de chats): cada fila llega como texto y se
 * compara con el texto con que se dibujó la vez anterior. Las que no cambiaron no se vuelven
 * a leer ni a armar: con cientos de chats, armarlas todas trababa la animación al entrar o
 * salir de un chat (con la búsqueda, que deja pocas filas, andaba bien).
 */
const claveDeHtml = (h) => /data-chat="([^"]*)"/.exec(h)?.[1] || /data-act="([^"]*)"/.exec(h)?.[1] || h
function pintarPartes(contenedor, partes) {
  const viejos = new Map()
  for (const el of contenedor.children) if (el.__html) viejos.set(claveDeHtml(el.__html), el)
  const nuevos = []
  const final = partes.map((h) => {
    const viejo = viejos.get(claveDeHtml(h))
    if (viejo && viejo.__html === h) return viejo
    const plantilla = document.createElement('template')
    plantilla.innerHTML = h
    const n = plantilla.content.firstElementChild
    const el = viejo ? igualar(viejo, n) : n
    el.__html = h
    if (!viejo) nuevos.push(el)
    return el
  })
  if (final.length !== contenedor.children.length || final.some((n, i) => n !== contenedor.children[i])) contenedor.replaceChildren(...final)
  return nuevos
}

/** Deja `viejo` igual a `nuevo` tocando solo lo distinto. Las fotos que no cambiaron siguen
 *  siendo el mismo elemento: no se vuelven a cargar (cambiar el nodo entero parpadeaba). */
function igualar(viejo, nuevo) {
  if (viejo.nodeType !== nuevo.nodeType || viejo.nodeName !== nuevo.nodeName) return nuevo
  if (viejo.nodeType === Node.TEXT_NODE || viejo.nodeType === Node.COMMENT_NODE) {
    if (viejo.data !== nuevo.data) viejo.data = nuevo.data
    return viejo
  }
  if (viejo.outerHTML === nuevo.outerHTML) return viejo
  for (const { name } of [...viejo.attributes]) if (!nuevo.hasAttribute(name)) viejo.removeAttribute(name)
  for (const { name, value } of nuevo.attributes) if (viejo.getAttribute(name) !== value) viejo.setAttribute(name, value)
  igualarHijos(viejo, nuevo)
  return viejo
}

function igualarHijos(contenedor, molde) {
  const viejos = [...contenedor.childNodes]
  const nuevos = [...molde.childNodes]
  if (viejos.length !== nuevos.length) return contenedor.replaceChildren(...nuevos)
  nuevos.forEach((n, i) => {
    const r = igualar(viejos[i], n)
    if (r !== viejos[i]) viejos[i].replaceWith(r)
  })
}

/** Como innerHTML, pero corrigiendo en el lugar (ver igualar). */
function parchar(contenedor, html) {
  const plantilla = document.createElement('template')
  plantilla.innerHTML = html
  igualarHijos(contenedor, plantilla.content)
}

/* Fila tocada: como en el iPhone, se marca si el dedo se queda quieto un instante. Con
   :active se marcaba apenas se apoyaba el dedo y al deslizar la lista las filas titilaban. */
let filaPulsada = null
let pulsoTimer = 0
const soltarFila = () => {
  clearTimeout(pulsoTimer)
  filaPulsada?.classList.remove('pulsada')
  filaPulsada = null
}
document.addEventListener('pointerdown', (e) => {
  const fila = e.pointerType !== 'mouse' && e.target.closest?.('#chatList .row')
  if (!fila) return
  soltarFila()
  pulsoTimer = setTimeout(() => (filaPulsada = fila).classList.add('pulsada'), 70)
}, { passive: true })
for (const ev of ['pointerup', 'pointercancel', 'scroll']) document.addEventListener(ev, () => setTimeout(soltarFila, ev === 'pointerup' ? 120 : 0), { passive: true, capture: true })

/** Curva de iOS para entrar y salir de pantallas. */
const CURVA_IOS = 'cubic-bezier(0.32, 0.72, 0, 1)'
const conMovimiento = () =>
  matchMedia('(max-width: 720px)').matches &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches &&
  !document.documentElement.classList.contains('sin-anim')

/*
 * Lista larga (hay líneas con casi 2000 chats): se dibujan las primeras filas y se agregan
 * más al acercarse al final, como la app. Dibujarla entera con cada evento en vivo dejaba
 * el celular (sobre todo Android) ocupado y se tildaba al tocar cualquier cosa.
 */
const FILAS_TANDA = 80
let filasVisibles = FILAS_TANDA
document.addEventListener('scroll', (e) => {
  const el = e.target
  if (!(el instanceof Element) || !(el.id === 'chatList' || el.classList.contains('list-pane'))) return
  if (el.scrollTop + el.clientHeight < el.scrollHeight - 1500) return
  if ($('#chatList').querySelectorAll(':scope > .row').length < filasVisibles) return // ya están todas
  filasVisibles += FILAS_TANDA
  pedirLista()
}, { capture: true, passive: true })

function renderList() {
  const espera = quietoHasta - performance.now()
  if (espera > 0) {
    clearTimeout(listaLuego)
    listaLuego = setTimeout(renderList, espera)
    return
  }
  const todos = [...state.chats.values()]
  const archivados = todos.filter((c) => c.archivado)
  if (state.verArchivados && !archivados.length) state.verArchivados = false
  const q = state.q.trim().toLowerCase()

  // Al buscar se incluyen los archivados, igual que en WhatsApp Web.
  let base = q ? todos : state.verArchivados ? archivados : todos.filter((c) => !c.archivado)
  base = base.sort(ordenChats)

  if (state.verArchivados && !q) {
    parchar($('#filters'), `<div class="list-title"><button class="icon-btn" data-act="salir-archivados" aria-label="Volver a los chats">${ic('back')}</button>Archivados</div>`)
  } else {
    parchar($('#filters'), FILTROS.map((f) =>
      `<button class="chip" data-filter="${f.id}" aria-pressed="${state.filter === f.id}">${f.label}<em class="tnum">${base.filter(f.test).length}</em></button>`,
    ).join(''))
  }

  const filtro = state.verArchivados && !q ? FILTROS[0] : FILTROS.find((f) => f.id === state.filter)
  const filas = base.filter(filtro.test).filter((c) => !q || `${c.nombre} ${c.telefono || ''} ${c.ultimo?.texto || ''}`.toLowerCase().includes(q))

  const archivadosNoLeidos = archivados.filter((c) => c.noLeidos > 0).length
  const filaArchivados = !state.verArchivados && !q && archivados.length
    ? `<button class="archivados-row" data-act="ver-archivados">${ic('archive')}Archivados<span class="n tnum">${archivadosNoLeidos || ''}</span></button>`
    : ''

  let vacio = ''
  if (!filas.length) {
    if (q) vacio = 'Ningún chat coincide con la búsqueda.'
    else if (state.verArchivados) vacio = 'No hay chats archivados.'
    else if (state.filter === 'no-leidos') vacio = 'No hay chats sin leer.'
    else if (state.filter === 'sofia') vacio = 'Sofía todavía no atendió ningún chat.'
    else if (state.filter === 'grupos') vacio = 'No hay grupos en la bandeja. Traelos con el botón de actualizar, arriba a la derecha.'
    else vacio = 'Todavía no hay chats. Cuando la línea reciba o envíe un mensaje, aparece acá.'
  }
  const res = resultadosHtml()
  // Con búsqueda activa, "sin chats" no es un vacío: los mensajes pueden coincidir igual.
  const cuerpo = filas.length ? filas.slice(0, filasVisibles).map((c) => filaChat(c).trim()) : q && res ? [] : [`<div class="empty">${vacio}</div>`]
  // Los resultados de mensajes pueden ser varios elementos: se separan para pintarlos de a uno.
  const plantillaRes = document.createElement('template')
  plantillaRes.innerHTML = res
  pintar($('#chatList'), [filaArchivados, ...cuerpo, ...[...plantillaRes.content.children].map((e) => e.outerHTML)].filter(Boolean))
  if (!precargaLanzada && state.chats.size && state.conn.conexion === 'conectado') {
    precargaLanzada = true
    setTimeout(precargarChats, 1500)
  }

  // Para una bandeja de trabajo no se esconde nada: el total de la pestaña cuenta también
  // los chats silenciados (silenciar solo apaga los avisos), igual que el filtro "No leídos".
  const total = todos.filter((c) => !c.archivado).reduce((s, c) => s + (c.noLeidos || 0), 0)
  document.title = `${total ? `(${total}) ` : ''}WhatsApp Neifert`
}

/* ---------------- Conversación ---------------- */

// Lo último que se vio de cada chat en esta sesión: con el servidor caído, los chats se
// pueden seguir leyendo (solo lectura) con lo que ya estaba cargado.
const leidosEnSesion = new Map() // chatId → { mensajes, hayAnteriores }
const MAX_CHATS_GUARDADOS = 40
function guardarLeido(id) {
  if (!id || !state.mensajes.size) return
  leidosEnSesion.delete(id)
  leidosEnSesion.set(id, { mensajes: ordenados(), hayAnteriores: state.hayAnteriores })
  if (leidosEnSesion.size > MAX_CHATS_GUARDADOS) leidosEnSesion.delete(leidosEnSesion.keys().next().value)
}
// Sin servidor: se cortó la conexión con la PC ('servicio') o se lee de la base porque está apagada ('nube').
const sinServidor = () => state.conn.conexion === 'servicio' || state.conn.conexion === 'nube'

/* ---------------- Modo lectura (NUBE): precarga por tandas y caché del navegador ---------------- */

/*
 * Con la PC servidor apagada los mensajes salen de Supabase. Para no pedirle todo de golpe:
 *   - Se precargan en segundo plano, del chat más reciente al más viejo, de a 5 chats a la
 *     vez. Primero la tanda más nueva de cada chat; después las anteriores, también de la
 *     más nueva a la más vieja.
 *   - Todo lo que se trae queda en el navegador (IndexedDB: localStorage no alcanza para
 *     miles de mensajes). Al volver a entrar se muestra al instante y a la base solo se le
 *     piden los chats con mensajes nuevos, y de esos solo lo nuevo.
 * Con el servidor encendido nada de esto se usa: los mensajes salen del servidor.
 */
const SEGMENTO_NUBE = 100
const PARALELO_NUBE = 5

const cacheNube = (() => {
  let db = null
  const abrir = () =>
    (db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open('nf-wa-lectura', 1)
      r.onupgradeneeded = () => {
        r.result.createObjectStore('lista')
        r.result.createObjectStore('chats')
      }
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    }))
  const pedir = async (almacen, modo, fn) => {
    const base = await abrir()
    return new Promise((resolve, reject) => {
      const tx = base.transaction(almacen, modo)
      const req = fn(tx.objectStore(almacen))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
    })
  }
  // Si el navegador no deja guardar (modo privado, sin espacio), se sigue sin caché.
  return {
    leer: (almacen, clave) => pedir(almacen, 'readonly', (s) => s.get(clave)).catch(() => null),
    guardar: (almacen, clave, valor) => pedir(almacen, 'readwrite', (s) => s.put(valor, clave)).catch(() => {}),
    // Cierra la conexión propia (si no, el navegador no borra) y borra todo lo guardado.
    borrarTodo: async () => {
      try {
        if (db) (await db).close()
      } catch {
        // No se había podido abrir: no hay nada que cerrar.
      }
      db = null
      try {
        indexedDB.deleteDatabase('nf-wa-lectura')
      } catch {
        // Sin IndexedDB no había nada guardado.
      }
    },
  }
})()

// Todo va separado por número de línea: la base puede tener chats de más de una.
const lineaNube = () => String(state.conn.yo?.telefono || leerLocal('nf-wa-lectura-linea', '') || '').replace(/\D/g, '')
const claveNube = (chatId) => `${lineaNube()}|${chatId}`
const unirMensajes = (a, b) => {
  const porId = new Map(a.map((m) => [m.id, m]))
  for (const m of b) porId.set(m.id, m)
  return [...porId.values()].sort((x, y) => x.ts - y.ts || (x.id < y.id ? -1 : 1))
}

const pidiendoNube = new Map() // chatId → promesa: dos pedidos del mismo chat esperan el mismo
function deUnaVez(llave, fn) {
  if (!pidiendoNube.has(llave)) pidiendoNube.set(llave, fn().finally(() => pidiendoNube.delete(llave)))
  return pidiendoNube.get(llave)
}

/**
 * Lo guardado de un chat, al día: si no hay nada, la tanda más nueva; si hay pero el chat
 * tuvo mensajes después, solo lo nuevo. Devuelve { mensajes, completo, vistoTs }.
 */
function alDiaNube(chatId) {
  return deUnaVez(`nuevo|${chatId}`, async () => {
    const clave = claveNube(chatId)
    const chatNube = state.chats.get(chatId)
    const ultimoTs = chatNube ? actividadTs(chatNube) : 0
    let e = await cacheNube.leer('chats', clave)
    if (!e) {
      const r = await api(`/api/chats/${enc(chatId)}/mensajes?limite=${SEGMENTO_NUBE}`)
      e = { mensajes: r.mensajes, completo: !r.hayAnteriores, vistoTs: ultimoTs }
    } else if (ultimoTs > (e.vistoTs || 0)) {
      let desde = e.mensajes.at(-1)?.ts || 0
      try {
        for (;;) {
          const r = await api(`/api/chats/${enc(chatId)}/mensajes?despuesTs=${desde}&limite=${SEGMENTO_NUBE}`)
          e.mensajes = unirMensajes(e.mensajes, r.mensajes)
          if (!r.hayPosteriores || !r.mensajes.length) break
          desde = r.mensajes.at(-1).ts
        }
      } catch {
        // Sin conexión con la base: se muestra lo guardado y lo nuevo se pide la próxima vez.
        return e
      }
      e.vistoTs = ultimoTs
    } else {
      return e
    }
    await cacheNube.guardar('chats', clave, e)
    return e
  })
}

/** Una tanda más vieja de un chat (si quedan), guardada junto con lo demás. */
function anterioresNube(chatId) {
  return deUnaVez(`viejo|${chatId}`, async () => {
    const clave = claveNube(chatId)
    const e = (await cacheNube.leer('chats', clave)) || (await alDiaNube(chatId))
    if (!e || e.completo || !e.mensajes.length) return e
    const r = await api(`/api/chats/${enc(chatId)}/mensajes?antes=${enc(e.mensajes[0].id)}&limite=${SEGMENTO_NUBE}`)
    e.mensajes = unirMensajes(r.mensajes, e.mensajes)
    e.completo = !r.hayAnteriores || !r.mensajes.length
    await cacheNube.guardar('chats', clave, e)
    return e
  })
}

/** Si el chat que se está leyendo recibió mensajes de la precarga, se suman sin mover la vista. */
function sumarAlAbierto(chatId, e) {
  if (!e || state.activo !== chatId) return
  const antes = state.mensajes.size
  for (const m of e.mensajes) state.mensajes.set(m.id, m)
  state.hayAnteriores = !e.completo
  if (state.mensajes.size !== antes) renderMensajes({ mantenerPosicion: true })
}

/** Corre `fn` sobre cada elemento, de a `n` a la vez y en orden. */
async function deANa(items, n, fn) {
  let i = 0
  const trabajador = async () => {
    while (i < items.length) {
      const item = items[i++]
      try {
        await fn(item)
      } catch {
        // Un chat que falla no frena a los demás: se reintenta la próxima vez que se entre.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, trabajador))
}

let precargandoNube = false
async function precargarNube() {
  if (!NUBE || precargandoNube) return
  precargandoNube = true
  try {
    const orden = [...state.chats.values()].sort((a, b) => actividadTs(b) - actividadTs(a)).map((c) => c.id)
    // 1) La tanda más nueva de cada chat (o lo nuevo, si ya estaba guardado).
    await deANa(orden, PARALELO_NUBE, async (id) => sumarAlAbierto(id, await alDiaNube(id)))
    // 2) Las tandas anteriores, de la más nueva a la más vieja, hasta completar cada chat.
    let quedan = orden
    while (quedan.length) {
      const siguen = new Set()
      await deANa(quedan, PARALELO_NUBE, async (id) => {
        const e = await anterioresNube(id)
        sumarAlAbierto(id, e)
        if (e && !e.completo) siguen.add(id)
      })
      quedan = orden.filter((id) => siguen.has(id))
    }
  } finally {
    precargandoNube = false
  }
}

/**
 * Arranque en modo lectura: si ya se había entrado, la lista guardada se muestra al
 * instante; después se trae la lista actual (un solo pedido) y arranca la precarga.
 */
async function arrancarNube() {
  // Con los chats ocultos (el CRM lo avisa al abrir) no se muestra ni un instante lo guardado.
  const ocultos = new URLSearchParams(location.search).has('ocultos')
  const guardada = ocultos ? null : await cacheNube.leer('lista', lineaNube())
  if (guardada?.chats?.length && !state.chats.size) {
    state.chats = new Map(guardada.chats.map((c) => [c.id, c]))
    onEstado(guardada.estado)
    renderList()
    terminarArranque()
  }
  await sincronizar()
  // Chats ocultos: no se muestran ni se precargan (lo guardado queda para cuando vuelvan).
  if (state.conn.chatsOcultos) {
    state.chats = new Map()
    renderList()
    return
  }
  // Nunca se guarda una lista vacía encima de una que tenía chats.
  if (state.chats.size && state.conn.yo?.telefono) {
    guardarLocal('nf-wa-lectura-linea', lineaNube())
    cacheNube.guardar('lista', lineaNube(), { chats: [...state.chats.values()], estado: state.conn, ts: Date.now() })
    precargarNube()
  }
}

let turnoAbrir = 0
// Entrar y salir de un chat se anima solo con CSS (transiciones en .inbox.open). Esto dice si
// hay animación (no en la PC ni si el sistema pide menos movimiento), para esperar a que
// termine antes de vaciar el chat que sale.
// Mientras el chat entra o sale, la lista larga no se repinta: repintar cientos de filas en
// medio de la animación la traba (desde el buscador, con pocas filas, no se notaba).
let quietoHasta = 0
let listaLuego = 0
function transicion() {
  if (!conMovimiento()) return false
  quietoHasta = performance.now() + 400
  return true
}
async function abrirChat(id) {
  const chat = state.chats.get(id)
  // El "atrás" se anota ya, dentro del toque: si se anota después de esperar al servidor, el
  // iPhone y Chrome lo saltean al volver (entrada sin gesto del usuario) y se salía al CRM.
  marcarEnHistorial({ nfChat: true })
  const turno = ++turnoAbrir
  // Como WhatsApp, el chat entra enseguida: el permiso y los mensajes se piden a la vez.
  // Si otra persona lo está atendiendo (ver entrarAlChat), se cierra y se avisa. Sin
  // servidor no se puede preguntar: se entra a leer, y escribir queda bloqueado igual.
  let negado = false
  const permiso = state.activo !== id && !sinServidor() ? entrarAlChat(id) : Promise.resolve(true)
  permiso.then((ok) => {
    if (ok || turno !== turnoAbrir) return
    negado = true
    if (state.activo === id) cerrarChat()
    if (history.state?.nfChat && !state.activo) history.back()
  })
  if (state.activo && state.activo !== id) guardarLeido(state.activo)
  let llego = false
  const pedido = pedirPagina(id).then((r) => ((llego = true), r))
  // Si ya se abrió en esta sesión, entra con eso. Si no, se espera un instante a los
  // mensajes para que no entre el fondo vacío y después los mensajes.
  const previo = leidosEnSesion.get(id) || precargados.get(id)
  if (!previo) await Promise.race([pedido, new Promise((r) => setTimeout(r, 300))])
  if (turno !== turnoAbrir || negado) return // mientras esperaba se tocó otro chat
  state.activo = id
  state.mensajes = new Map()
  state.citados = new Map()
  state.hayAnteriores = false
  state.recorte = 0
  state.revelados.clear()
  cerrarInfo()
  if (seleccion.activa) salirSeleccion()
  state.visibles = PAGINA
  state.pegadoAbajo = true
  state.nuevosAbajo = 0
  state.respondiendo = null
  state.sinLeerCantidad = chat?.noLeidos || 0
  state.sinLeerDesde = null
  cerrarMenu()
  detenerAudios()
  $('#viewInbox').classList.add('open')
  const anima = transicion()
  $('#convEmpty').hidden = true
  for (const s of ['#convHead', '#messages', '#composer']) $(s).hidden = false
  actualizarBajar()
  renderRespuesta()
  // La lista (solo cambia qué fila está marcada) se repinta cuando el chat ya entró.
  renderList() // se hace cuando el chat ya entró (ver transicion)
  renderHead()
  renderComposer()
  // En un grupo, debajo del nombre van los integrantes (como en WhatsApp).
  // Sin servidor no hay integrantes ni "en línea" para pedir: solo se leen los mensajes.
  if (chat?.esGrupo && !sinServidor()) cargarIntegrantes(id).then(() => state.activo === id && renderHead())
  // Si los mensajes ya llegaron, no se muestra "Cargando…" ni un instante.
  $('#msgList').dataset.chat = '' // lo primero que se dibuja entra sin animar
  const conPrevio = !llego && !!previo
  if (conPrevio) {
    for (const m of previo.mensajes) state.mensajes.set(m.id, m)
    state.hayAnteriores = previo.hayAnteriores
    prepararSinLeer()
    renderMensajes()
  } else if (!llego) {
    // "Cargando…" solo si tarda: si llega enseguida no aparece ni un instante.
    $('#msgList').innerHTML = ''
    setTimeout(() => !llego && state.activo === id && turno === turnoAbrir && ($('#msgList').innerHTML = '<div class="sys">Cargando mensajes…</div>'), 500)
  }
  if (!sinServidor()) {
    api(`/api/chats/${enc(id)}/presencia`, { method: 'POST' })
      .then((p) => p && state.activo === id && onPresencia({ chatId: id, ...p }))
      .catch(() => {})
  }
  let { pagina, guardado = false, err } = await pedido
  if (err) {
    // El servidor no contesta: si el chat ya se había abierto en esta sesión, se lee eso.
    pagina = leidosEnSesion.get(id)
    guardado = true
    if (!pagina) {
      if (state.activo === id) {
        // En modo lectura (nube) los mensajes vienen de la base: si fallan, se dice por qué.
        $('#msgList').innerHTML = sinServidor() && !NUBE
          ? '<div class="sys">El servidor no responde y este chat no se abrió antes en esta sesión: sus mensajes se ven cuando vuelva.</div>'
          : `<div class="sys">No se pudieron cargar los mensajes: ${esc(err.message)}</div>`
      }
      return
    }
  }
  if (state.activo !== id) return
  // Lo que llegó del servidor se dibuja cuando el chat terminó de entrar, no a mitad de camino.
  const falta = anima && conPrevio ? quietoHasta - performance.now() : 0
  if (falta > 0) {
    await new Promise((r) => setTimeout(r, falta))
    if (state.activo !== id || turno !== turnoAbrir) return
  }
  if (conPrevio) state.mensajes = new Map()
  for (const m of pagina.mensajes) state.mensajes.set(m.id, m)
  state.hayAnteriores = guardado ? false : pagina.hayAnteriores
  prepararSinLeer()
  renderMensajes()
  if (guardado) $('#msgList').insertAdjacentHTML('afterbegin', '<div class="aviso-lectura">Solo lectura: son los mensajes que ya estaban cargados. Lo nuevo aparece cuando vuelva el servidor.</div>')
  else if (!sinServidor() && (await permiso) && state.activo === id) marcarLeido(id)
}

/*
 * Como la app, que ya tiene los chats en el teléfono: la última página de los primeros chats
 * de la lista se pide de a una en segundo plano. Al tocar uno entra ya dibujado y después se
 * pone al día con lo que haya llegado. Solo en el celular, con servidor y sin pisar nada.
 */
const precargados = new Map() // chatId → { mensajes, hayAnteriores }
let precargaLanzada = false
async function precargarChats() {
  if (sinServidor() || NUBE || !esPantallaCelular()) return
  const ids = [...$('#chatList').querySelectorAll('[data-chat]')].slice(0, 15).map((el) => el.dataset.chat)
  for (const id of ids) {
    if (leidosEnSesion.has(id) || precargados.has(id) || id === state.activo) continue
    const { pagina } = await pedirPagina(id)
    if (pagina) precargados.set(id, pagina)
    await new Promise((r) => setTimeout(r, 150)) // sin apurar al servidor
  }
}

/** Última página de mensajes de un chat. Nunca falla: el error vuelve en { err }. */
async function pedirPagina(id) {
  try {
    // Solo la última página: lo anterior se pide al subir (cargarAnteriores). En modo
    // lectura, de lo guardado en el navegador (y de la base solo lo que falte).
    if (NUBE) {
      const e = await alDiaNube(id)
      return { pagina: { mensajes: e.mensajes, hayAnteriores: !e.completo } }
    }
    return { pagina: await api(`/api/chats/${enc(id)}/mensajes?limite=${PAGINA_SERVIDOR}`) }
  } catch (err) {
    return { err }
  }
}

/** Ubica el primer mensaje no leído y agranda la tanda dibujada para que entre. */
function prepararSinLeer() {
  if (!state.sinLeerCantidad) return
  const todos = ordenados()
  const recibidos = todos.filter((m) => !m.deMi && !m.sofia)
  const primero = recibidos[Math.max(0, recibidos.length - state.sinLeerCantidad)]
  if (!primero) return
  state.sinLeerDesde = primero.id
  const indice = todos.indexOf(primero)
  state.visibles = Math.min(MAX_DIBUJADOS, Math.max(PAGINA, todos.length - indice + 10))
}

function marcarLeido(id) {
  const c = state.chats.get(id)
  if (!c?.noLeidos && !c?.sofiaNoVistos && !state.config.confirmarLectura) return
  if (c?.sofiaNoVistos) {
    c.sofiaNoVistos = 0
    pedirLista()
  }
  api(`/api/chats/${enc(id)}/leido`, { method: 'POST' }).catch(() => {})
}
let leidoTimer
function marcarLeidoDiferido(id) {
  clearTimeout(leidoTimer)
  leidoTimer = setTimeout(() => marcarLeido(id), 800)
}

function tituloChat(c) {
  return rotuloChat(c).titulo
}

// Características de 2 y 3 cifras de Argentina; el resto son de 4 (como 3564).
const CARACTERISTICAS_AR = new Set(['11', '220', '221', '223', '230', '236', '237', '249', '260', '261', '263', '264', '266', '280', '291', '294', '297', '298', '299', '336', '341', '342', '343', '345', '348', '351', '353', '358', '362', '364', '370', '376', '379', '380', '381', '383', '385', '387', '388'])

/** "+5493564361422" → "+54 9 3564 36-1422", como lo muestra WhatsApp. Otros países, tal cual. */
function telefonoLegible(tel) {
  const m = /^\+?549(\d{10})$/.exec(String(tel || '').replace(/\s/g, ''))
  if (!m) return tel || ''
  const n = m[1]
  const largo = CARACTERISTICAS_AR.has(n.slice(0, 2)) ? 2 : CARACTERISTICAS_AR.has(n.slice(0, 3)) ? 3 : 4
  const area = n.slice(0, largo)
  const resto = n.slice(largo)
  return `+54 9 ${area} ${resto.slice(0, -4)}-${resto.slice(-4)}`
}

/**
 * "Alejo, Nico, Vale, +54 9 3564 36-1422, Tú": primero los que tienen nombre (por orden
 * alfabético), después los números y al final la línea.
 */
function nombresIntegrantes(lista) {
  if (!lista?.length) return ''
  const conNombre = []
  const numeros = []
  for (const p of lista) {
    const sinNombre = !p.nombre || p.nombre === p.telefono || /^\+?\d[\d\s-]*$/.test(p.nombre)
    if (sinNombre) numeros.push(telefonoLegible(p.telefono || p.nombre || p.jid.split('@')[0]))
    else conNombre.push(p.nombre)
  }
  conNombre.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
  return [...conNombre, ...numeros, 'Tú'].join(', ')
}

function subtituloChat(c) {
  const actividad = actividadDe(c.id)
  if (actividad) return `<span class="estado-escribiendo">${actividad}</span>`
  // Celular: quién más tiene abierto el chat va debajo del nombre (arriba no hay lugar).
  const otros = matchMedia('(max-width: 720px)').matches && !sesion.login && !sinServidor() ? otrosEnChat(c.id) : []
  if (otros.length) return `<span class="estado-equipo">${esc(nombresLista(otros))} ${otros.length === 1 ? 'también está en este chat' : 'también están en este chat'}</span>`
  const p = state.presencias.get(c.id)
  if (p && ['available', 'composing', 'recording', 'paused'].includes(p.estado)) return '<span class="estado-en-linea">en línea</span>'
  if (p?.visto) return `<span class="tnum">últ. vez ${diaDe(p.visto).toLowerCase()} a las ${hora(p.visto)}</span>`
  if (c.esGrupo) {
    const nombres = integrantesChat.chat === c.id ? nombresIntegrantes(integrantesChat.lista) : ''
    if (nombres) return `<span class="integrantes" title="${esc(nombres)}">${esc(nombres)}</span>`
    return `<span class="tnum">${esc(c.grupoNombre ? 'Grupo' : 'Grupo · WhatsApp todavía no mandó el nombre')}</span>`
  }
  const r = rotuloChat(c)
  const partes = []
  if (r.sub) partes.push(r.sub)
  if (c.id.endsWith('@lid')) partes.push('WhatsApp no compartió el número')
  return `<span class="${r.subEsNombre ? '' : 'tnum'}">${esc(partes.join(' · ') || 'toca para ver la información')}</span>`
}

function renderHead() {
  const c = state.chats.get(state.activo) || { id: state.activo, nombre: state.activo }
  $('#convHead').innerHTML = `
    <button class="icon-btn back-btn" data-act="volver" aria-label="Volver a la lista">${ic('back')}</button>
    <button class="who-btn" data-act="info-chat" aria-label="Ver información del chat">
      ${avatarHtml(c)}
      <div class="who"><b>${esc(tituloChat(c))}</b>${subtituloChat(c)}</div>
    </button>
    <button class="icon-btn" data-act="buscar-chat" aria-label="Buscar en este chat" title="Buscar en este chat">${ic('search')}</button>
    ${sinServidor() ? `<span class="tag solo-lectura-tag" title="El servidor no responde: se puede leer, pero no escribir ni cambiar nada">${ic('clock')} Solo lectura</span>` : ''}
    ${sinServidor() ? '' : sesion.login
      ? `<span class="tag atendiendo" title="Mientras lo tengas abierto, nadie más puede entrar a este chat">${ic('lock')} Lo atendés vos</span>`
      : otrosEnChat(c.id).length ? `<span class="tag equipo" title="Tiene este chat abierto ahora">${ic('user')} ${esc(nombresLista(otrosEnChat(c.id)))} ${otrosEnChat(c.id).length === 1 ? 'está' : 'están'} acá</span>` : ''}
    ${c.silenciado ? `<span class="tag">${ic('mute')} Silenciado</span>` : ''}
    ${c.archivado ? `<span class="tag">${ic('archive')} Archivado</span>` : ''}`
}

const ordenados = () => [...state.mensajes.values()].sort((a, b) => a.ts - b.ts)
const esAudio = (m) => m.tipo === 'nota_voz' || m.tipo === 'audio'
const urlMedia = (m) => rutaApi(`/api/chats/${enc(state.activo)}/media/${enc(m.id)}?e=${m.media?.estado || ''}`)
const diaHtml = (d) => `<div class="day" data-dia="${esc(d)}">${esc(d)}</div>`
const sinLeerHtml = (n) => `<div class="sin-leer">${n === 1 ? '1 mensaje no leído' : `${n} mensajes no leídos`}</div>`

/** Dibuja los últimos `state.visibles` mensajes. Con mantenerPosicion no mueve lo que se está leyendo. */
/**
 * Un grupo recién traído no tiene mensajes viejos: WhatsApp solo manda el historial al
 * vincular y no lo reenvía después. Conviene decirlo en vez de dejar el chat en blanco.
 */
function vacioHtml() {
  if (esGrupoActivo()) {
    return 'Todavía no hay mensajes guardados de este grupo. WhatsApp manda el historial solo al vincular la línea, así que los anteriores no están: los nuevos van a ir apareciendo acá.'
  }
  return 'Todavía no hay mensajes en este chat. Escribí el primero.'
}

/**
 * Mensajes dibujados: una ventana de como mucho MAX_DIBUJADOS. `state.visibles` es su
 * tamaño y `state.recorte` cuántos de los más nuevos quedan afuera por abajo (al subir
 * mucho). Así la pantalla nunca tiene miles de burbujas, aunque el chat sí.
 */
function ventanaDibujada() {
  const todos = ordenados()
  const hasta = Math.max(0, todos.length - (state.recorte || 0))
  const desde = Math.max(0, hasta - state.visibles)
  return { todos, desde, hasta }
}

/** El primer mensaje que se ve y a qué altura: para no mover la vista al redibujar. */
function anclaDeVista() {
  const box = $('#messages')
  for (const el of $('#msgList').querySelectorAll('.msg[data-id], .aviso-grupo[data-id]')) {
    if (el.offsetTop + el.offsetHeight > box.scrollTop) return { id: el.dataset.id, delta: el.offsetTop - box.scrollTop }
  }
  return null
}

function renderMensajes({ mantenerPosicion = false } = {}) {
  const box = $('#messages')
  const lista = $('#msgList')
  const { todos, desde, hasta } = ventanaDibujada()
  const visibles = todos.slice(desde, hasta)
  const ancla = mantenerPosicion ? anclaDeVista() : null
  const distanciaAlFinal = box.scrollHeight - box.scrollTop

  const partes = []
  if (desde > 0 || state.hayAnteriores) partes.push('<div class="mas-antiguos">Subí para ver mensajes anteriores</div>')
  let dia = null
  let lado = null
  for (const it of bloquesSofia(visibles, (x) => diaDe(x.ts))) {
    const m = Array.isArray(it) ? it[0] : it
    const d = diaDe(m.ts)
    if (d !== dia) {
      partes.push(diaHtml(d))
      dia = d
      lado = null
    }
    if (m.id === state.sinLeerDesde) {
      partes.push(sinLeerHtml(state.sinLeerCantidad))
      lado = null
    }
    if (Array.isArray(it)) {
      // Lo de Sofía va en un recuadro propio, aparte de la línea de Neifert.
      partes.push(bloqueSofiaHtml(it, it.at(-1) === todos.at(-1)))
      lado = null
      continue
    }
    const ladoActual = `${m.deMi ? 'out' : 'in'}:${firmanteDe(m)}`
    partes.push(msgHtml(m, ladoActual !== lado))
    lado = ladoActual
  }
  if (hasta < todos.length) {
    partes.push(`<button class="mas-recientes" data-act="bajar">${ic('down')}Ver los mensajes más recientes</button>`)
  }
  const primeraVez = lista.dataset.chat !== state.activo
  lista.dataset.chat = state.activo || ''
  const nuevos = pintar(lista, partes.length ? partes.join('') : `<div class="sys" data-vacio>${vacioHtml()}</div>`)
  // Los mensajes que llegan mientras se mira el chat suben suaves, como en la app.
  if (!primeraVez && conMovimiento()) {
    for (const el of nuevos.filter((n) => n.dataset.id).slice(-3)) {
      el.animate([{ opacity: 0, transform: 'translateY(14px) scale(0.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: CURVA_IOS })
    }
  }
  visibles.filter(esAudio).forEach((m) => actualizarVoz(m.id))
  cargarCitadosFaltantes(visibles)

  const separador = lista.querySelector('.sin-leer')
  if (mantenerPosicion) {
    // Se deja quieto el mensaje que se estaba mirando (sirve tanto si se agregaron
    // mensajes arriba como si se sacaron de abajo por el techo de la pantalla).
    const el = ancla && document.getElementById(domId(ancla.id))
    box.scrollTop = el ? el.offsetTop - ancla.delta : box.scrollHeight - distanciaAlFinal
  } else if (separador && box.scrollHeight > box.clientHeight) {
    // Como WhatsApp: abre mostrando desde el primer mensaje no leído.
    box.scrollTop += separador.getBoundingClientRect().top - box.getBoundingClientRect().top - 40
    state.pegadoAbajo = box.scrollHeight - box.scrollTop - box.clientHeight < 80
    actualizarBajar()
  } else {
    irAbajo()
  }
}

function irAbajo() {
  const box = $('#messages')
  box.scrollTop = box.scrollHeight
  state.pegadoAbajo = true
  state.nuevosAbajo = 0
  actualizarBajar()
}

addEventListener('resize', () => actualizarBajar()) // teclado que abre o cierra
function actualizarBajar() {
  const btn = $('#bajar')
  btn.hidden = !state.activo || state.pegadoAbajo
  // Siempre arriba de lo que haya debajo de los mensajes (respuesta y barra de escribir):
  // con una medida fija tapaba la ✕ de la respuesta en el celular.
  const mensajes = $('#messages')
  if (!btn.hidden && mensajes) {
    const panel = $('#convPane').getBoundingClientRect()
    btn.style.bottom = `${Math.round(panel.bottom - mensajes.getBoundingClientRect().bottom + 14)}px`
  }
  const cnt = btn.querySelector('.cnt')
  cnt.hidden = !state.nuevosAbajo
  cnt.textContent = state.nuevosAbajo
}

/**
 * Trae del servidor la página de mensajes anterior a la más vieja que hay cargada.
 * Devuelve true si llegó algo.
 */
async function cargarAnteriores() {
  const chat = state.activo
  const masViejo = ordenados()[0]
  if (!chat || !state.hayAnteriores || !masViejo) return false
  if (NUBE) {
    // Modo lectura: una tanda más vieja, que queda guardada en el navegador.
    const e = await anterioresNube(chat).catch(() => null)
    if (!e || state.activo !== chat) return false
    const antes = state.mensajes.size
    for (const m of e.mensajes) state.mensajes.set(m.id, m)
    state.hayAnteriores = !e.completo
    return state.mensajes.size > antes
  }
  const r = await api(`/api/chats/${enc(chat)}/mensajes?antes=${enc(masViejo.id)}&limite=${PAGINA_SERVIDOR}`).catch(() => null)
  if (!r || state.activo !== chat) return false
  for (const m of r.mensajes) state.mensajes.set(m.id, m)
  state.hayAnteriores = r.hayAnteriores
  return r.mensajes.length > 0
}

/** Vuelve a los mensajes más nuevos (con techo: se dibuja la última tanda, no todo). */
function irAlFinal() {
  if (state.recorte) {
    state.recorte = 0
    state.visibles = PAGINA
    renderMensajes()
  }
  irAbajo()
}

let cargandoAnteriores = false
$('#messages').addEventListener('scroll', () => {
  const box = $('#messages')
  // El menú de la pulsación larga (celular) queda: tapa la lista, y si entra un mensaje no se cierra solo.
  if (!$('#menuMsg').classList.contains('foco')) cerrarMenu()
  state.pegadoAbajo = !state.recorte && box.scrollHeight - box.scrollTop - box.clientHeight < 80
  if (state.pegadoAbajo) state.nuevosAbajo = 0
  actualizarBajar()
  if (cargandoAnteriores) return
  const { desde } = ventanaDibujada()
  if (box.scrollTop < 200 && (desde > 0 || state.hayAnteriores)) {
    // Arriba: se agregan mensajes anteriores. Si ya hay MAX_DIBUJADOS en pantalla, se
    // sacan los más nuevos de abajo (la ventana se corre). Si no quedan más cargados,
    // se pide la página anterior al servidor.
    cargandoAnteriores = true
    ;(async () => {
      if (desde === 0) await cargarAnteriores()
      if (state.visibles + PAGINA > MAX_DIBUJADOS) state.recorte = (state.recorte || 0) + PAGINA
      else state.visibles += PAGINA
      renderMensajes({ mantenerPosicion: true })
      cargandoAnteriores = false
    })()
  } else if (state.recorte && box.scrollHeight - box.scrollTop - box.clientHeight < 200) {
    // Abajo, con mensajes nuevos fuera de la pantalla: la ventana se corre hacia abajo.
    cargandoAnteriores = true
    requestAnimationFrame(() => {
      state.recorte = Math.max(0, state.recorte - PAGINA)
      renderMensajes({ mantenerPosicion: true })
      cargandoAnteriores = false
    })
  }
}, { passive: true })

/** Respuestas a mensajes que no están en la página cargada: se traen sueltos. */
const citadosPedidos = new Set()
function cargarCitadosFaltantes(visibles) {
  const chat = state.activo
  for (const m of visibles) {
    if (!m.citado || state.mensajes.has(m.citado) || state.citados.has(m.citado) || citadosPedidos.has(`${chat}|${m.citado}`)) continue
    citadosPedidos.add(`${chat}|${m.citado}`)
    api(`/api/chats/${enc(chat)}/mensajes/${enc(m.citado)}`)
      .then((q) => {
        state.citados.set(q.id, q)
        if (state.activo !== chat) return
        // Se redibujan las burbujas que lo citan, ahora con el original.
        for (const v of state.mensajes.values()) {
          if (v.citado !== q.id) continue
          const el = document.getElementById(domId(v.id))
          if (el) el.outerHTML = msgHtml(v, el.classList.contains('cola'))
        }
      })
      .catch(() => {})
  }
}

// Si la conversación está pegada abajo, sigue abajo aunque cambie de alto (fotos que terminan de cargar, ventana más chica).
const seguirAbajo = new ResizeObserver(() => {
  if (state.activo && state.pegadoAbajo) $('#messages').scrollTop = $('#messages').scrollHeight
})
seguirAbajo.observe($('#msgList'))
seguirAbajo.observe($('#messages'))

function onMensaje({ chatId, mensaje }) {
  if (chatId !== state.activo) return
  const existia = state.mensajes.has(mensaje.id)
  // Lo que dice Sofía no es "mío": no baja la vista ni cuenta como enviado desde acá.
  const propio = mensaje.deMi && !mensaje.sofia
  state.mensajes.set(mensaje.id, mensaje)

  if (existia) {
    const el = document.getElementById(domId(mensaje.id))
    if (!el) return // está fuera de la tanda dibujada
    const video = el.querySelector('video')
    if (video && !video.paused) return // no cortar un video que se está mirando
    el.outerHTML = msgHtml(mensaje, el.classList.contains('cola'))
    if (esAudio(mensaje)) actualizarVoz(mensaje.id)
    if (state.respondiendo === mensaje.id) renderRespuesta()
    return
  }

  if (ordenados().at(-1)?.id !== mensaje.id) {
    // Llegó un mensaje más viejo (historial): se redibuja en orden sin mover la vista.
    state.visibles = Math.min(MAX_DIBUJADOS, state.visibles + 1)
    renderMensajes({ mantenerPosicion: !state.pegadoAbajo })
    return
  }

  if (state.recorte) {
    // Se está leyendo más arriba (los más nuevos están fuera de la pantalla): no se dibuja,
    // se cuenta en el botón de bajar.
    state.recorte++
    if (propio) irAlFinal()
    else {
      state.nuevosAbajo++
      actualizarBajar()
    }
    return
  }

  state.visibles++
  if (state.visibles > MAX_DIBUJADOS) {
    // Techo de la pantalla: sale el más viejo dibujado.
    state.visibles = MAX_DIBUJADOS
    const primero = $('#msgList').querySelector('.msg, .sys.aviso-grupo')
    primero?.remove()
  }
  const lista = $('#msgList')
  if (mensaje.sofia || lista.lastElementChild?.classList.contains('sofia-bloque')) {
    // Sofía va en un recuadro con pie que cambia: se redibuja en vez de insertar suelto.
    renderMensajes({ mantenerPosicion: !state.pegadoAbajo })
  } else {
    lista.querySelector('[data-vacio]')?.remove()
    const d = diaDe(mensaje.ts)
    const dias = lista.querySelectorAll('.day')
    if (dias[dias.length - 1]?.dataset.dia !== d) lista.insertAdjacentHTML('beforeend', diaHtml(d))
    const ultimo = lista.lastElementChild
    const mismoLado = ultimo?.classList.contains('msg') && ultimo.classList.contains(mensaje.deMi ? 'out' : 'in')
    const mismoAutor = (ultimo?.dataset.autor || '') === firmanteDe(mensaje)
    const cola = !(mismoLado && mismoAutor)
    lista.insertAdjacentHTML('beforeend', msgHtml(mensaje, cola))
  }
  if (esAudio(mensaje)) actualizarVoz(mensaje.id)

  if (propio) irAbajo()
  else if (!state.pegadoAbajo) {
    state.nuevosAbajo++
    actualizarBajar()
  }
  if ((!mensaje.deMi || mensaje.sofia) && document.visibilityState === 'visible') marcarLeidoDiferido(chatId)
}

function iconoEstado(e) {
  switch (e) {
    case 'pendiente': return `<span title="Enviando">${ic('clock')}</span>`
    case 'en_cola': return `<span title="En la bandeja de salida: se manda cuando vuelva la conexión">${ic('clock')}</span>`
    case 'enviando': return `<span title="Enviando">${ic('clock')}</span>`
    case 'enviado': return `<span title="Enviado">${ic('check')}</span>`
    case 'entregado': return `<span title="Entregado">${ic('checks')}</span>`
    case 'leido': return `<span class="read" title="Leído">${ic('checks')}</span>`
    case 'reproducido': return `<span class="read" title="Reproducido">${ic('checks')}</span>`
    case 'error': return `<span class="err" title="No se pudo enviar">${ic('alert')}</span>`
    default: return ''
  }
}

const NOMBRE_MEDIA = { imagen: 'Foto', sticker: 'Sticker', video: 'Video', gif: 'GIF', nota_voz: 'Nota de voz', audio: 'Audio', documento: 'Documento' }
const ICONO_MEDIA = { imagen: 'image', sticker: 'image', video: 'video', gif: 'video', nota_voz: 'mic', audio: 'mic', documento: 'file' }

/** Archivo que todavía no está en disco: se descarga solo cuando el usuario lo pide (nunca automáticamente). */
function mediaPendienteHtml(m) {
  const md = m.media
  const nombre = md.nombre || NOMBRE_MEDIA[m.tipo] || 'Archivo'
  // Los que quedaron "grandes" con un límite anterior (64 MB) ahora se pueden bajar a mano.
  if (md.estado === 'grande' && (md.tamano || 0) > limiteMb() * 1024 * 1024) {
    return `<div class="media-missing">${ic('alert')}<span class="mm-txt"><b>${esc(nombre)}</b><small>${fmtBytes(md.tamano)}: supera el límite de descarga (${textoMb(limiteMb())}).</small></span></div>`
  }
  if (md.estado === 'descargando') {
    return `<div class="media-missing"><span class="spinner" aria-hidden="true"></span><span class="mm-txt"><b>${esc(nombre)}</b><small>Descargando…</small></span></div>`
  }
  if (md.estado === 'liberado') {
    // Se borró para no pasar el tope de espacio de R2 (el plan gratuito). Se puede pedir de nuevo.
    return `<div class="media-missing">${ic('archive')}<span class="mm-txt"><b>${esc(nombre)}</b><small>Archivo borrado para liberar espacio.</small></span><button class="btn ghost mm-btn" data-descargar="${esc(m.id)}">Bajar de nuevo</button></div>`
  }
  const error = md.estado === 'error'
  const detalle = [esAudio(m) && md.segundos ? fmtDur(md.segundos) : null, md.tamano ? fmtBytes(md.tamano) : null].filter(Boolean).join(' · ')
  return `<div class="media-missing ${error ? 'is-error' : ''}">
    ${ic(error ? 'alert' : ICONO_MEDIA[m.tipo] || 'file')}
    <span class="mm-txt"><b>${esc(nombre)}</b>${detalle ? `<small class="tnum">${detalle}</small>` : ''}${error ? `<small class="mm-err">${esc(md.error || 'No se pudo descargar.')}</small>` : md.vencido ? '<small>Se le pide al celular de la línea.</small>' : ''}</span>
    <button class="btn ghost mm-btn" data-descargar="${esc(m.id)}">${error ? 'Reintentar' : 'Descargar'}</button>
  </div>`
}

function mediaHtml(m) {
  const md = m.media
  if (!md) return ''
  if (md.estado !== 'ok') return mediaPendienteHtml(m)
  const url = urlMedia(m)
  // Con miniatura (480 px), la lista muestra esa y el archivo completo baja solo al abrirlo.
  const mini = md.miniatura ? rutaApi(`/api/chats/${enc(state.activo)}/media/${enc(m.id)}/miniatura`) : null
  switch (m.tipo) {
    case 'imagen': return `<button class="media-img" data-ver="${url}" aria-label="Ampliar foto"><img src="${mini || url}" alt="Foto" loading="lazy"></button>`
    case 'sticker': return `<img class="sticker" src="${url}" alt="Sticker" loading="lazy">`
    case 'video': return `<video class="media-video" src="${url}" controls preload="${mini ? 'none' : 'metadata'}"${mini ? ` poster="${mini}"` : ''}></video>`
    case 'gif': return `<video class="media-video" src="${url}" autoplay loop muted playsinline></video>`
    case 'nota_voz':
    case 'audio': return vozHtml(m)
    case 'documento': {
      const ext = (md.nombre?.includes('.') ? md.nombre.split('.').pop() : md.mime.split('/')[1] || 'doc').slice(0, 4).toUpperCase()
      return `<a class="doc" href="${url}&descargar=1" target="_blank" rel="noopener"><span class="ext">${esc(ext)}</span><div><b>${esc(md.nombre || 'Documento')}</b><span>${md.tamano ? fmtBytes(md.tamano) : ''}</span></div></a>`
    }
    default: return ''
  }
}

const esGrupoActivo = () => !!state.chats.get(state.activo)?.esGrupo

function autorDe(m) {
  if (m.deMi) return 'Vos'
  return m.autorNombre || state.chats.get(state.activo)?.nombre || 'Contacto'
}

/** Color estable por autor, como WhatsApp: el mismo nombre siempre del mismo color. */
function colorAutor(nombre) {
  let h = 0
  for (let i = 0; i < nombre.length; i++) h = (h * 31 + nombre.charCodeAt(i)) % 360
  return h
}

/** Bloque de mensaje citado. En la burbuja es un botón que lleva al original. */
function citaHtml(q, { boton = true } = {}) {
  const p = PREVIA[q.tipo]
  const texto = q.eliminado ? 'Mensaje eliminado' : q.texto ? esc(sinFormato(q.texto)) : `${p ? ic(p[0]) : ''} ${p ? p[1] : 'Mensaje'}`
  if (String(q.id).startsWith('sofia:')) boton = false
  const etiqueta = boton ? 'button' : 'div'
  return `<${etiqueta} class="cita ${q.deMi ? '' : 'de-contacto'}" ${boton ? `data-cita="${esc(q.id)}" aria-label="Ir al mensaje citado"` : ''}><b>${esc(autorDe(q))}</b><span class="cita-txt">${texto}</span></${etiqueta}>`
}

function msgHtml(m, cola) {
  // Aviso de grupo ("Seba agregó a Juli"): una línea centrada, como en WhatsApp.
  if (m.tipo === 'sistema') return `<div class="sys aviso-grupo" id="${domId(m.id)}" data-id="${esc(m.id)}">${esc(m.texto)}</div>`
  const md = m.media
  // Un mensaje eliminado arranca tapado: ni el texto ni el archivo se dibujan, igual que
  // en WhatsApp. El original sigue guardado y se destapa con un clic en el aviso.
  const revelado = !!m.eliminado && state.revelados.has(m.id)
  const tapado = !!m.eliminado && !revelado
  const visual = !tapado && md?.estado === 'ok' && ['imagen', 'video', 'gif'].includes(m.tipo)
  const sticker = !tapado && md?.estado === 'ok' && m.tipo === 'sticker'
  let texto = ''
  let cuerpo = ''

  if (m.citado) {
    const q = state.mensajes.get(m.citado) || state.citados.get(m.citado)
    cuerpo += q ? citaHtml(q) : '<div class="cita de-contacto"><b>Mensaje citado</b><span class="cita-txt">No está guardado en el respaldo.</span></div>'
  }
  if (m.tipo === 'desconocido') {
    texto = '<div class="txt">Este mensaje llegó antes de conectar el sistema, así que no hay copia del contenido.</div>'
  } else {
    cuerpo += mediaHtml(m)
    if (m.tipo === 'ubicacion' && m.ubicacion) {
      cuerpo += `<a class="map-link" href="https://www.google.com/maps?q=${m.ubicacion.lat},${m.ubicacion.lng}" target="_blank" rel="noopener">${ic('pin')}Ver ubicación en el mapa</a>`
    }
    if (m.tipo === 'contacto') texto = contactosHtml(m)
    else if (m.tipo === 'producto') texto = productoHtml(m)
    // Foto, video o audio "para ver una vez": no se guarda, queda solo el aviso.
    else if (m.tipo === 'una_vez') texto = `<div class="txt">${ic('clock')} <i>${esc(m.texto || 'Para ver una vez')}</i></div>`
    else if (m.texto) {
      const grande = !md && m.tipo === 'texto' && soloEmojis(m.texto)
      texto = `<div class="txt ${grande ? 'emoji-grande' : ''}">${['otro', 'sistema'].includes(m.tipo) ? `<i>${esc(m.texto)}</i>` : formatear(m.texto, m.menciones)}</div>`
    }
  }

  // Un mensaje eliminado se muestra como en WhatsApp. El contenido sigue guardado, así
  // que se puede destapar con un clic para saber qué decía y quién lo borró.
  const eliminado = m.eliminado
    ? `<button class="del-note" data-revelar="${esc(m.id)}" aria-expanded="${!!revelado}">${ic('history')}<span class="del-txt">${
        m.eliminado.por === 'yo' ? 'Eliminaste este mensaje' : 'Se eliminó este mensaje'
      }</span><span class="del-cta">${revelado ? 'Ocultar' : 'Ver qué decía'}</span></button>`
    : ''
  if (tapado) {
    cuerpo = ''
    texto = ''
  }
  const ediciones = m.ediciones?.length
    ? `<details class="ediciones"><summary>${m.ediciones.length === 1 ? 'Ver versión anterior' : `Ver ${m.ediciones.length} versiones anteriores`}</summary><ul>${m.ediciones
        .map((e) => `<li>${esc(e.texto) || '<i>(vacío)</i>'} <span class="tnum">· cambiado a las ${hora(e.ts)}</span></li>`)
        .join('')}</ul></details>`
    : ''
  // Reacciones por persona (en un grupo pueden reaccionar varios): cada emoji una vez,
  // con cuántos y quiénes al pasar el mouse.
  const reacciones = m.reacciones ? Object.entries(m.reacciones).filter(([, e]) => e) : []
  const porEmoji = new Map()
  for (const [quien, emoji] of reacciones) porEmoji.set(emoji, [...(porEmoji.get(emoji) || []), nombreQuienReacciono(quien, m)])
  const reacts = porEmoji.size
    ? `<div class="reacts" aria-label="Reacciones">${[...porEmoji].map(([emoji, quienes]) => `<span title="${esc(quienes.join(', '))}">${esc(emoji)}${quienes.length > 1 ? `<small class="tnum">${quienes.length}</small>` : ''}</span>`).join('')}</div>`
    : ''
  // Bandeja de salida: el mensaje todavía no salió.
  const salida = m.salida && ['en_cola', 'enviando', 'error'].includes(m.estado)
    ? `<div class="salida-nota ${m.estado === 'error' ? 'is-error' : ''}">${ic(m.estado === 'error' ? 'alert' : 'clock')}<span>${
        m.estado === 'enviando' ? 'Enviando…' : m.estado === 'error' ? `No se pudo mandar: ${esc(m.salida.error || 'error')}` : 'En cola: se manda solo cuando vuelva la conexión'
      }</span>${m.estado !== 'enviando' && puede.escribir()
        ? `${m.estado === 'error' ? `<button class="link-btn" data-salida-act="reintentar" data-id="${esc(m.id)}">Reintentar</button>` : ''}<button class="link-btn" data-salida-act="descartar" data-id="${esc(m.id)}">Descartar</button>`
        : ''}</div>`
    : ''
  const meta = `<div class="meta">${m.sofia?.rol === 'bot' ? `<span class="sofia-etq">${esc(m.sofia.asistente || 'Sofía')} (IA)</span>` : ''}${m.destacado ? `<span class="star" title="Destacado">${ic('fijado')}</span>` : ''}${m.ediciones?.length ? '<span class="edited">editado</span>' : ''}<span class="tnum">${hora(m.ts)}</span>${m.deMi && !m.sofia ? iconoEstado(m.estado) : ''}</div>`
  const opciones = m.tipo === 'desconocido' || m.sofia ? '' : `<button class="opciones" data-opciones="${esc(m.id)}" aria-label="Opciones del mensaje" aria-haspopup="menu" aria-expanded="false">${ic('down')}</button>`
  // En un grupo, quién habló va arriba de la burbuja y solo cuando cambia de persona.
  const nombreAutor = !m.deMi && cola && esGrupoActivo() && m.autorNombre
    ? `<div class="autor" style="--autor:${colorAutor(m.autorNombre)}">${esc(m.autorNombre)}</div>`
    : m.deMi && cola && m.enviadoPor
      ? `<div class="firma">${esc(m.enviadoPor.id === sesion.usuario?.id ? 'Vos' : m.enviadoPor.nombre)}</div>`
      : ''

  // Distribución de la hora dentro de la burbuja, igual que WhatsApp.
  let distribucion
  if (sticker) distribucion = 'sticker-msg'
  else if (visual) distribucion = texto && !ediciones ? 'con-media con-texto' : texto ? 'con-media sin-texto' : 'solo-media'
  else distribucion = texto && !ediciones ? 'con-texto' : 'sin-texto'

  const clases = [
    'msg', m.deMi ? 'out' : 'in', distribucion,
    cola && 'cola',
    m.ediciones?.length && 'editado',
    tapado && 'deleted',
    seleccion.activa && seleccion.ids.has(m.id) && 'elegido',
    revelado && 'revelado',
    reacciones.length && 'has-reacts',
    m.tipo === 'desconocido' && 'desconocido',
    m.sofia && 'sofia',
  ].filter(Boolean).join(' ')
  return `<div class="${clases}" id="${domId(m.id)}" data-id="${esc(m.id)}" data-autor="${esc(firmanteDe(m))}">${opciones}${nombreAutor}${eliminado}${cuerpo}${texto}${ediciones}${salida}${meta}${reacts}</div>`
}

/** Contactos compartidos: nombre, teléfono y "Escribirle" (abre el chat con ese número). */
function contactosHtml(m) {
  const lista = m.contactos?.length ? m.contactos : [{ nombre: m.texto || 'Contacto', telefonos: [] }]
  return `<div class="contactos-msg">${lista
    .map((c) => {
      const tel = c.telefonos?.[0]
      const numero = tel?.waid || String(tel?.numero || '').replace(/\D/g, '')
      return `<div class="contacto-card">
        <span class="contacto-avatar">${ic('user')}</span>
        <span class="contacto-datos"><b>${esc(c.nombre)}</b>${tel ? `<span class="tnum">${esc(tel.numero)}</span>` : ''}</span>
        ${numero && !NUBE ? `<button class="contacto-escribir" data-escribirle="${esc(numero)}">Escribirle</button>` : ''}
      </div>`
    })
    .join('')}</div>`
}

function productoHtml(m) {
  const p = m.producto || {}
  const precio = p.precio != null ? precioDe(p) : ''
  return `<div class="producto-msg">${ic('store')}<span><b>${esc(p.nombre || m.texto || 'Producto')}</b>${precio ? `<span class="tnum">${esc(precio)}</span>` : ''}${p.descripcion ? `<small>${esc(p.descripcion)}</small>` : ''}</span></div>`
}

/** Nombre de quien reaccionó: 'yo' es la línea; 'contacto', el del chat; si no, un integrante. */
function nombreQuienReacciono(quien, m) {
  if (quien === 'yo') return 'Vos'
  if (quien === 'contacto') return state.chats.get(state.activo)?.nombre || 'Contacto'
  return m?.reactores?.[quien] || state.nombresIntegrantes?.get(quien) || `+${String(quien).split('@')[0]}`
}

/** Lleva al mensaje citado: si todavía no está dibujado, agranda la tanda hasta incluirlo. */
async function irAMensaje(id) {
  // Si es más viejo que lo cargado, se piden páginas hacia atrás hasta encontrarlo.
  const chat = state.activo
  while (!state.mensajes.has(id) && state.hayAnteriores) {
    if (!(await cargarAnteriores()) || state.activo !== chat) break
  }
  if (!state.mensajes.has(id)) return toast('Ese mensaje no está guardado en el respaldo.')
  let el = document.getElementById(domId(id))
  if (!el) {
    // Se dibuja una ventana alrededor del mensaje (respetando el techo de la pantalla).
    const todos = ordenados()
    const i = todos.findIndex((m) => m.id === id)
    // 20 mensajes de contexto antes y después del buscado.
    const hasta = Math.min(todos.length, i + 20)
    state.recorte = todos.length - hasta
    state.visibles = Math.min(MAX_DIBUJADOS, hasta - Math.max(0, i - 20))
    state.pegadoAbajo = false
    renderMensajes({ mantenerPosicion: true })
    el = document.getElementById(domId(id))
  }
  if (!el) return
  el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  el.classList.remove('resaltado')
  void el.offsetWidth
  el.classList.add('resaltado')
}

/* ---------------- Selección múltiple y reenvío ---------------- */

const seleccion = { activa: false, ids: new Set(), destinos: new Set() }

function entrarSeleccion(id) {
  seleccion.activa = true
  seleccion.ids.clear()
  if (id) seleccion.ids.add(id)
  cerrarMenu()
  renderMensajes({ mantenerPosicion: true })
  renderBarraSeleccion()
}

function salirSeleccion() {
  seleccion.activa = false
  seleccion.ids.clear()
  renderBarraSeleccion()
  renderMensajes({ mantenerPosicion: true })
}

function alternarSeleccion(id) {
  if (seleccion.ids.has(id)) seleccion.ids.delete(id)
  else seleccion.ids.add(id)
  if (!seleccion.ids.size) return salirSeleccion()
  document.getElementById(domId(id))?.classList.toggle('elegido', seleccion.ids.has(id))
  renderBarraSeleccion()
}

/** Barra superior con la cuenta y las acciones, como WhatsApp al seleccionar. */
function renderBarraSeleccion() {
  const barra = $('#selBar')
  if (!seleccion.activa) {
    barra.hidden = true
    $('#convPane').classList.remove('seleccionando')
    return
  }
  const n = seleccion.ids.size
  const propios = [...seleccion.ids].every((id) => state.mensajes.get(id)?.deMi)
  barra.hidden = false
  $('#convPane').classList.add('seleccionando')
  barra.innerHTML = `
    <button class="icon-btn" data-act="sel-salir" aria-label="Cancelar selección">${ic('x')}</button>
    <b>${n === 1 ? '1 mensaje' : `${fmtNum(n)} mensajes`}</b>
    <span class="sel-acciones">
      <button class="icon-btn" data-act="sel-reenviar" aria-label="Reenviar" title="Reenviar">${ic('reply')}</button>
      <button class="icon-btn" data-act="sel-destacar" aria-label="Destacar" title="Destacar">${ic('fijado')}</button>
      ${propios ? `<button class="icon-btn peligro" data-act="sel-eliminar" aria-label="Eliminar para todos" title="Eliminar para todos">${ic('x')}</button>` : ''}
    </span>`
}

/** Diálogo para elegir a qué chats reenviar. */
function abrirReenviar() {
  if (!seleccion.ids.size) return
  seleccion.destinos.clear()
  $('#fwdDlg').showModal()
  renderReenviar()
}

function renderReenviar(filtro = '') {
  const q = filtro.trim().toLowerCase()
  const chats = [...state.chats.values()]
    .filter((c) => c.id !== state.activo)
    .filter((c) => !q || `${c.nombre} ${c.telefono || ''}`.toLowerCase().includes(q))
    .sort(ordenChats)
    .slice(0, 80)
  const n = seleccion.destinos.size
  $('#fwdLista').innerHTML = chats.length
    ? chats
        .map((c) => {
          const r = rotuloChat(c)
          return `<li><button class="fwd-fila ${seleccion.destinos.has(c.id) ? 'on' : ''}" data-fwd="${esc(c.id)}">
            ${avatarHtml(c)}
            <span><b>${esc(r.titulo)}</b>${r.sub ? `<span class="tnum">${esc(r.sub)}</span>` : ''}</span>
            <span class="fwd-check">${seleccion.destinos.has(c.id) ? ic('check') : ''}</span>
          </button></li>`
        })
        .join('')
    : '<li class="empty">Ningún chat coincide.</li>'
  $('#fwdEnviar').disabled = !n
  $('#fwdEnviar').textContent = n ? `Reenviar a ${n}` : 'Reenviar'
}

async function confirmarReenvio() {
  const ids = [...seleccion.ids]
  const destinos = [...seleccion.destinos]
  if (!ids.length || !destinos.length) return
  $('#fwdDlg').close()
  try {
    const r = await api(`/api/chats/${enc(state.activo)}/reenviar`, { method: 'POST', json: { ids, destinos } })
    toast(
      r.fallados
        ? `Se reenviaron ${fmtNum(r.enviados)}, ${fmtNum(r.fallados)} no salieron.`
        : `Listo: ${fmtNum(r.enviados)} ${r.enviados === 1 ? 'mensaje reenviado' : 'mensajes reenviados'} a ${fmtNum(r.chats)} ${r.chats === 1 ? 'chat' : 'chats'}.`,
    )
    salirSeleccion()
  } catch (err) {
    toast(err.message)
  }
}

/** Destacar o eliminar todo lo seleccionado, de a uno. */
async function accionEnLote(accion) {
  const ids = [...seleccion.ids]
  if (accion === 'eliminar') {
    const titulo = ids.length === 1 ? '¿Eliminar este mensaje para todos?' : `¿Eliminar estos ${ids.length} mensajes para todos?`
    if (!(await confirmar('Desaparece del chat del contacto. Acá queda guardado el original.', { titulo, aceptar: 'Eliminar' }))) return
  }
  let ok = 0
  for (const id of ids) {
    try {
      const ruta = accion === 'eliminar' ? 'eliminar' : 'destacar'
      const cuerpo = accion === 'eliminar' ? { id } : { id, destacar: true }
      const act = await api(`/api/chats/${enc(state.activo)}/${ruta}`, { method: 'POST', json: cuerpo })
      onMensaje({ chatId: state.activo, mensaje: act })
      ok++
    } catch {
      // Se sigue con el resto: el resumen final dice cuántos salieron.
    }
  }
  toast(ok === ids.length ? 'Listo.' : `Se pudo con ${fmtNum(ok)} de ${fmtNum(ids.length)}.`)
  salirSeleccion()
}

/* ---------------- Sesión (login del CRM) y equipo ---------------- */

// Identifica esta pestaña ante el servidor, para saber qué chat tiene abierto cada una.
const PESTANA = Math.random().toString(36).slice(2, 12)
const sesion = { usuario: null, login: false }

// El CRM muestra el panel dentro de su página. Ahí la sesión es la del usuario del CRM:
// no hay "Ir al CRM" ni "Cerrar sesión", y si la sesión vence se le pide al CRM una nueva.
const EMBEBIDO = window.parent !== window
const avisarAlCrm = (datos) => EMBEBIDO && window.parent.postMessage({ origen: 'nf-wa', ...datos }, '*')

// Desde qué sitios puede hablarle el CRM al panel (lo informa el servidor).
const origenesCrm = EMBEBIDO
  ? fetch('/api/publico').then((r) => r.json()).then((d) => d.origenesCrm || []).catch(() => [])
  : Promise.resolve([])
const delCrm = async (e) => e.source === window.parent && (await origenesCrm).some((p) => coincideOrigen(e.origin, p))

// Embebido, el encabezado (pestañas, estado de la línea y actualizar) lo dibuja el CRM:
// el CRM le pasa su tema y lo que se toca arriba; el panel le avisa cómo está la línea.
window.addEventListener('message', async (e) => {
  if (e.source !== window.parent) return
  const { tipo } = e.data || {}
  if (tipo === 'nf-wa:tema') {
    if (e.data.tema !== 'dark' && e.data.tema !== 'light') return
    document.documentElement.dataset.theme = e.data.tema
    if (['sistema', 'light', 'dark'].includes(e.data.modo)) temaModo = e.data.modo
    syncTema()
  } else if (tipo === 'nf-wa:modo-tel' && (await delCrm(e))) {
    // CRM en el celular, solo WhatsApp: sin pestañas arriba, así que se va directo a los chats.
    const activo = !!e.data.activo
    document.documentElement.classList.toggle('modo-tel', activo)
    $('.tel-barra').hidden = !activo
    $('#telInstalar').hidden = !!e.data.instalada
    // La app instalada es solo el WhatsApp: sin "Ver en el CRM" (el CRM se usa en el navegador).
    document.documentElement.classList.toggle('app-instalada', !!e.data.instalada)
    $('#telAvisos').setAttribute('aria-checked', String(!!e.data.avisos))
    if (activo && state.conn.conexion === 'conectado') setView('inbox')
  } else if (tipo === 'nf-wa:instalar-ayuda' && (await delCrm(e))) {
    toast(SISTEMA === 'ios'
      ? 'Para dejarlo en el inicio: tocá Compartir (el cuadrado con la flecha) y elegí "Agregar a inicio".'
      : 'Para dejarlo en el inicio: abrí el menú ⋮ del navegador y elegí "Agregar a la pantalla principal".', 9000)
  } else if (tipo === 'nf-wa:vista' && (await delCrm(e))) {
    if (e.data.vista === 'inbox' || e.data.vista === 'connect') setView(e.data.vista)
  } else if (tipo === 'nf-wa:avisos-estado' && (await delCrm(e))) {
    $('#telAvisos').setAttribute('aria-checked', String(!!e.data.activo))
    if (e.data.error) toast(e.data.error, 9000)
    else toast(e.data.activo ? 'Notificaciones activadas en este celular.' : 'Notificaciones desactivadas en este celular.')
  } else if (tipo === 'nf-wa:chat' && (await delCrm(e))) {
    // Tocaron la notificación de un mensaje: se abre ese chat.
    if (e.data.chatId) {
      const id = String(e.data.chatId)
      if (state.chats.has(id)) abrirChat(id)
      return
    }
    // Un botón de WhatsApp del CRM: abre el chat con ese número y deja el mensaje escrito.
    escribirleA(String(e.data.telefono || ''), String(e.data.texto || ''))
  } else if (tipo === 'nf-wa:actualizar' && (await delCrm(e))) {
    actualizarTodo()
  } else if (tipo === 'nf-wa:exportar' && (await delCrm(e))) {
    exportarTodo()
  } else if (tipo === 'nf-wa:seguir-descarga' && (await delCrm(e))) {
    seguirRespaldo()
  } else if (tipo === 'nf-wa:importar' && (await delCrm(e))) {
    // El archivo lo elige el CRM (desde adentro del panel el navegador no deja abrir el selector).
    if (e.data.archivo instanceof Blob) {
      respaldoPropio = true
      cargarRespaldo(e.data.archivo)
    }
  }
})

/** 'http://localhost:*' → acepta cualquier puerto de localhost. */
const coincideOrigen = (origen, patron) =>
  new RegExp('^' + patron.replace(/[.+?^$(){}|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$').test(origen)

/**
 * Le pide al CRM (la página que contiene al panel) la sesión de su usuario. El token
 * viaja por mensaje entre ventanas y solo se acepta si viene del CRM: nunca pasa por la
 * dirección, el historial ni los registros de ningún servidor.
 */
async function tokenDelCrm() {
  if (!EMBEBIDO) return null
  const permitidos = await origenesCrm
  return new Promise((resolve) => {
    const fin = (token) => {
      clearTimeout(timer)
      window.removeEventListener('message', alMensaje)
      resolve(token)
    }
    const alMensaje = (e) => {
      if (e.source !== window.parent || e.data?.tipo !== 'nf-wa:token') return
      if (!permitidos.some((p) => coincideOrigen(e.origin, p))) return
      fin(typeof e.data.token === 'string' ? e.data.token : null)
    }
    const timer = setTimeout(() => fin(null), 10000)
    window.addEventListener('message', alMensaje)
    avisarAlCrm({ tipo: 'nf-wa:pedir-token' })
  })
}

async function canjearToken(token) {
  return fetch('/api/sesion', {
    method: 'POST',
    headers: { ...CABECERA, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
}

/**
 * Entra al panel: si ya hay sesión abierta la usa; si no, embebido en el CRM pide la del
 * usuario del CRM y la canjea por la cookie del panel.
 */
async function entrar() {
  let res = null
  // Dentro del CRM se entra SIEMPRE con el usuario que está logueado ahí, aunque quede una
  // sesión anterior en este navegador: si alguien cambió de usuario en el CRM (de Bruno a
  // Admin, por ejemplo), el panel tiene que ser el del usuario nuevo, con sus permisos.
  if (EMBEBIDO) {
    const token = await tokenDelCrm()
    if (token) res = await canjearToken(token)
  }
  // Sin respuesta del CRM (o fuera del CRM): la sesión que haya en este navegador.
  if (!res) res = await fetch('/api/sesion')
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    pantallaSinSesion(data, res.status)
    return false
  }
  sesion.usuario = data.usuario || null
  sesion.login = !!data.login
  renderYo()
  aplicarPermisos()
  avisarAlCrm({ tipo: 'nf-wa:listo' })
  renderPill()
  return true
}

/** Lo que el usuario puede hacer, según su rol en el CRM (sin login, en esta PC, todo). */
const puede = {
  escribir: () => !sesion.login || !!sesion.usuario?.escribir,
  linea: () => !sesion.login || !!sesion.usuario?.linea,
  // La actividad del servidor: también con la PC apagada (ahí nadie maneja la línea).
  registro: () => puede.linea() || !!sesion.usuario?.registro,
}

/** Esconde lo que el usuario no puede usar: el que entra solo a mirar no ve dónde escribir. */
function aplicarPermisos() {
  document.documentElement.classList.toggle('solo-lectura', !puede.escribir())
  document.documentElement.classList.toggle('sin-linea', !puede.linea())
  document.documentElement.classList.toggle('sin-registro', !puede.registro())
}

let renovando = false
/**
 * Tapa el panel y explica cómo entrar. Embebido en el CRM, si la sesión venció (401)
 * primero se intenta renovarla en silencio con la sesión del CRM.
 */
async function pantallaSinSesion(data = {}, status = 0) {
  if (status === 401 && EMBEBIDO && !renovando) {
    renovando = true
    const token = await tokenDelCrm()
    if (token && (await canjearToken(token)).ok) return location.reload()
  }
  const pane = $('#sinSesion')
  $('#sinSesionTxt').textContent = data.error || 'Entrá al WhatsApp desde el CRM.'
  const link = $('#sinSesionLink')
  link.hidden = !data.crmUrl || EMBEBIDO
  if (data.crmUrl) link.href = data.crmUrl
  pane.hidden = false
  avisarAlCrm({ tipo: 'nf-wa:sin-sesion' })
}

async function salirDeSesion() {
  try {
    await fetch('/api/sesion/salir', { method: 'POST', headers: CABECERA })
  } finally {
    pantallaSinSesion({ error: 'Cerraste la sesión del WhatsApp.', crmUrl: null })
  }
}

/** Quién está usando este panel, arriba a la derecha. */
function renderYo() {
  const el = $('#yo')
  if (!sesion.usuario) {
    el.hidden = true
    return
  }
  const otros = state.agentes.filter((a) => a.id !== sesion.usuario.id)
  el.hidden = false
  el.innerHTML = `
    <span class="yo-nombre" title="${otros.length ? `También conectados: ${esc(otros.map((a) => a.nombre).join(', '))}` : 'Nadie más conectado'}">
      ${ic('user')}${esc(sesion.usuario.nombre)}${otros.length ? `<em class="tnum">+${otros.length}</em>` : ''}
    </span>
    ${EMBEBIDO ? '' : `<button class="icon-btn" data-act="salir-sesion" aria-label="Cerrar sesión" title="Cerrar sesión">${ic('unlink')}</button>`}`
}

/** Compañeros que tienen abierto ese chat ahora mismo (sin contarme a mí). */
function otrosEnChat(chatId) {
  if (!chatId) return []
  return state.agentes.filter((a) => a.id !== sesion.usuario?.id && a.chats.includes(chatId))
}

const nombresLista = (ps) => ps.map((p) => p.nombre.split(' ')[0]).join(', ')

/** Le avisa al servidor qué chat tengo abierto, para que los demás lo vean. */
function avisarViendo(chatId) {
  if (!sesion.login) return
  api('/api/viendo', { method: 'POST', json: { pestana: PESTANA, chatId: chatId || null } }).catch(() => {})
}

/* ---------------- Un chat, una persona ---------------- */

/** Quién (otro) está atendiendo ese chat, o null. */
const ocupanteDe = (chatId) => otrosEnChat(chatId)[0] || null
const primerNombre = (nombre) => String(nombre || '').split(' ')[0] || 'Otra persona'

/**
 * Pide entrar a un chat. Cada chat lo atiende una sola persona a la vez: si otra lo tiene
 * abierto, no se entra y se avisa quién (un administrador lo puede tomar). Sin login (en
 * la PC servidor) no hay bloqueo.
 */
async function entrarAlChat(id, { forzar = false } = {}) {
  if (!sesion.login) return true
  try {
    await api('/api/viendo', { method: 'POST', json: { pestana: PESTANA, chatId: id, forzar } })
    return true
  } catch (err) {
    // Un corte no tiene que impedir abrir el chat: el bloqueo lo vuelve a controlar el servidor al escribir.
    if (err.status !== 409) return true
    return avisarOcupado(id, err.data?.ocupado)
  }
}

async function avisarOcupado(id, persona) {
  const nombre = persona?.nombre || 'Otra persona'
  const titulo = `${nombre} está atendiendo este chat`
  const texto = `Para no pisarse, cada chat lo atiende una sola persona a la vez. Se libera cuando ${primerNombre(nombre)} lo cierre o deje de usar el panel unos minutos.`
  if (!puede.linea()) {
    await confirmar(texto, { titulo, aceptar: 'Entendido', cancelar: null, icono: 'lock' })
    return false
  }
  const tomar = await confirmar(`${texto}\n\nComo administrador podés tomarlo: a ${primerNombre(nombre)} se le cierra el chat.`, {
    titulo,
    aceptar: 'Tomar el chat',
    cancelar: 'Dejarlo',
    icono: 'lock',
  })
  return tomar ? entrarAlChat(id, { forzar: true }) : false
}

/** Otra persona (un administrador) tomó el chat que tenía abierto: se cierra y se avisa. */
function echadoDelChat(persona) {
  if (!state.activo) return
  cerrarChat()
  const nombre = persona?.nombre || 'Otra persona'
  confirmar(`Ahora lo atiende ${primerNombre(nombre)}. Lo vas a poder abrir de nuevo cuando lo libere.`, {
    titulo: `${nombre} tomó este chat`,
    aceptar: 'Entendido',
    cancelar: null,
    icono: 'lock',
  })
}

// Mientras alguien usa el panel, cada minuto se avisa que sigue en el chat; si no avisa
// (se fue y lo dejó abierto), el servidor lo libera a los 3 minutos. Sin tocar nada en 5
// minutos, o fuera de la Bandeja (Conexión), se deja de avisar. Al volver, se avisa enseguida.
let ultimaActividad = Date.now()
const QUIETO_MS = 5 * 60_000
async function seguirEnChat() {
  const id = state.activo
  if (!id || !sesion.login || state.view !== 'inbox' || document.visibilityState !== 'visible' || Date.now() - ultimaActividad > QUIETO_MS) return
  try {
    await api('/api/viendo', { method: 'POST', json: { pestana: PESTANA, chatId: id } })
  } catch (err) {
    if (err.status === 409 && state.activo === id) echadoDelChat(err.data?.ocupado)
  }
}
for (const evento of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  document.addEventListener(evento, () => {
    const volvio = Date.now() - ultimaActividad > 2 * 60_000
    ultimaActividad = Date.now()
    if (volvio) seguirEnChat()
  }, { passive: true, capture: true })
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && seguirEnChat())
window.addEventListener('pagehide', () => {
  if (!state.activo || !sesion.login || NUBE) return
  fetch('/api/viendo', {
    method: 'POST',
    keepalive: true,
    headers: { ...CABECERA, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pestana: PESTANA, chatId: null }),
  }).catch(() => {})
})
setInterval(seguirEnChat, 60_000)

/** Quién firmó un mensaje: el autor en un grupo, o el empleado que lo mandó. */
const firmanteDe = (m) => (m.deMi ? m.enviadoPor?.nombre || '' : m.autorNombre || '')

/* ---------------- Búsqueda de mensajes ---------------- */

const busqueda = { q: '', enChat: null, resultados: [], total: 0, cargando: false, pedido: 0 }

/** Resalta lo buscado dentro de un texto ya escapado. */
function resaltar(texto, q) {
  const limpio = esc(sinFormato(texto))
  if (!q) return limpio
  const sinAcentos = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const base = sinAcentos(limpio)
  const aguja = sinAcentos(q)
  const i = base.indexOf(aguja)
  if (i < 0) return limpio
  // Se recorta alrededor de la coincidencia para que se vea en una línea.
  const desde = Math.max(0, i - 30)
  const recorte = (desde ? '…' : '') + limpio.slice(desde, i) + '<mark>' + limpio.slice(i, i + q.length) + '</mark>' + limpio.slice(i + q.length, i + q.length + 60)
  return recorte
}

/**
 * Pide los mensajes que coinciden, de a 80. Con `mas`, la página siguiente se suma a la que
 * ya se ve ("Ver más resultados"). Se descartan las respuestas viejas que llegan tarde.
 */
async function buscarEnMensajes({ mas = false } = {}) {
  const q = busqueda.q.trim()
  if (q.length < 2) {
    busqueda.resultados = []
    busqueda.total = 0
    return renderList()
  }
  const mio = ++busqueda.pedido
  busqueda.cargando = true
  renderList()
  try {
    const params = new URLSearchParams({ q })
    if (busqueda.enChat) params.set('chat', busqueda.enChat)
    if (mas) params.set('desde', String(busqueda.resultados.length))
    const r = await api(`/api/buscar?${params}`)
    if (mio !== busqueda.pedido) return
    busqueda.resultados = mas ? [...busqueda.resultados, ...r.resultados] : r.resultados
    busqueda.total = r.total
  } catch {
    if (mio === busqueda.pedido) busqueda.resultados = []
  } finally {
    if (mio === busqueda.pedido) {
      busqueda.cargando = false
      renderList()
    }
  }
}

let buscarTimer
function alBuscar(valor) {
  state.q = valor
  busqueda.q = valor
  clearTimeout(buscarTimer)
  // Se espera a que deje de tipear: cada búsqueda recorre todos los chats.
  buscarTimer = setTimeout(buscarEnMensajes, 220)
  renderList()
}

/** Bloque de resultados que va debajo de los chats que coinciden por nombre. */
function resultadosHtml() {
  const q = busqueda.q.trim()
  if (q.length < 2) return ''
  if (busqueda.cargando && !busqueda.resultados.length) {
    return '<div class="res-titulo">Mensajes</div><div class="empty">Buscando…</div>'
  }
  if (!busqueda.resultados.length) return '<div class="res-titulo">Mensajes</div><div class="empty">Ningún mensaje coincide.</div>'

  const enChat = busqueda.enChat ? state.chats.get(busqueda.enChat)?.nombre : null
  const titulo = enChat ? `Mensajes en ${esc(enChat)}` : 'Mensajes'
  const filas = busqueda.resultados
    .map((m) => {
      const c = state.chats.get(m.chatId)
      const quien = m.deMi ? 'Vos' : m.autorNombre || (c ? rotuloChat(c).titulo : '')
      return `<button class="res-fila" data-res="${esc(m.chatId)}" data-res-msg="${esc(m.id)}">
        ${avatarHtml(c || { id: m.chatId, nombre: '?' })}
        <span class="res-main">
          <span class="res-top"><b>${esc(c ? rotuloChat(c).titulo : m.chatId)}</b><span class="tnum">${horaLista(m.ts)}</span></span>
          <span class="res-txt">${quien ? `<i>${esc(quien)}: </i>` : ''}${resaltar(m.texto, q)}</span>
        </span>
      </button>`
    })
    .join('')
  const mas = busqueda.total > busqueda.resultados.length
    ? `<button class="res-mas" data-act="buscar-mas" ${busqueda.cargando ? 'disabled' : ''}>Ver más resultados <span class="tnum">(${fmtNum(busqueda.resultados.length)} de ${fmtNum(busqueda.total)})</span></button>`
    : ''
  return `<div class="res-titulo">${titulo} <span class="tnum">${fmtNum(busqueda.total)}</span></div>${filas}${mas}`
}

/** Limita la búsqueda al chat abierto (la lupa del encabezado). */
function buscarEnChat() {
  busqueda.enChat = state.activo
  const input = $('#search')
  if (input) {
    input.value = ''
    input.focus()
    input.placeholder = `Buscar en ${state.chats.get(state.activo)?.nombre || 'este chat'}`
  }
  alBuscar('')
}

function salirDeBusqueda() {
  busqueda.enChat = null
  busqueda.resultados = []
  busqueda.total = 0
  const input = $('#search')
  if (input) {
    input.value = ''
    input.placeholder = 'Buscar un chat o iniciar uno nuevo'
  }
  state.q = ''
  busqueda.q = ''
  renderList()
}

/** Abre el chat del resultado y salta al mensaje. */
async function irAResultado(chatId, msgId) {
  if (state.activo !== chatId) await abrirChat(chatId)
  if (state.activo === chatId) irAMensaje(msgId)
}

/* ---------------- Ficha del chat ---------------- */

const fechaLarga = (ms) => new Date(ms).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })

const SECCIONES_MEDIA = [
  ['fotos', 'image', 'Fotos'],
  ['videos', 'video', 'Videos'],
  ['audios', 'mic', 'Audios'],
  ['documentos', 'file', 'Documentos'],
  ['enlaces', 'chat', 'Enlaces'],
]

/** El panel tiene dos vistas: la ficha y la galería de archivos, como WhatsApp Web. */
const info = { ficha: null, vista: 'ficha', tab: 'fotos', turno: 0 }

function alternarInfo() {
  if ($('#infoPane').hidden) cargarInfo()
  else cerrarInfo()
}

function cerrarInfo({ animar = false } = {}) {
  const pane = $('#infoPane')
  info.vista = 'ficha'
  const turno = ++info.turno
  if (!animar || pane.hidden || !conMovimiento()) {
    pane.hidden = true
    return
  }
  // En el celular la ficha sale deslizándose a la derecha, como una pantalla del iPhone.
  const a = pane.animate([{ transform: 'none' }, { transform: 'translateX(100%)' }], { duration: 300, easing: CURVA_IOS, fill: 'forwards' })
  a.onfinish = () => {
    if (turno === info.turno) pane.hidden = true
    a.cancel()
  }
}

/** Cambio de pantalla dentro de la ficha (ficha ↔ galería): la nueva entra deslizándose. */
function deslizarInfo() {
  if (!conMovimiento()) return
  $('#infoPane').animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 340, easing: CURVA_IOS })
}

/** Copia de la ficha debajo de la galería: se ve mientras la galería sale (botón o deslizar). */
function fichaDebajo() {
  const fondo = document.createElement('aside')
  fondo.className = 'info-pane info-fondo'
  fondo.setAttribute('aria-hidden', 'true')
  fondo.innerHTML = vistaFicha(info.ficha)
  $('#infoPane').before(fondo)
  renderCrm() // el único #crmBloque en pantalla es el de la copia: queda igual a la ficha real
  fondo.querySelector('#crmBloque')?.setAttribute('id', 'crmBloqueCopia')
  return fondo
}

/** Al terminar de volver, la copia pasa a ser la ficha: nada se redibuja (ni salta ni titila). */
function adoptarFicha(fondo) {
  const pane = $('#infoPane')
  info.vista = 'ficha'
  fondo.querySelector('#crmBloqueCopia')?.setAttribute('id', 'crmBloque')
  pane.replaceChildren(...fondo.childNodes)
  pane.scrollTop = 0
  pane.dataset.vista = `ficha:${info.tab}:${info.ficha.id}`
  fondo.remove()
  renderInfo() // misma vista: corrige en el lugar y pone al día el bloque del CRM
}

/** Galería → ficha como en WhatsApp: la galería sale a la derecha y la ficha aparece debajo. */
function volverDeGaleria() {
  const pane = $('#infoPane')
  info.vista = 'ficha'
  if (!conMovimiento() || !info.ficha) return renderInfo()
  const fondo = fichaDebajo()
  const curva = { duration: 300, easing: CURVA_IOS }
  fondo.animate([{ transform: 'translateX(-30%)' }, { transform: 'none' }], curva)
  const a = pane.animate([{ transform: 'none' }, { transform: 'translateX(100%)' }], { ...curva, fill: 'forwards' })
  a.onfinish = () => {
    adoptarFicha(fondo)
    a.cancel()
  }
}

const fichasVistas = new Map() // chatId → ficha: se muestra enseguida al volver a abrirla

/** `jid` permite abrir la ficha de alguien con quien todavía no hay chat (un integrante). */
async function cargarInfo(jid) {
  const pane = $('#infoPane')
  const id = jid || state.activo
  if (!id) return
  const yaAbierto = !pane.hidden
  if (!yaAbierto) marcarEnHistorial({ nfInfo: true })
  info.turno++
  pane.getAnimations().forEach((a) => a.cancel())
  pane.hidden = false
  info.vista = 'ficha'
  if (!yaAbierto || jid) {
    const guardada = fichasVistas.get(id)
    if (guardada) {
      info.ficha = guardada
      renderInfo()
    } else {
      pane.innerHTML = `${cabeceraFija('Información')}<div class="sys">Cargando…</div>`
      delete pane.dataset.vista
    }
  }
  try {
    const f = await api(`/api/chats/${enc(id)}/info`)
    if (pane.hidden) return
    fichasVistas.set(id, f)
    if (fichasVistas.size > 30) fichasVistas.delete(fichasVistas.keys().next().value)
    info.ficha = f
    renderInfo()
  } catch (err) {
    if (pane.dataset.vista) return // ya se ve la ficha guardada
    pane.innerHTML = `${cabeceraFija('Información')}<div class="sys">${esc(err.message)}</div>`
  }
}

const cabeceraInfo = (titulo, atras = false) =>
  // En el celular la ficha es una pantalla más: se sale con la flecha, como en WhatsApp.
  `<div class="info-head"><button class="icon-btn" data-act="${atras ? 'info-volver' : 'cerrar-info'}" aria-label="${atras ? 'Volver' : 'Cerrar'}">${ic(atras || matchMedia('(max-width: 720px)').matches ? 'back' : 'x')}</button><b>${esc(titulo)}</b></div>`

/** La cabecera sola, pegada arriba (en la galería va junto con las pestañas). */
const cabeceraFija = (titulo, atras = false) => `<div class="info-fijo">${cabeceraInfo(titulo, atras)}</div>`

function renderInfo() {
  const f = info.ficha
  if (!f) return
  const pane = $('#infoPane')
  const html = info.vista === 'media' ? vistaArchivos(f) : vistaFicha(f)
  // La misma pantalla se corrige en el lugar (las fotos no se recargan ni parpadean).
  const vista = `${info.vista}:${info.tab}:${f.id}`
  if (pane.dataset.vista === vista) parchar(pane, html)
  else {
    pane.innerHTML = html
    pane.scrollTop = 0
  }
  pane.dataset.vista = vista
  if (info.vista === 'ficha' && $('#crmBloque')) {
    renderCrm() // lo que ya se sabía del cliente, sin "Buscando…" de por medio
    cargarCrm(f.id)
  }
}

/* ---------------- Cliente del CRM (en la ficha del contacto) ---------------- */

const crmUi = { chat: null, ficha: null, form: null, resultados: [], usuarios: null }
const ESTADOS_CLIENTE = { activo: 'Activo', en_seguimiento: 'En seguimiento', vendido: 'Vendido', perdido: 'Perdido' }
const hoyISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function cargarCrm(chat) {
  if (crmUi.chat !== chat) Object.assign(crmUi, { chat, ficha: null, form: null, resultados: [] })
  try {
    const ficha = await api(`/api/chats/${enc(chat)}/crm`)
    if (crmUi.chat !== chat) return
    crmUi.ficha = ficha
  } catch (err) {
    crmUi.ficha = { error: err.message }
  }
  renderCrm()
}

function renderCrm() {
  const el = $('#crmBloque')
  const f = crmUi.ficha
  if (!el || !f || info.ficha?.id !== crmUi.chat) return
  const partes = ['<h4>Cliente del CRM</h4>']
  if (f.error) {
    partes.push(`<p class="info-vacio">No se pudo consultar el CRM: ${esc(f.error)}</p>`)
  } else if (f.cliente) {
    const c = f.cliente
    partes.push(`<div class="crm-cliente">
      <div><b>${esc(c.nombre)}</b><span class="crm-estado est-${esc(c.status)}">${esc(ESTADOS_CLIENTE[c.status] || c.status)}</span>${c.archivado ? '<span class="crm-estado">Archivado</span>' : ''}</div>
      <p class="info-sub">${esc([c.telefono, c.localidad].filter(Boolean).join(' · ') || 'Sin teléfono cargado')}</p>
      <p class="info-sub">${f.vinculo === 'manual' ? 'Vinculado a mano.' : 'Se reconoció por el teléfono.'}</p>
    </div>`)
    partes.push(`<div class="info-filas">
      ${EMBEBIDO ? `<button class="info-fila" data-act="crm-ver">${ic('user')}<span>Ver ficha en el CRM</span></button>` : ''}
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="seguimiento">${ic('file')}<span>Registrar seguimiento</span></button>
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="tarea">${ic('clock')}<span>Crear tarea</span></button>
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="alerta">${ic('alert')}<span>Crear alerta</span></button>
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="vincular">${ic('unlink')}<span>${f.vinculo === 'manual' ? 'Cambiar el cliente' : 'No es este cliente'}</span></button>
    </div>`)
  } else {
    partes.push(`<p class="info-vacio">${f.vinculo === 'ninguno' ? 'Marcado como que no es cliente del CRM.' : 'Este número no está cargado como cliente.'}</p>
    <div class="info-filas">
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="crear">${ic('plus')}<span>Crear cliente</span></button>
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="tarea">${ic('clock')}<span>Crear tarea</span></button>
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="alerta">${ic('alert')}<span>Crear alerta</span></button>
      <button class="info-fila solo-escritura" data-act="crm-form" data-form="vincular">${ic('search')}<span>Vincular a un cliente existente</span></button>
    </div>`)
  }
  if (crmUi.form) partes.push(formCrm(crmUi.form, f))
  el.innerHTML = partes.join('')
  el.querySelector('form [autofocus]')?.focus()
}

function formCrm(tipo, f) {
  const botones = (ok) => `<div class="crm-botones"><button type="button" class="btn ghost" data-act="crm-cancelar">Cancelar</button><button class="btn primary">${ok}</button></div><p class="crm-err" hidden></p>`
  if (tipo === 'crear') {
    const nombre = info.ficha?.nombre && !/^\+?\d[\d\s]*$/.test(info.ficha.nombre) ? info.ficha.nombre : ''
    return `<form class="crm-form" data-crm-form="crear">
      <label>Nombre<input name="nombre" required maxlength="120" value="${esc(nombre)}" autofocus></label>
      <label>Localidad<input name="localidad" maxlength="80"></label>
      <label>Notas<textarea name="notas" rows="2" maxlength="1000"></textarea></label>
      <p class="info-sub">Teléfono: ${esc(f.telefono || 'desconocido')} · Canal: WhatsApp</p>
      ${botones('Crear cliente')}</form>`
  }
  if (tipo === 'seguimiento') {
    return `<form class="crm-form" data-crm-form="seguimiento">
      <label>Qué se habló<textarea name="texto" rows="3" required maxlength="2000" autofocus placeholder="Ej.: pidió precio del Corolla, le paso cotización el lunes"></textarea></label>
      ${botones('Guardar')}</form>`
  }
  const yo = sesion.usuario?.id
  const avisoNuevo = f.cliente ? '' : '<p class="info-sub">No es cliente del CRM: queda sin cliente, con su nombre y teléfono de WhatsApp en el detalle.</p>'
  // Para quién: "Todos" o una o más personas (se crea una tarea/alerta por persona).
  const usuariosCrm = crmUi.usuarios || []
  const casillas = (rotulo) => usuariosCrm.length
    ? `<fieldset class="crm-destinatarios"><legend>${rotulo}</legend>
      <label class="crm-check crm-check-todos"><input type="checkbox" data-crm-todos> <b>Todos</b></label>
      ${usuariosCrm.map((u) => `<label class="crm-check"><input type="checkbox" name="asignados" value="${esc(u.id)}"${u.id === yo ? ' checked' : ''}> ${esc(u.nombre || u.usuario)}</label>`).join('')}</fieldset>`
    : ''
  if (tipo === 'alerta') {
    return `<form class="crm-form" data-crm-form="alerta">
      <label>Alerta<input name="titulo" required maxlength="200" autofocus placeholder="Ej.: Llamar para ver si se decidió por el Gol"></label>
      <div class="crm-par"><label>Fecha<input type="date" name="fecha" required value="${hoyISO()}"></label><label>Hora<input type="time" name="hora" required></label></div>
      ${casillas('Avisarle a')}
      <label>Detalle<textarea name="descripcion" rows="2" maxlength="1000"></textarea></label>
      <p class="info-sub">Avisa por notificación, mail y WhatsApp a esa hora.</p>
      ${avisoNuevo}
      ${botones('Crear alerta')}</form>`
  }
  if (tipo === 'tarea') {
    return `<form class="crm-form" data-crm-form="tarea">
      <label>Tarea<input name="titulo" required maxlength="200" autofocus placeholder="Ej.: Llamar para coordinar la prueba de manejo"></label>
      <div class="crm-par"><label>Fecha<input type="date" name="fecha" required value="${hoyISO()}"></label><label>Hora<input type="time" name="hora"></label></div>
      <div class="crm-par"><label>Prioridad<select name="prioridad"><option value="baja">Baja</option><option value="normal" selected>Normal</option><option value="alta">Alta</option></select></label>
      </div>
      ${casillas('Para')}
      <label>Detalle<textarea name="descripcion" rows="2" maxlength="1000"></textarea></label>
      ${avisoNuevo}
      ${botones('Crear tarea')}</form>`
  }
  // vincular
  const filas = crmUi.resultados.map((c) => `<li><button type="button" class="crm-res" data-act="crm-elegir" data-cliente="${esc(c.id)}"><b>${esc(c.nombre)}</b><span>${esc(c.telefono || '')}</span></button></li>`).join('')
  return `<form class="crm-form" data-crm-form="vincular">
    <label>Buscar cliente<input name="q" id="crmBuscar" autocomplete="off" autofocus placeholder="Nombre o teléfono"></label>
    <ul class="crm-resultados">${filas}</ul>
    <div class="crm-botones">${f.vinculo === 'telefono' ? '<button type="button" class="btn ghost" data-act="crm-desvincular" data-cliente="ninguno">No es cliente</button>' : ''}${f.vinculo === 'manual' || f.vinculo === 'ninguno' ? '<button type="button" class="btn ghost" data-act="crm-desvincular">Reconocer por el teléfono</button>' : ''}<button type="button" class="btn ghost" data-act="crm-cancelar">Cancelar</button></div>
    <p class="crm-err" hidden></p></form>`
}

let crmBusqueda = 0
async function buscarClienteCrm(q) {
  const n = ++crmBusqueda
  const lista = q.trim().length < 2 ? [] : await api(`/api/crm/clientes?q=${enc(q)}`).catch(() => [])
  if (n !== crmBusqueda) return
  crmUi.resultados = lista
  const ul = $('#crmBloque .crm-resultados')
  if (!ul) return
  ul.innerHTML = lista.length
    ? lista.map((c) => `<li><button type="button" class="crm-res" data-act="crm-elegir" data-cliente="${esc(c.id)}"><b>${esc(c.nombre)}</b><span>${esc(c.telefono || '')}</span></button></li>`).join('')
    : q.trim().length >= 2 ? '<li class="info-vacio">Sin coincidencias.</li>' : ''
}

async function abrirFormCrm(tipo) {
  crmUi.form = tipo
  crmUi.resultados = []
  if ((tipo === 'tarea' || tipo === 'alerta') && !crmUi.usuarios) crmUi.usuarios = await api('/api/crm/usuarios').catch(() => [])
  renderCrm()
}

/**
 * "Crear tarea" / "Crear alerta" desde el menú del chat: abre el chat y su ficha con el
 * formulario ya puesto. Si el contacto no es cliente del CRM, igual se puede: la tarea o alerta
 * queda sin cliente y el detalle lleva su nombre y teléfono de WhatsApp.
 */
async function crearDesdeChat(id, tipo) {
  if (state.activo !== id) await abrirChat(id)
  if (state.activo !== id) return // no se pudo entrar (lo está atendiendo otra persona)
  await cargarInfo(id)
  await cargarCrm(id)
  if (crmUi.ficha?.error) return toast(`No se pudo consultar el CRM: ${crmUi.ficha.error}`)
  await abrirFormCrm(tipo)
  $('#crmBloque form')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

/** Guarda lo del formulario (crear cliente, seguimiento, tarea, alerta) o el vínculo elegido. */
async function enviarCrm(tipo, datos, boton) {
  const chat = crmUi.chat
  const err = $('#crmBloque .crm-err')
  if (err) err.hidden = true
  if (boton) boton.disabled = true
  const ruta = { crear: 'cliente', seguimiento: 'seguimiento', tarea: 'tarea', alerta: 'alerta', vincular: 'vincular' }[tipo]
  try {
    const r = await api(`/api/chats/${enc(chat)}/crm/${ruta}`, { method: 'POST', json: datos })
    if (crmUi.chat !== chat) return
    crmUi.form = null
    if (r?.configurado !== undefined) crmUi.ficha = r
    renderCrm()
    const varias = r?.cantidad > 1 ? ` para ${r.cantidad} personas` : ''
    toast(r?.sinCliente ? `${tipo === 'tarea' ? 'Tarea creada' : 'Alerta creada'}${varias} en el CRM (sin cliente: no es cliente).` : { crear: 'Cliente creado en el CRM.', seguimiento: 'Seguimiento registrado en el CRM.', tarea: `Tarea creada${varias} en el CRM.`, alerta: `Alerta creada${varias} en el CRM.`, vincular: datos.clienteId === 'ninguno' ? 'Listo: este chat no es de ese cliente.' : datos.clienteId ? 'Chat vinculado al cliente.' : 'Se vuelve a reconocer por el teléfono.' }[tipo])
  } catch (e) {
    if (err) {
      err.textContent = e.message
      err.hidden = false
    } else toast(e.message)
    if (boton) boton.disabled = false
  }
}

function vistaFicha(f) {
  const g = f.grupo
  const r = rotuloChat(f)
  const totalArchivos = SECCIONES_MEDIA.reduce((n, [k]) => n + (f.totales[k] || 0), 0)
  const ps = g?.participantes || []
  const partes = [cabeceraFija(f.esGrupo ? 'Info. del grupo' : 'Info. del contacto')]

  // Tocar la foto la abre grande; tocar el número lo copia (como en WhatsApp).
  const fotoPerfil = f.foto ? rutaApi(`/api/chats/${enc(f.id)}/foto?v=${f.foto}`) : ''
  const copiable = (txt) => `<button type="button" class="info-copiar tnum" data-copiar="${esc(txt)}" title="Copiar">${esc(txt)}</button>`
  partes.push(`<div class="info-top">
    ${fotoPerfil ? `<button type="button" class="info-foto" data-ver="${fotoPerfil}" data-perfil="${esc(r.titulo)}" aria-label="Ver foto de perfil">${avatarHtml(f)}</button>` : avatarHtml(f)}
    <h3>${!r.subEsNombre || f.esGrupo ? esc(r.titulo) : copiable(r.titulo)}</h3>
    ${r.sub ? `<p class="info-sub ${r.subEsNombre ? '' : 'tnum'}">${r.subEsNombre ? esc(r.sub) : copiable(r.sub)}</p>` : ''}
    ${f.esGrupo ? `<p class="info-meta">Grupo${ps.length ? ` · <b>${fmtNum(ps.length)} integrantes</b>` : ''}</p>` : ''}
    ${f.esGrupo && g?.creacion ? `<p class="info-sub">Creado el ${fechaLarga(g.creacion * 1000)}</p>` : ''}
    ${f.sinChat ? '<p class="info-sub">Todavía no hay conversación con este contacto.</p>' : ''}
    ${f.sinChat ? '' : `<div class="info-acciones"><button type="button" data-act="info-buscar">${ic('search')}<span>Buscar</span></button></div>`}
  </div>`)

  // El cliente del CRM se pide aparte (no demora la ficha) y se dibuja en este hueco.
  if (!f.esGrupo && !f.sinChat && state.config?.crm) partes.push('<div class="info-bloque crm-bloque" id="crmBloque"><h4>Cliente del CRM</h4><p class="info-vacio">Buscando…</p></div>')

  if (g?.descripcion) {
    partes.push(`<div class="info-bloque"><h4>Descripción</h4><p class="info-desc">${formatear(g.descripcion)}</p></div>`)
  }

  // Fila que lleva a la galería, con el total a la derecha (igual que WhatsApp).
  partes.push(`<div class="info-bloque info-filas">
    <button class="info-fila" data-act="info-archivos"${totalArchivos ? '' : ' disabled'}>
      ${ic('image')}<span>Archivos, enlaces y documentos</span>
      <b class="tnum">${fmtNum(totalArchivos)}</b>${totalArchivos ? `<i class="chev">${ic('down')}</i>` : ''}
    </button>
    ${miniaturasHtml(f)}
  </div>`)

  partes.push(`<div class="info-bloque info-filas">
    <button class="info-fila" data-chat-act="archivar">${ic('archive')}<span>${f.archivado ? 'Desarchivar' : 'Archivar'}</span></button>
    <button class="info-fila" data-chat-act="fijar">${ic('pin')}<span>${f.fijado ? 'Dejar de fijar' : 'Fijar arriba'}</span></button>
    ${
      f.silenciado
        ? `<button class="info-fila" data-chat-act="activar-sonido">${ic('mute')}<span>Reactivar avisos</span></button>`
        : `<button class="info-fila" data-chat-act="silenciar" data-valor="siempre">${ic('mute')}<span>Silenciar notificaciones</span></button>`
    }
    ${f.sinChat ? '' : `<button class="info-fila" data-chat-act="exportar">${ic('download')}<span>Exportar chat</span></button>`}
  </div>`)

  // Solo quien maneja la línea: borra el chat del respaldo (mensajes, archivos y foto). En
  // el celular sigue estando; queda en la auditoría.
  if (puede.linea() && !f.sinChat) {
    partes.push(`<div class="info-bloque info-filas">
      <button class="info-fila peligro" data-chat-act="borrar-respaldo">${ic('unlink')}<span>Borrar chat del respaldo</span></button>
    </div>`)
  }

  if (f.esGrupo) {
    partes.push(`<div class="info-bloque">
      <h4>${ps.length ? `${fmtNum(ps.length)} integrantes` : 'Integrantes'}</h4>
      ${
        ps.length
          ? `<ul class="info-gente">${ps.map(filaIntegrante).join('')}</ul>`
          : `<p class="info-vacio">${esc(g?.error ? `No se pudieron traer los integrantes: ${g.error}` : 'Sin datos de integrantes.')}</p>`
      }
    </div>`)
    partes.push(`<div class="info-bloque info-filas">
      <button class="info-fila peligro" data-act="salir-grupo">${ic('unlink')}<span>Salir del grupo</span></button>
    </div>`)
  }

  partes.push(`<p class="path info-pie">${fmtNum(f.mensajes)} mensajes guardados en el respaldo.</p>`)
  return partes.join('')
}

/** Una persona del grupo. Tocarla abre su ficha, como en WhatsApp. */
function filaIntegrante(p) {
  const esVos = p.nombre === 'Vos'
  return `<li><button class="gente-btn" ${esVos ? 'disabled' : `data-persona="${esc(p.id)}"`}>
    ${avatarHtml({ id: p.id, nombre: p.nombre, foto: p.foto })}
    <div><b>${esc(p.nombre)}</b>${p.telefono ? `<span class="tnum">${esc(p.telefono)}</span>` : ''}</div>
    ${p.admin ? `<span class="tag verde">${p.admin === 'creador' ? 'Creador' : 'Admin. del grupo'}</span>` : ''}
  </button></li>`
}

/** Las últimas miniaturas, como adelanto de la galería. */
function miniaturasHtml(f) {
  // Con la miniatura se ven también las que todavía no se bajaron (como en el celular).
  const visuales = [...f.media.fotos, ...f.media.videos]
    .filter((m) => !m.perdido)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 6)
  if (!visuales.length) return ''
  return `<div class="info-galeria chica">${visuales.map((m) => celdaMedia(f, m)).join('')}</div>`
}

function celdaMedia(f, m) {
  const url = rutaApi(`/api/chats/${enc(f.id)}/media/${enc(m.id)}`)
  // Se muestra la miniatura (liviana, y existe aunque el archivo no se haya bajado).
  const img = `<img src="${url}/miniatura" alt="" loading="lazy" onerror="this.remove()">`
  // Sin bajar: lleva a la galería, donde está el botón de descargar.
  if (!m.descargado) return `<button data-act="info-archivos" aria-label="Ver archivos">${img}</button>`
  if (m.tipo === 'imagen') return `<button data-ver="${url}" aria-label="Ampliar foto">${img}</button>`
  return `<a href="${url}" target="_blank" rel="noopener" aria-label="Ver video">${img}<span class="play">${ic('play')}</span></a>`
}

/** Baja un archivo desde la ficha y refresca la lista cuando termina. */
async function bajarUno(id, boton) {
  const f = info.ficha
  if (!f) return
  boton.disabled = true
  const chico = boton.classList.contains('gal-bajar') // botón redondo de la galería: solo el círculo que gira
  boton.innerHTML = chico ? '<span class="spinner" aria-hidden="true"></span>' : '<span class="spinner" aria-hidden="true"></span>Bajando…'
  try {
    await api(`/api/chats/${enc(f.id)}/media/${enc(id)}/descargar`, { method: 'POST' })
    await cargarInfo(f.sinChat ? f.id : undefined)
  } catch (err) {
    toast(err.message)
    boton.disabled = false
    boton.innerHTML = chico ? ic('download') : `${ic('download')}Descargar`
  }
}

/** Encabezado de una burbuja de archivo: quién lo mandó y su número, como WhatsApp Web. */
function autorArchivoHtml(f, m) {
  const quien = m.deMi ? 'Vos' : m.autorNombre || (f.esGrupo ? null : f.nombre)
  if (!quien) return ''
  const tel = !m.deMi && m.autorTelefono && m.autorTelefono !== quien ? `<span class="tnum">${esc(m.autorTelefono)}</span>` : ''
  return `<div class="arch-cab"><span class="arch-autor" style="--autor:${colorAutor(quien)}">${esc(quien)}</span>${tel}</div>`
}

const NOMBRE_ARCHIVO = { imagen: 'Foto', video: 'Video', gif: 'GIF', nota_voz: 'Nota de voz', audio: 'Audio', documento: 'Documento' }

/** Lo que se muestra a la derecha: descargar, bajar ahora, o el motivo de que no esté. */
function accionArchivoHtml(f, m) {
  if (m.descargado) {
    return `<a class="icon-btn" href="${rutaApi(`/api/chats/${enc(f.id)}/media/${enc(m.id)}?descargar=1`)}" aria-label="Descargar" title="Descargar">${ic('download')}</a>`
  }
  if (m.perdido) return `<span class="tag" title="WhatsApp ya no tiene este archivo">No disponible</span>`
  return `<button class="btn ghost chico" data-bajar="${esc(m.id)}">${ic('download')}Descargar</button>`
}

/**
 * Un archivo como se ve en el chat: quién lo mandó arriba, la tarjeta o la miniatura, el
 * epígrafe y la hora. Sirve igual para fotos, videos, audios y documentos.
 */
function burbujaArchivo(f, m) {
  const visual = (m.tipo === 'imagen' || m.tipo === 'video' || m.tipo === 'gif') && m.descargado
  const url = rutaApi(`/api/chats/${enc(f.id)}/media/${enc(m.id)}`)
  const titulo = m.nombre || NOMBRE_ARCHIVO[m.tipo] || 'Archivo'
  const ext = (m.nombre?.split('.').pop() || '').toUpperCase().slice(0, 4)
  const detalle = [ext && ext !== titulo.toUpperCase() ? ext : null, m.tamano ? fmtBytes(m.tamano) : null, m.segundos ? fmtDur(m.segundos) : null]
    .filter(Boolean)
    .join(' · ')

  let cuerpo
  if (visual) {
    // Ya descargado: se ve la foto, y se amplía o se abre con un clic.
    cuerpo =
      m.tipo === 'imagen'
        ? `<button class="arch-img" data-ver="${url}" aria-label="Ampliar foto"><img src="${url}" alt="" loading="lazy"></button>`
        : `<a class="arch-img" href="${url}" target="_blank" rel="noopener" aria-label="Ver video"><video src="${url}" muted preload="metadata"></video><span class="play">${ic('play')}</span></a>`
  } else {
    cuerpo = `<div class="arch-fila">
      <span class="arch-ico ${m.tipo}">${ic(ICONO_MEDIA[m.tipo] || 'file')}</span>
      <span class="arch-datos"><b>${esc(titulo)}</b>${detalle ? `<span class="tnum">${esc(detalle)}</span>` : ''}</span>
      ${accionArchivoHtml(f, m)}
    </div>`
  }

  return `<li class="arch-item">
    ${autorArchivoHtml(f, m)}
    <div class="arch-burbuja ${m.deMi ? 'out' : 'in'}">
      ${cuerpo}
      ${visual ? `<div class="arch-sobre">${accionArchivoHtml(f, m)}</div>` : ''}
      ${m.texto ? `<div class="arch-txt">${formatear(m.texto)}</div>` : ''}
      <div class="arch-pie tnum">${diaDe(m.ts)} · ${hora(m.ts)}</div>
    </div>
  </li>`
}

/** Un enlace, con la misma forma de burbuja que los archivos. */
function burbujaEnlace(f, l) {
  const href = l.url.startsWith('www.') ? `https://${l.url}` : l.url
  let dominio = l.url
  try {
    dominio = new URL(href).hostname.replace(/^www\./, '')
  } catch {
    // URL rara: se muestra tal cual vino.
  }
  return `<li class="arch-item">
    ${autorArchivoHtml(f, l)}
    <div class="arch-burbuja ${l.deMi ? 'out' : 'in'}">
      <a class="arch-fila enlace" href="${esc(href)}" target="_blank" rel="noopener noreferrer">
        <span class="arch-ico enlace">${ic('chat')}</span>
        <span class="arch-datos"><b>${esc(l.url)}</b><span class="tnum">${esc(dominio)}</span></span>
      </a>
      ${l.texto && sinFormato(l.texto).trim() !== l.url ? `<div class="arch-txt">${formatear(l.texto)}</div>` : ''}
      <div class="arch-pie tnum">${diaDe(l.ts)} · ${hora(l.ts)}</div>
    </div>
  </li>`
}

/** Enlace en la galería del celular, como WhatsApp: tarjeta con el sitio y abajo el mensaje. */
function tarjetaEnlace(l) {
  const href = l.url.startsWith('www.') ? `https://${l.url}` : l.url
  let dominio = l.url
  try {
    dominio = new URL(href).hostname
  } catch {
    // URL rara: se muestra tal cual vino.
  }
  const texto = l.texto && sinFormato(l.texto).trim() !== l.url ? sinFormato(l.texto).trim() : ''
  return `<li class="enl-card">
    <a class="enl-sitio" href="${esc(href)}" target="_blank" rel="noopener noreferrer">
      <span class="enl-ico">${ic('compass')}</span>
      <span class="enl-datos"><b>${esc(dominio.replace(/^www\./, ''))}</b><span class="enl-url">${esc(l.url)}</span><span class="enl-dom">${esc(dominio)}</span></span>
    </a>
    <button class="enl-ver" data-act="info-ver-msg" data-msg="${esc(l.id)}"><span>${texto ? esc(texto) : 'Ver mensaje'}</span>${ic('chev')}</button>
  </li>`
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']
function mesDe(ts) {
  const d = new Date(ts * 1000) // ts en segundos, como todo el panel
  const hoy = new Date()
  return d.getFullYear() === hoy.getFullYear() && d.getMonth() === hoy.getMonth() ? 'Este mes' : `${MESES[d.getMonth()]} ${d.getFullYear()}`
}
/** Agrupa por mes (de lo más nuevo a lo más viejo), como la galería del celular. */
function porMes(lista, celda) {
  const grupos = new Map()
  for (const m of [...lista].sort((a, b) => b.ts - a.ts)) {
    const mes = mesDe(m.ts)
    if (!grupos.has(mes)) grupos.set(mes, [])
    grupos.get(mes).push(celda(m))
  }
  return [...grupos].map(([mes, celdas]) => ({ mes, celdas }))
}

/** Una celda de la grilla: la miniatura (está aunque el archivo no se haya bajado). */
function celdaGaleria(f, m) {
  const url = rutaApi(`/api/chats/${enc(f.id)}/media/${enc(m.id)}`)
  const mini = rutaApi(`/api/chats/${enc(f.id)}/media/${enc(m.id)}/miniatura`)
  const dur = m.segundos ? `<span class="gal-dur tnum">${ic(m.tipo === 'video' || m.tipo === 'gif' ? 'video' : 'mic')}${fmtDur(m.segundos)}</span>` : ''
  const bajar = m.descargado ? '' : m.perdido
    ? '<span class="gal-perdido" title="WhatsApp ya no tiene este archivo"></span>'
    : `<button type="button" class="gal-bajar" data-bajar="${esc(m.id)}" aria-label="Descargar">${ic('download')}</button>`
  if (m.tipo === 'audio' || m.tipo === 'nota_voz') {
    const onda = '<span class="gal-onda" aria-hidden="true">' + '<i></i>'.repeat(9) + '</span>'
    const dentro = `${onda}${dur || `<span class="gal-dur">${ic('mic')}</span>`}`
    return m.descargado
      ? `<a class="gal-celda audio" href="${url}" target="_blank" rel="noopener" aria-label="Escuchar audio">${dentro}</a>`
      : `<div class="gal-celda audio">${dentro}${bajar}</div>`
  }
  const img = `<img src="${mini}" alt="" loading="lazy" onerror="this.remove()">`
  if (!m.descargado) return `<div class="gal-celda">${img}${dur}${bajar}</div>`
  if (m.tipo === 'imagen') return `<button type="button" class="gal-celda" data-ver="${url}" aria-label="Ampliar foto">${img}</button>`
  return `<a class="gal-celda" href="${url}" target="_blank" rel="noopener" aria-label="Ver video">${img}${dur}</a>`
}

/** Un documento como en el celular: el ícono con la extensión, el nombre y "52 KB · pdf". */
function filaDocumento(f, m) {
  const url = rutaApi(`/api/chats/${enc(f.id)}/media/${enc(m.id)}?descargar=1`)
  const ext = (m.nombre?.includes('.') ? m.nombre.split('.').pop() : '').toLowerCase().slice(0, 4)
  const datos = [m.tamano ? fmtBytes(m.tamano) : null, ext || null].filter(Boolean).join(' · ')
  const dentro = `<span class="gal-doc-ico">${esc(ext.toUpperCase() || 'DOC')}</span>
    <span class="gal-doc-datos"><b>${esc(m.nombre || 'Documento')}</b><span class="tnum">${esc(datos)}</span></span>`
  if (m.descargado) return `<li><a class="gal-doc" href="${url}" target="_blank" rel="noopener">${dentro}</a></li>`
  return `<li><div class="gal-doc">${dentro}${m.perdido ? '<span class="tag">No disponible</span>' : `<button type="button" class="gal-bajar chico" data-bajar="${esc(m.id)}" aria-label="Descargar">${ic('download')}</button>`}</div></li>`
}

/** Celular: Archivos / Enlaces / Docs arriba, y las fotos, videos y audios en grilla por mes. */
function vistaArchivosTel(f) {
  const tot = (k) => f.totales[k] || 0
  // iPhone: "Archivos · Enlaces · Docs" en píldora. Android: "Multimedia · Docs · Enlaces" subrayadas.
  const media = ['multimedia', SISTEMA === 'android' ? 'Multimedia' : 'Archivos', tot('fotos') + tot('videos') + tot('audios')]
  const enlaces = ['enlaces', 'Enlaces', tot('enlaces')]
  const docs = ['documentos', 'Docs', tot('documentos')]
  const pestanas = (SISTEMA === 'android' ? [media, docs, enlaces] : [media, enlaces, docs]).filter(([, , n]) => n)
  if (!pestanas.some(([k]) => k === info.tab)) info.tab = pestanas[0]?.[0] || 'multimedia'
  const tabs = pestanas.map(([k, titulo]) => `<button class="gal-tab ${k === info.tab ? 'on' : ''}" data-info-tab="${k}">${titulo}</button>`).join('')

  let cuerpo
  if (info.tab === 'enlaces') {
    cuerpo = porMes(f.enlaces, tarjetaEnlace)
      .map(({ mes, celdas }) => `<h4 class="gal-mes">${mes}</h4><ul class="gal-enlaces">${celdas.join('')}</ul>`).join('')
  } else if (info.tab === 'documentos') {
    cuerpo = porMes(f.media.documentos, (m) => filaDocumento(f, m))
      .map(({ mes, celdas }) => `<h4 class="gal-mes">${mes}</h4><ul class="gal-docs">${celdas.join('')}</ul>`).join('')
  } else {
    const fotos = f.media.fotos.length
    const videos = f.media.videos.length
    const pie = [fotos && `${fmtNum(fotos)} ${fotos === 1 ? 'foto' : 'fotos'}`, videos && `${fmtNum(videos)} ${videos === 1 ? 'video' : 'videos'}`].filter(Boolean).join(', ')
    cuerpo = porMes([...f.media.fotos, ...f.media.videos, ...f.media.audios], (m) => celdaGaleria(f, m))
      .map(({ mes, celdas }) => `<h4 class="gal-mes">${mes}</h4><div class="gal-grilla">${celdas.join('')}</div>`).join('') +
      (pie ? `<p class="gal-pie">${pie}</p>` : '')
  }
  return `<div class="info-fijo gal-cab">
      <button class="icon-btn gal-atras" data-act="info-volver" aria-label="Volver">${ic('back')}</button>
      <b class="gal-titulo">Multimedia, enlaces y documentos</b>
      <div class="gal-tabs" role="tablist">${tabs}</div>
    </div>
    <div class="info-bloque gal-cuerpo">${cuerpo}</div>`
}

/** Galería completa, con una pestaña por tipo de archivo. */
function vistaArchivos(f) {
  if (matchMedia('(max-width: 720px)').matches) return vistaArchivosTel(f)
  const disponibles = SECCIONES_MEDIA.filter(([k]) => f.totales[k])
  if (!disponibles.some(([k]) => k === info.tab)) info.tab = disponibles[0]?.[0] || 'fotos'
  const tabs = disponibles
    .map(([k, , titulo]) => `<button class="info-tab ${k === info.tab ? 'on' : ''}" data-info-tab="${k}">${titulo} <span class="tnum">${fmtNum(f.totales[k])}</span></button>`)
    .join('')

  // Todo se ve igual que en el chat: la foto sin descargar también aparece, con su botón.
  const cuerpo =
    info.tab === 'enlaces'
      ? `<ul class="info-archivos">${f.enlaces.map((l) => burbujaEnlace(f, l)).join('')}</ul>`
      : `<ul class="info-archivos">${f.media[info.tab].map((m) => burbujaArchivo(f, m)).join('')}</ul>`

  const pendientes = ['fotos', 'videos', 'audios', 'documentos'].reduce(
    (n, k) => n + f.media[k].filter((m) => !m.descargado).length,
    0,
  )
  // Los que ya se dieron por perdidos se ofrecen aparte: insistir solo, sin que el
  // usuario lo pida, gasta conexión con WhatsApp sin conseguir nada.
  const perdidos = ['fotos', 'videos', 'audios', 'documentos'].reduce(
    (n, k) => n + f.media[k].filter((m) => m.perdido).length,
    0,
  )
  const bajarTodo = !pendientes
    ? ''
    : pendientes > perdidos
      ? `<button class="btn ghost bajar-todo" data-act="bajar-todo">${ic('download')}Descargar los ${fmtNum(pendientes - perdidos)} que faltan</button>`
      : `<button class="btn ghost bajar-todo" data-act="bajar-todo" data-reintentar="1">${ic('refresh')}Reintentar los ${fmtNum(perdidos)} que fallaron</button>`
  return `<div class="info-fijo">
      ${cabeceraInfo('Archivos, enlaces y documentos', true)}
      <div class="info-tabs">${tabs}</div>
    </div>
    <div class="info-bloque">${bajarTodo}${cuerpo}</div>`
}

/* ---------------- Emojis ---------------- */

// Los de uso diario, agrupados como en WhatsApp. Alcanza para escribir: no hace falta
// cargar una librería entera ni pedirle nada a un CDN.
const EMOJIS = {
  'Caritas': '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤗 🤭 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 😮 😯 😪 😴 😌 😔 😕 🙁 ☹️ 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 😱 😨 😰 😥 😓 🤗 🫡 🥳 😎 🤓 🧐',
  'Gestos': '👍 👎 👌 🤌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 🙏 💪 🙌 👏 🫶 ✍️ 💅 👀',
  'Corazones': '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 ✨ 🔥 💯 ⭐ 🎉 🎊 🥂 🎁',
  'Autos': '🚗 🚙 🛻 🚐 🚚 🚛 🏎️ 🏍️ 🛵 🚜 🚨 ⛽ 🔧 🔩 🛞 🔑 🗝️ 📍 🛣️ 🅿️ 🚦 💰 💵 💸 💳 🧾 📄 📆 ✅ ❌ ⚠️ ℹ️ 📞 📲 💬 ⏰ 👉 🔝',
}

// Celular: el panel va abajo, en el lugar del teclado (como WhatsApp): se cierra el teclado,
// la barra de escribir sube y los emojis se agregan sin volver a abrirlo.
const emojisAbajo = () => matchMedia('(max-width: 720px)').matches

function abrirEmojis(boton) {
  const panel = $('#emojiPanel')
  if (!panel.hidden) {
    const escribiendo = emojisAbajo() && !reaccionPara
    cerrarEmojis()
    // Tocar de nuevo el botón vuelve al teclado.
    if (escribiendo) $('#msgInput')?.focus()
    return
  }
  const abajo = emojisAbajo()
  panel.innerHTML = Object.entries(EMOJIS)
    .map(([titulo, lista]) => `<div class="emo-grupo"><h4>${titulo}</h4><div class="emo-grid">${lista
      .split(' ')
      .map((e) => `<button type="button" data-emoji="${e}" aria-label="${e}">${e}</button>`)
      .join('')}</div></div>`)
    .join('') + (abajo ? `<div class="emo-pie"><button type="button" data-act="emo-borrar" aria-label="Borrar">⌫</button></div>` : '')
  if (abajo) {
    $('#msgInput')?.blur()
    panel.classList.add('abajo')
    panel.style.left = panel.style.top = ''
    $('#convPane').classList.add('con-emojis')
    panel.hidden = false
    panel.scrollTop = 0
    boton.setAttribute?.('aria-expanded', 'true')
    return
  }
  panel.hidden = false
  const r = boton.getBoundingClientRect()
  panel.style.left = `${Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 8))}px`
  panel.style.top = `${Math.max(8, r.top - panel.offsetHeight - 8)}px`
  boton.setAttribute('aria-expanded', 'true')
}

// "+" de las reacciones: el panel de emojis reacciona a este mensaje en vez de escribir.
let reaccionPara = null

function cerrarEmojis() {
  reaccionPara = null
  const panel = $('#emojiPanel')
  if (panel.hidden) return
  panel.hidden = true
  panel.classList.remove('abajo')
  $('#convPane').classList.remove('con-emojis')
  $('#emojiBtn')?.setAttribute('aria-expanded', 'false')
}

/** ⌫ del panel de emojis (celular): borra lo último, un emoji entero aunque tenga varias partes. */
function borrarUltimo() {
  const ta = $('#msgInput')
  if (!ta?.value) return
  const partes = [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(ta.value)]
  ta.value = ta.value.slice(0, partes.at(-1).index)
  autoAlto(ta)
  guardarBorrador(state.activo, ta.value)
  syncSendBtn()
}

/** Mete el emoji donde está el cursor, sin perder lo que ya estaba escrito. */
function ponerEmoji(emoji) {
  const ta = $('#msgInput')
  if (!ta) return
  const ini = ta.selectionStart ?? ta.value.length
  const fin = ta.selectionEnd ?? ta.value.length
  ta.value = ta.value.slice(0, ini) + emoji + ta.value.slice(fin)
  const pos = ini + emoji.length
  ta.setSelectionRange(pos, pos)
  // En el celular no: abriría el teclado encima del panel.
  if (!emojisAbajo()) ta.focus()
  autoAlto(ta)
  guardarBorrador(state.activo, ta.value)
  syncSendBtn()
}

/* ---------------- Menú del mensaje ---------------- */

/**
 * Deja el menú flotante dentro de la pantalla. `ancla` es un DOMRect: el del botón que
 * lo abrió, o un punto del cursor con click derecho.
 */
function ubicarMenu(menu, ancla, alinearDerecha = false) {
  const ancho = menu.offsetWidth
  const alto = menu.offsetHeight
  const izquierda = Math.max(8, Math.min(alinearDerecha ? ancla.right - ancho : ancla.left, innerWidth - ancho - 8))
  let arriba = ancla.bottom + 4
  if (arriba + alto > innerHeight - 8) arriba = ancla.top - alto - 4
  menu.style.left = `${izquierda}px`
  menu.style.top = `${Math.max(8, arriba)}px`
  menu.style.bottom = ''
}

/**
 * Celular: los menús de la barra de escritura quedan pegados arriba de la barra (con "bottom").
 * Con "top" quedaban flotando arriba cuando se cerraba el teclado y la pantalla crecía.
 */
function anclarSobreBarra(menu, boton) {
  if (!matchMedia('(max-width: 720px)').matches) return
  menu.style.top = 'auto'
  menu.style.bottom = `${innerHeight - (boton.closest('.composer') || boton).getBoundingClientRect().top + 6}px`
}

/** Un click derecho se comporta como un botón de cero por cero en la punta del cursor. */
const puntoDe = (e) => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY })

function abrirMenu(id, ancla, boton = null) {
  const m = state.mensajes.get(id)
  if (!m) return
  cerrarMenu()
  const menu = $('#menuMsg')
  const mia = m.reacciones?.yo
  const puedeEliminar = m.deMi && !m.eliminado
  // Sin servidor (solo lectura) quedan las opciones que no cambian nada: copiar, bajar, ver.
  const lectura = sinServidor() || !!m.sofia // lo de Sofía no se responde, reenvía, reacciona ni elimina
  menu.innerHTML = `
    ${lectura ? '' : `<div class="reac-bar">${REACCIONES.map((e) => `<button data-reaccionar="${e}" aria-pressed="${mia === e}" aria-label="Reaccionar con ${e}">${e}</button>`).join('')}<button class="reac-mas" data-act="reaccion-mas" aria-label="Reaccionar con otro emoji"${mia && !REACCIONES.includes(mia) ? ` aria-pressed="true">${mia}` : `>${ic('plus')}`}</button></div>
    <button class="item" role="menuitem" data-act="responder">${ic('reply')}Responder</button>
    <button class="item" role="menuitem" data-act="reenviar">${ic('send')}Reenviar</button>
    <button class="item" role="menuitem" data-act="seleccionar">${ic('check')}Seleccionar mensajes</button>`}
    ${m.texto ? `<button class="item" role="menuitem" data-act="copiar">${ic('copy')}Copiar texto</button>` : ''}
    ${m.media?.estado === 'ok' ? `<a class="item" role="menuitem" style="color:inherit;text-decoration:none" href="${urlMedia(m)}&descargar=1" target="_blank" rel="noopener">${ic('download')}Descargar</a>` : ''}
    ${m.citado ? `<button class="item" role="menuitem" data-act="ir-citado">${ic('reply')}Ir al mensaje citado</button>` : ''}
    ${lectura ? '' : `<button class="item" role="menuitem" data-act="destacar">${ic('fijado')}${m.destacado ? 'Quitar destacado' : 'Destacar'}</button>`}
    ${m.eliminado ? `<button class="item" role="menuitem" data-act="ver-eliminado">${ic('history')}${state.revelados.has(m.id) ? 'Ocultar el original' : 'Ver qué decía'}</button>` : ''}
    ${lectura ? '' : `<button class="item" role="menuitem" data-act="info-msg">${ic('circle-check')}Información</button>`}
    ${puedeEliminar && !lectura ? `<button class="item peligro" role="menuitem" data-act="eliminar-msg">${ic('x')}Eliminar para todos</button>` : ''}`
  menu.dataset.msg = id
  menu.hidden = false
  ubicarMenu(menu, ancla, m.deMi && !!boton)
  boton?.setAttribute('aria-expanded', 'true')
  state.menuBoton = boton
}

/** Menú del chat: las mismas acciones que el menú largo de WhatsApp, y viajan al celular. */
function abrirMenuChat(id, ancla) {
  const c = state.chats.get(id)
  if (!c) return
  cerrarMenu()
  const menu = $('#menuChat')
  const sil = c.silenciado
  // Como el menú de WhatsApp: "Marcar como no leído" primero; en el celular las tres opciones
  // de silencio quedan dentro de "Silenciar" (ver CSS .sil-op).
  menu.innerHTML = `
    <div class="menu-titulo">${esc(c.nombre)}</div>
    ${c.noLeidos ? '' : `<button class="item" role="menuitem" data-chat-act="no-leido">${ic('chat')}Marcar como no leído</button>`}
    <button class="item" role="menuitem" data-chat-act="archivar">${ic('archive')}${c.archivado ? 'Desarchivar' : 'Archivar'}</button>
    ${sil
      ? `<button class="item" role="menuitem" data-chat-act="activar-sonido">${ic('mute')}Reactivar avisos</button>`
      : `<button class="item sil-abrir" role="menuitem" data-act="ver-silencio">${ic('mute')}Silenciar</button>
         <button class="item sil-op" role="menuitem" data-chat-act="silenciar" data-valor="8h">${ic('mute')}Silenciar 8 horas</button>
         <button class="item sil-op" role="menuitem" data-chat-act="silenciar" data-valor="1s">${ic('mute')}Silenciar 1 semana</button>
         <button class="item sil-op" role="menuitem" data-chat-act="silenciar" data-valor="siempre">${ic('mute')}Silenciar siempre</button>`}
    <button class="item" role="menuitem" data-chat-act="fijar">${ic('pin')}${c.fijado ? 'Dejar de fijar' : 'Fijar arriba'}</button>
    ${c.esGrupo || !state.config?.crm ? '' : `<button class="item solo-escritura" role="menuitem" data-chat-act="crm-tarea">${ic('clock')}Crear tarea</button>
    <button class="item solo-escritura" role="menuitem" data-chat-act="crm-alerta">${ic('alert')}Crear alerta</button>`}
    <button class="item" role="menuitem" data-chat-act="exportar">${ic('download')}Exportar chat</button>`
  menu.dataset.chat = id
  menu.hidden = false
  ubicarMenu(menu, ancla)
}

function cerrarMenu() {
  cerrarPreviaChat()
  $('#focoFondo')?.remove()
  $('#menuMsg') && Object.assign($('#menuMsg').style, { transform: '', transition: '' })
  if ($('#menuMsg')?.classList.contains('foco')) getSelection()?.removeAllRanges()
  $('#menuMsg')?.classList.remove('foco', 'barra-android', 'ver-mas')
  $('#menuChat')?.classList.remove('foco', 'previa', 'barra-android', 'ver-mas', 'ver-sil')
  $('#menuChat') && Object.assign($('#menuChat').style, { transform: '', maxHeight: '' })
  for (const f of document.querySelectorAll('#chatList .sel-android')) f.classList.remove('sel-android')
  for (const sel of ['#menuMsg', '#menuChat']) {
    const menu = $(sel)
    if (menu && !menu.hidden) menu.hidden = true
  }
  state.menuBoton?.setAttribute('aria-expanded', 'false')
  state.menuBoton = null
}

const AVISO_MARCA = {
  archivar: (c) => (c.archivado ? 'Chat archivado. En el celular se aplica en unos segundos.' : 'Chat desarchivado.'),
  fijar: (c) => (c.fijado ? 'Chat fijado arriba.' : 'El chat ya no está fijado.'),
  silenciar: () => 'Chat silenciado. En el celular se aplica en unos segundos.',
  'activar-sonido': () => 'Avisos reactivados.',
  'no-leido': () => 'Marcado como no leído.',
}

/**
 * Archiva, fija o silencia. El servidor lo aplica al instante y lo manda al celular por una
 * cola (de a uno, para que WhatsApp no corte por "rate-overlimit"); si WhatsApp lo rechaza,
 * el chat vuelve como estaba solo (llega por el evento "chat").
 */
async function accionChat(id, accion, valor) {
  cerrarMenu()
  if (!id) return
  const c = state.chats.get(id)
  if (!c) return
  if (accion === 'borrar-respaldo') {
    const pregunta = 'Se borran sus mensajes, fotos, audios y documentos guardados (también en Cloudflare). En el celular el chat sigue igual. No se puede deshacer.'
    if (!(await confirmar(pregunta, { titulo: `¿Borrar "${c.nombre}" del respaldo?`, aceptar: 'Borrar' }))) return
    try {
      const r = await api(`/api/chats/${enc(id)}/borrar`, { method: 'POST' })
      toast(`Chat borrado del respaldo: ${r.mensajes} mensajes y ${r.archivos} archivos.`, 5000)
    } catch (err) {
      toast(err.message)
    }
    return
  }
  if (accion === 'crm-tarea' || accion === 'crm-alerta') return crearDesdeChat(id, accion === 'crm-tarea' ? 'tarea' : 'alerta')
  if (accion === 'exportar') {
    // Como "Exportar chat" del celular: un .txt con todos los mensajes guardados, o un
    // .zip con el texto y los archivos.
    const como = await elegirExportacion('Exportar chat')
    if (!como) return
    if (como === 'archivos') {
      bajarDirecto(`/api/chats/${enc(id)}/exportar?archivos=1`)
      toast('Descargando el chat con sus archivos…', 6000)
      return
    }
    toast('Preparando el chat…', 30000)
    try {
      await bajarArchivo(`/api/chats/${enc(id)}/exportar`, 'chat.txt')
      toast('Chat exportado.')
    } catch (err) {
      toast(err.message)
    }
    return
  }
  const cuerpo = { accion, valor: valor ?? null }
  if (accion === 'archivar') cuerpo.valor = !c.archivado
  else if (accion === 'fijar') cuerpo.valor = !c.fijado
  else if (accion === 'activar-sonido') {
    cuerpo.accion = 'silenciar'
    cuerpo.valor = null
  }
  try {
    const actualizado = await api(`/api/chats/${enc(id)}/marca`, { method: 'POST', json: cuerpo })
    state.chats.set(id, actualizado)
    pedirLista()
    if (id === state.activo) {
      renderHead()
      if (!$('#infoPane').hidden) cargarInfo()
    }
    toast(AVISO_MARCA[accion]?.(actualizado) || 'Listo, también se aplicó en el celular.')
  } catch (err) {
    toast(err.message)
  }
}


/** Ficha del mensaje: hora, estado, autor y de dónde salió. */
function infoMensaje(m) {
  const partes = [
    `Enviado ${diaDe(m.ts).toLowerCase()} a las ${hora(m.ts)}`,
    m.deMi ? `Estado: ${ESTADO_TEXTO[m.estado] || 'sin confirmar'}` : `De: ${autorDe(m)}`,
    m.destacado ? 'Destacado' : null,
    m.eliminado ? `Eliminado a las ${hora(m.eliminado.ts)} por ${m.eliminado.por === 'yo' ? 'la línea' : 'el contacto'}` : null,
    m.ediciones?.length ? `Editado ${m.ediciones.length} ${m.ediciones.length === 1 ? 'vez' : 'veces'}` : null,
    m.media?.tamano ? `Archivo: ${fmtBytes(m.media.tamano)}` : null,
    m.enviadoPor ? `Enviado por ${m.enviadoPor.nombre}` : null,
    m.origen === 'historial' ? 'Llegó con el historial al vincular' : null,
  ].filter(Boolean)
  toast(partes.join(' · '), 7000)
}

const ESTADO_TEXTO = {
  pendiente: 'enviando', enviado: 'enviado', entregado: 'entregado', leido: 'leído', reproducido: 'reproducido', error: 'no se pudo enviar',
}

async function reaccionar(id, emoji) {
  const m = state.mensajes.get(id)
  if (!m) return
  const nuevo = m.reacciones?.yo === emoji ? '' : emoji
  try {
    const actualizado = await api(`/api/chats/${enc(state.activo)}/reaccion`, { method: 'POST', json: { id, emoji: nuevo } })
    onMensaje({ chatId: state.activo, mensaje: actualizado })
  } catch (err) {
    toast(err.message)
  }
}

function renderRespuesta() {
  const box = $('#respuesta')
  const m = state.respondiendo && state.mensajes.get(state.respondiendo)
  $('#convPane').classList.toggle('con-respuesta', !!m)
  if (!m) {
    box.hidden = true
    box.innerHTML = ''
    return
  }
  box.innerHTML = `${citaHtml(m, { boton: false })}<button class="icon-btn" data-act="cancelar-respuesta" aria-label="Cancelar respuesta">${ic('x')}</button>`
  requestAnimationFrame(actualizarBajar)
  box.hidden = false
}

/* ---------------- Notas de voz ---------------- */

const audios = new Map()

/**
 * Barras de la nota de voz. Si el mensaje trae su forma de onda real (las del celular la
 * traen; las demás la calcula el servidor al bajar el audio) se usa esa, reducida a 34
 * barras. Si no, una de relleno estable por id, para que no quede vacía.
 */
function onda(id) {
  const reales = state.mensajes.get(id)?.media?.ondas
  if (Array.isArray(reales) && reales.length) {
    const n = 34
    const paso = reales.length / n
    return Array.from({ length: n }, (_, i) => {
      const tramo = reales.slice(Math.floor(i * paso), Math.max(Math.floor(i * paso) + 1, Math.floor((i + 1) * paso)))
      return 12 + (Math.max(...tramo) / 100) * 88
    })
  }
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return Array.from({ length: 34 }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0
    return 22 + ((h >>> 8) % 70) * (0.6 + 0.4 * Math.sin(i / 3))
  })
}

const etiquetaVelocidad = (v) => `${String(v).replace('.', ',')}×`

function vozHtml(m) {
  const barras = onda(m.id).map((h) => `<i style="height:${Math.min(100, h).toFixed(0)}%"></i>`).join('')
  return `<div class="voice" id="v-${domId(m.id)}">
    <button class="play" data-play="${esc(m.id)}" aria-label="Reproducir">${ic('play')}</button>
    <div class="wave" data-seek="${esc(m.id)}">${barras}</div>
    <button class="velocidad tnum" data-velocidad="${esc(m.id)}" aria-label="Velocidad de reproducción">${etiquetaVelocidad(state.velocidades.get(m.id) || 1)}</button>
    <div class="voice-meta tnum"><span class="cur">0:00</span><span class="tot">${fmtDur(m.media?.segundos)}</span></div>
  </div>`
}

// iPhone con iOS viejo no reproduce las notas de voz de WhatsApp (ogg/opus): se piden en MP3,
// que el servidor convierte. Sin servidor (solo lectura) no hay quien convierta.
// Solo en celular (Android/iPhone): en la PC los audios siguen como siempre.
const SIN_OGG = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !new Audio().canPlayType('audio/ogg; codecs=opus')

function audioDe(id) {
  const previo = audios.get(id)
  // Un audio que no cargó (el servidor se estaba reiniciando, se cortó el túnel) queda con
  // error para siempre: el navegador no lo vuelve a pedir aunque el servidor ya esté. Se
  // arma uno nuevo, desde donde iba.
  if (previo && !previo.error) return previo
  const a = new Audio(urlMedia(state.mensajes.get(id)) + (SIN_OGG && !NUBE ? '&formato=mp3' : ''))
  a.preload = 'metadata'
  a.playbackRate = state.velocidades.get(id) || 1
  if (previo?.currentTime) a.currentTime = previo.currentTime
  for (const ev of ['timeupdate', 'play', 'pause', 'loadedmetadata']) a.addEventListener(ev, () => actualizarVoz(id))
  a.addEventListener('ended', () => { a.currentTime = 0; actualizarVoz(id) })
  a.addEventListener('error', () => {
    // Si no llegó a arrancar, el aviso lo da reproducir() después de reintentar.
    if (a.currentTime > 0) toast('Se cortó el audio. Tocalo de nuevo para seguir.')
    actualizarVoz(id)
  })
  audios.set(id, a)
  return a
}

const MOTIVO_AUDIO = {
  1: 'se canceló la carga',
  2: 'se cortó la conexión con el servidor',
  3: 'el navegador no pudo decodificar el archivo',
  4: 'no se pudo cargar el archivo (servidor caído o archivo faltante)',
}

/** Reproduce un audio. Si no carga, prueba otra vez con uno nuevo: suele ser un corte de un momento. */
async function reproducir(id) {
  const chatId = state.activo
  let a
  for (let intento = 0; intento < 2; intento++) {
    a = audioDe(id)
    try {
      await a.play()
      return
    } catch (err) {
      // Lo pausaron antes de que arrancara: no es un error.
      if (err?.name === 'AbortError' && !a.error) return
      if (intento === 0) await new Promise((r) => setTimeout(r, 1500))
    }
  }
  toast('No se pudo reproducir el audio. Probá de nuevo en un momento.')
  // Queda en la actividad del servidor, para saber qué audios fallan y por qué.
  const motivo = MOTIVO_AUDIO[a?.error?.code] || 'el navegador no lo dejó arrancar'
  if (!NUBE) api('/api/audio-no-se-escucho', { method: 'POST', json: { chatId, id, motivo } }).catch(() => {})
}

function actualizarVoz(id) {
  const el = document.getElementById(`v-${domId(id)}`)
  if (!el) return
  const a = audios.get(id)
  const total = (a && Number.isFinite(a.duration) && a.duration) || state.mensajes.get(id)?.media?.segundos || 0
  const actual = a?.currentTime || 0
  const barras = el.querySelectorAll('.wave i')
  const encendidas = total ? Math.round((actual / total) * barras.length) : 0
  barras.forEach((b, i) => b.classList.toggle('on', i < encendidas))
  el.querySelector('.cur').textContent = fmtDur(actual)
  el.querySelector('.tot').textContent = fmtDur(total)
  const sonando = a && !a.paused
  const btn = el.querySelector('.play')
  btn.innerHTML = ic(sonando ? 'pause' : 'play')
  btn.setAttribute('aria-label', sonando ? 'Pausar' : 'Reproducir')
}

function detenerAudios() {
  for (const a of audios.values()) a.pause()
  audios.clear()
}

/* ---------------- Envío ---------------- */

let borradorTimer
function guardarBorrador(chatId, texto) {
  if (!chatId) return
  if (texto.trim()) borradores.set(chatId, texto)
  else borradores.delete(chatId)
  clearTimeout(borradorTimer)
  borradorTimer = setTimeout(() => guardarLocal('wa-borradores', Object.fromEntries(borradores)), 400)
}

function autoAlto(ta) {
  ta.style.height = 'auto'
  ta.style.height = `${Math.min(ta.scrollHeight, 136)}px`
}

function renderComposer() {
  const el = $('#composer')
  // Sin conexión se puede escribir igual: el mensaje queda en la bandeja de salida y se
  // manda solo cuando vuelve. Solo cambia el aviso del cuadro de texto.
  const sinConexion = !conectado()
  const off = false
  state.composerOff = sinConexion
  if (state.grabacion) {
    el.innerHTML = `<div class="recording"><span class="pulse"></span><span class="tnum" id="recT">0:00</span> Grabando nota de voz<button class="cancel" data-act="rec-cancelar">Cancelar</button></div>
      <button class="send" data-act="rec-enviar" aria-label="Enviar nota de voz">${ic('send')}</button>`
    return
  }
  if (matchMedia('(max-width: 720px)').matches) {
    // Celular: la barra de WhatsApp. iPhone: [+] [texto · emoji] [mic]. Android: [emoji · texto · clip] [mic].
    // El + / clip abre un solo menú con archivo, contacto, respuestas rápidas y catálogo.
    const emoji = `<button class="icon-btn" id="emojiBtn" data-act="emojis" aria-label="Emojis" aria-haspopup="dialog" aria-expanded="false">${ic('smile')}</button>`
    const mas = `<button class="icon-btn tel-adjuntar" data-act="adjuntar" aria-label="Adjuntar" aria-haspopup="menu" aria-expanded="false">${ic(SISTEMA === 'android' ? 'clip' : 'plus')}</button>`
    const texto = `<textarea id="msgInput" rows="1" placeholder="${sinConexion ? 'Sin conexión: sale cuando vuelva' : SISTEMA === 'android' ? 'Mensaje' : ''}" aria-label="Mensaje"></textarea>`
    el.innerHTML = `
      ${SISTEMA === 'android' ? '' : mas}
      <div class="field">${SISTEMA === 'android' ? emoji + texto + mas : texto + emoji}</div>
      <button class="send rec" id="sendBtn" data-act="grabar" aria-label="Grabar nota de voz">${ic('mic')}</button>
      <div class="mencion-panel" id="mencionPanel" role="listbox" aria-label="Mencionar a un integrante" hidden></div>`
  } else el.innerHTML = `
    <button class="icon-btn" id="emojiBtn" data-act="emojis" aria-label="Emojis" title="Emojis" aria-haspopup="dialog" aria-expanded="false" ${off ? 'disabled' : ''}>${ic('smile')}</button>
    <button class="icon-btn" data-act="adjuntar" aria-label="Adjuntar" title="Adjuntar" aria-haspopup="menu" aria-expanded="false" ${off ? 'disabled' : ''}>${ic('clip')}</button>
    <button class="icon-btn" data-act="btn-rapidas" aria-label="Respuestas rápidas" title="Respuestas rápidas" aria-haspopup="menu" aria-expanded="false" ${off ? 'disabled' : ''}>${ic('bolt')}</button>
    <button class="icon-btn" data-act="btn-catalogo" aria-label="Mandar el catálogo" title="Mandar el catálogo" aria-haspopup="menu" aria-expanded="false" ${off ? 'disabled' : ''}>${ic('store')}</button>
    <div class="field"><textarea id="msgInput" rows="1" placeholder="${sinConexion ? 'Sin conexión: lo que mandes sale cuando vuelva' : 'Escribí un mensaje'}" aria-label="Mensaje" ${off ? 'disabled' : ''}></textarea></div>
    <button class="send rec" id="sendBtn" data-act="grabar" aria-label="Grabar nota de voz" ${off ? 'disabled' : ''}>${ic('mic')}</button>
    <div class="mencion-panel" id="mencionPanel" role="listbox" aria-label="Mencionar a un integrante" hidden></div>`
  const ta = $('#msgInput')
  ta.value = borradores.get(state.activo) || ''
  autoAlto(ta)
  syncSendBtn()
}

function actualizarComposer() {
  if (state.activo && !state.grabacion && state.composerOff !== !conectado()) renderComposer()
}

/* ---------------- Clip: archivo, contacto, catálogo, respuestas rápidas ---------------- */

function abrirAdjuntar(boton) {
  const menu = $('#menuAdjuntar')
  if (!menu.hidden) return cerrarAdjuntar()
  cerrarMenu()
  menu.hidden = false
  ubicarMenu(menu, boton.getBoundingClientRect(), false)
  anclarSobreBarra(menu, boton)
  boton.setAttribute('aria-expanded', 'true')
}

function cerrarAdjuntar() {
  const menu = $('#menuAdjuntar')
  if (menu && !menu.hidden) menu.hidden = true
  $('[data-act="adjuntar"]')?.setAttribute('aria-expanded', 'false')
}

/* Contactos: se eligen de los chats (uno o varios) o se escribe otro número. */
const contactosElegidos = new Map() // jid → { nombre, telefono }

function abrirContactos() {
  contactosElegidos.clear()
  $('#contactoBuscar').value = ''
  $('#contactoNombre').value = ''
  $('#contactoTel').value = ''
  $('#contactoOtro').open = false
  $('#contactoErr').hidden = true
  $('#contactoDlg').showModal()
  renderContactos()
}

function renderContactos() {
  const q = $('#contactoBuscar').value.trim().toLowerCase()
  const chats = [...state.chats.values()]
    .filter((c) => !c.esGrupo && c.telefono)
    .filter((c) => !q || `${c.nombre} ${c.telefono}`.toLowerCase().includes(q))
    .sort(ordenChats)
    .slice(0, 80)
  $('#contactoLista').innerHTML = chats.length
    ? chats
        .map((c) => {
          const r = rotuloChat(c)
          const on = contactosElegidos.has(c.id)
          return `<li><button class="fwd-fila ${on ? 'on' : ''}" data-contacto-fila="${esc(c.id)}">
            ${avatarHtml(c)}
            <span><b>${esc(r.titulo)}</b><span class="tnum">${esc(c.telefono)}</span></span>
            <span class="fwd-check">${on ? ic('check') : ''}</span>
          </button></li>`
        })
        .join('')
    : '<li class="empty">Ningún contacto coincide. Podés escribir el número abajo.</li>'
  syncContactoEnviar()
}

function syncContactoEnviar() {
  const n = contactosElegidos.size + ($('#contactoTel').value.replace(/\D/g, '') ? 1 : 0)
  $('#contactoEnviar').disabled = !n
  $('#contactoEnviar').textContent = n > 1 ? `Enviar ${n} contactos` : 'Enviar'
}

function alternarContacto(id) {
  const c = state.chats.get(id)
  if (!c) return
  if (contactosElegidos.has(id)) contactosElegidos.delete(id)
  else contactosElegidos.set(id, { nombre: rotuloChat(c).titulo, telefono: c.telefono })
  renderContactos()
}

async function enviarContactosElegidos() {
  const contactos = [...contactosElegidos.values()]
  const tel = $('#contactoTel').value.replace(/\D/g, '')
  if (tel) contactos.push({ nombre: $('#contactoNombre').value.trim(), telefono: tel })
  if (!contactos.length || !state.activo) return
  const errEl = $('#contactoErr')
  errEl.hidden = true
  $('#contactoEnviar').disabled = true
  try {
    const r = await api(`/api/chats/${enc(state.activo)}/contacto`, { method: 'POST', json: { contactos, citadoId: state.respondiendo } })
    $('#contactoDlg').close()
    state.respondiendo = null
    renderRespuesta()
    if (r?.enCola) toast('Sin conexión: el contacto quedó en la bandeja de salida y se manda solo cuando vuelva.', 5000)
  } catch (err) {
    errEl.textContent = err.message
    errEl.hidden = false
    syncContactoEnviar()
  }
}

/* Mensaje masivo: un texto a varios chats, de a uno y con pausas. El ritmo lo maneja el servidor (src/masivos.js). */
const masivo = { ids: new Set(), grupos: false, programar: false, ritmo: null, lista: [] }

async function abrirMasivo() {
  try {
    Object.assign(masivo, await api('/api/masivos'))
  } catch (err) {
    return toast(err.message)
  }
  masivo.ids.clear()
  masivo.grupos = false
  masivo.programar = false
  $('#masivoInicio').value = ''
  $('#masivoBuscar').value = ''
  $('#masivoErr').hidden = true
  $('#masivoDlg').showModal()
  renderMasivosActivos()
  renderMasivo()
}

function chatsDelMasivo() {
  const q = $('#masivoBuscar').value.trim().toLowerCase()
  return [...state.chats.values()]
    .filter((c) => !!c.esGrupo === masivo.grupos && (q || !c.archivado))
    .filter((c) => !q || `${c.nombre} ${c.telefono || ''}`.toLowerCase().includes(q))
    .sort(ordenChats)
}

/** Cuándo saldría el último de `n`, con las pausas promedio y el horario del servidor. */
function finMasivo(n, inicio) {
  const r = masivo.ritmo
  const t = new Date(inicio)
  for (let i = 1; ; i++) {
    if (t.getHours() >= r.hasta) {
      t.setDate(t.getDate() + 1)
      t.setHours(r.desde, 0, 0, 0)
    } else if (t.getHours() < r.desde) t.setHours(r.desde, 0, 0, 0)
    if (i >= n) return t
    const [a, b] = i % r.cada ? r.pausaMin : r.descansoMin
    t.setTime(t.getTime() + ((a + b) / 2) * 60_000)
  }
}

const fmtMasivo = (ts) => {
  const d = new Date(ts)
  const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
  const dia = d.toDateString() === new Date().toDateString() ? 'hoy' : `el ${d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'numeric' })}`
  return `${dia} a las ${hora}`
}
const inicioMasivo = () => (masivo.programar && $('#masivoInicio').value ? new Date($('#masivoInicio').value).getTime() : null)

function renderMasivo() {
  const chats = chatsDelMasivo()
  const n = masivo.ids.size
  $('#masivoTipos').innerHTML = `
    <button type="button" class="chip" data-act="masivo-tipo" data-valor="contactos" aria-pressed="${!masivo.grupos}">Contactos</button>
    <button type="button" class="chip" data-act="masivo-tipo" data-valor="grupos" aria-pressed="${masivo.grupos}">Grupos</button>
    <button type="button" class="chip" data-act="masivo-todos" ${chats.length ? '' : 'disabled'}>Elegir todos (${fmtNum(chats.length)})</button>
    ${chats.length > 120 ? '<button type="button" class="chip" data-act="masivo-ultimos" data-valor="120">Últimos 120</button>' : ''}
    ${n ? `<button type="button" class="chip" data-act="masivo-ninguno">Sacar todos (${fmtNum(n)})</button>` : ''}`
  $('#masivoLista').innerHTML = chats.length
    ? chats
        .slice(0, 300)
        .map((c) => {
          const r = rotuloChat(c)
          const on = masivo.ids.has(c.id)
          return `<li><button type="button" class="fwd-fila ${on ? 'on' : ''}" data-masivo-fila="${esc(c.id)}" aria-pressed="${on}">
            ${avatarHtml(c)}
            <span><b>${esc(r.titulo)}</b>${r.sub ? `<span class="tnum">${esc(r.sub)}</span>` : ''}</span>
            <span class="fwd-check">${on ? ic('check') : ''}</span>
          </button></li>`
        })
        .join('') + (chats.length > 300 ? `<li class="empty">Hay ${fmtNum(chats.length - 300)} más: buscalos por nombre o número.</li>` : '')
    : '<li class="empty">Ningún chat coincide.</li>'
  $('#masivoCuando').innerHTML = `
    <button type="button" class="chip" data-act="masivo-cuando" data-valor="ahora" aria-pressed="${!masivo.programar}">Ahora</button>
    <button type="button" class="chip" data-act="masivo-cuando" data-valor="programar" aria-pressed="${masivo.programar}">Elegir día y hora</button>`
  $('#masivoInicio').hidden = !masivo.programar
  $('#masivoInicio').required = masivo.programar
  $('#masivoRitmo').textContent = n
    ? `Salen de a uno, con pausas, de ${masivo.ritmo.desde} a ${masivo.ritmo.hasta} h. El último sale ${fmtMasivo(finMasivo(n, Math.max(inicioMasivo() || 0, Date.now())))}, aproximadamente. Podés cerrar esta ventana: se manda igual.`
    : 'Salen de a uno, con pausas, para cuidar el número.'
  $('#masivoOk').disabled = !n
  $('#masivoOk').textContent = `${masivo.programar ? 'Programar' : 'Enviar'}${n ? ` a ${fmtNum(n)}` : ''}`
}

function renderMasivosActivos() {
  $('#masivoActivos').innerHTML = masivo.lista
    .map((c) => {
      const estado = c.estado === 'listo' ? 'Terminado' : c.estado === 'detenido' ? 'Detenido' : c.inicio > Date.now() ? `Empieza ${fmtMasivo(c.inicio)}` : 'Enviando'
      const texto = c.texto.length > 60 ? `${c.texto.slice(0, 60)}…` : c.texto
      return `<div class="toggle-row"><div>${esc(texto)}<span>${esc(estado)} · ${fmtNum(c.enviados)} de ${fmtNum(c.total)} enviados${c.errores ? ` · ${fmtNum(c.errores)} no salieron` : ''}${c.por ? ` · ${esc(c.por.nombre)}` : ''}${c.motivo ? ` · ${esc(c.motivo)}` : ''}</span></div>
        ${c.estado === 'listo' ? '' : `<button type="button" class="btn ghost" data-act="masivo-cambiar" data-id="${esc(c.id)}" data-valor="${c.estado === 'activo' ? 'detener' : 'seguir'}">${c.estado === 'activo' ? 'Detener' : 'Seguir'}</button>`}</div>`
    })
    .join('')
}

async function programarMasivo() {
  const texto = $('#masivoTexto').value.trim()
  const inicio = inicioMasivo()
  const n = masivo.ids.size
  if (!texto || !n) return
  const otro = masivo.lista.find((c) => c.estado === 'activo')
  const aviso = otro ? `Ojo: ya hay un mensaje masivo en curso${otro.por ? ` de ${otro.por.nombre}` : ''}. Este se suma y puede llegarle a la misma gente.\n\n` : ''
  const ok = await confirmar(`${aviso}${texto}\n\nEmpieza ${inicio ? fmtMasivo(inicio) : 'ahora'} y el último sale ${fmtMasivo(finMasivo(n, Math.max(inicio || 0, Date.now())))}, aproximadamente. Elegí solo gente que ya habló con la concesionaria: si muchos lo marcan como spam, WhatsApp puede bloquear el número.`, { titulo: `¿Mandar este mensaje a ${fmtNum(n)} ${n === 1 ? 'chat' : 'chats'}?`, aceptar: inicio ? 'Programar' : 'Enviar' })
  if (!ok) return
  const errEl = $('#masivoErr')
  errEl.hidden = true
  $('#masivoOk').disabled = true
  try {
    await api('/api/masivos', { method: 'POST', json: { texto, destinos: [...masivo.ids], inicio } })
    masivo.ids.clear()
    $('#masivoTexto').value = ''
    $('#masivoInicio').value = ''
    masivo.programar = false
    $('#masivoDlg').scrollTop = 0
    toast(inicio ? 'Programado. El avance se ve arriba.' : 'Ya empezó a salir. El avance se ve arriba.')
  } catch (err) {
    errEl.textContent = err.message
    errEl.hidden = false
  }
  renderMasivo()
}

/** "Escribirle" desde un contacto recibido: abre (o crea) el chat con ese número. */
async function escribirleA(telefono, texto = '') {
  try {
    const { id } = await api('/api/chats', { method: 'POST', json: { telefono } })
    // El mensaje queda como borrador (sin enviar) y el composer lo toma al abrir el chat.
    if (texto) guardarBorrador(id, texto)
    setView('inbox')
    await abrirChat(id)
    const ta = $('#msgInput')
    if (texto && ta && state.activo === id) {
      ta.value = texto
      autoAlto(ta)
      syncSendBtn()
      ta.focus()
    }
  } catch (err) {
    toast(err.message)
  }
}

/*
 * Catálogo de WhatsApp Business: se elige un auto y le llega como el producto que manda el
 * celular (foto, nombre, descripción y el botón "Ver", con "Enviar mensaje a la empresa").
 */
let productos = null // catálogo de WhatsApp Business
let vehiculosWeb = null // autos de la página
let fuenteCatalogo = 'wa' // 'wa' | 'web'
let marcaCatalogo = ''
const listaCatalogo = () => (fuenteCatalogo === 'web' ? vehiculosWeb : productos)

const precioDe = (p) => {
  if (p.precioTexto) return p.precioTexto
  if (p.precio == null) return ''
  try {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: p.moneda || 'ARS', maximumFractionDigits: 0 }).format(p.precio)
  } catch {
    return `${p.moneda || '$'} ${fmtNum(p.precio)}`
  }
}
const sinTildes = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/* La marca es el comienzo del nombre del producto ("!!! RESERVADA !!! CHEVROLET TRACKER…"). */
const MARCAS_DOBLES = ['ALFA ROMEO', 'ASTON MARTIN', 'GREAT WALL', 'LAND ROVER', 'MERCEDES BENZ', 'ROLLS ROYCE']
const nombreLimpio = (p) => String(p.nombre || '').replace(/!+\s*reservad[ao]\s*!+/i, '').trim().toUpperCase().replace(/\s+/g, ' ')
const marcaDe = (p) => {
  const nombre = nombreLimpio(p).replace(/^[^A-Z0-9]+/, '')
  return MARCAS_DOBLES.find((m) => nombre.startsWith(`${m} `)) || nombre.split(' ')[0] || ''
}
const reservado = (p) => /reservad[ao]/i.test(p.nombre || '')

async function abrirCatalogo(fresco = false) {
  if (!fresco) {
    $('#catalogoBuscar').value = ''
    marcaCatalogo = ''
  }
  if (!$('#catalogoDlg').open) $('#catalogoDlg').showModal()
  const web = fuenteCatalogo === 'web'
  document.querySelectorAll('[data-act="catalogo-fuente"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === fuenteCatalogo)))
  if (listaCatalogo() && !fresco) return renderCatalogo()
  if (!listaCatalogo()) {
    $('#catalogoLista').innerHTML = `<li class="empty">${web ? 'Trayendo los autos de la página…' : 'Trayendo los vehículos del catálogo de WhatsApp Business…'}</li>`
    $('#catalogoFiltros').innerHTML = ''
  }
  try {
    const lista = await api(web ? '/api/vehiculos-web' : `/api/catalogo${fresco ? '?fresco=1' : ''}`)
    if (web) vehiculosWeb = lista
    else productos = lista
    if (fuenteCatalogo === (web ? 'web' : 'wa')) renderCatalogo()
  } catch (err) {
    if (!listaCatalogo()) $('#catalogoLista').innerHTML = `<li class="empty">${esc(err.message)}</li>`
    else toast(err.message)
  }
}

const chipMarca = (id, label, n) =>
  `<button class="chip" type="button" data-act="catalogo-marca" data-valor="${esc(id)}" aria-pressed="${marcaCatalogo === id}">${esc(label)}<em class="tnum">${n}</em></button>`

// Autos de la página: mismo diseño que las tarjetas del sitio (marca en rojo, año en la foto, precio contado).
const cardWeb = (p) => `<li><button class="vehiculo-card web" type="button" data-producto="${esc(p.id)}" title="Mandar este vehículo al chat">
    <span class="vehiculo-foto">${p.imagen ? `<img src="${esc(rutaApi(p.imagen))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ic('store')}<i class="anio">${esc(p.anio)}</i>${p.reservado ? '<em>Reservado</em>' : ''}</span>
    <span class="vehiculo-datos">
      <span class="marca">${esc(p.marca)}</span>
      <b>${esc(p.modelo)}</b>
      <small>${esc([p.km ? `${fmtNum(p.km)} km` : 'Sin uso', p.combustible, p.transmision].filter(Boolean).join(' · '))}</small>
      <span class="precio"><em>Precio contado</em><strong class="tnum">${esc(p.precioTexto || 'Consultar')}</strong></span>
    </span>
    <span class="vehiculo-enviar">${ic('send')}Enviar</span>
  </button></li>`

const cardProducto = (p) => p.marca ? cardWeb(p) : `<li><button class="vehiculo-card" type="button" data-producto="${esc(p.id)}" title="Mandar este vehículo al chat">
    <span class="vehiculo-foto">${p.imagen ? `<img src="${esc(p.imagen)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ic('store')}${reservado(p) ? '<em>Reservado</em>' : ''}</span>
    <span class="vehiculo-datos">
      <b>${esc(nombreLimpio(p))}</b>
      ${p.descripcion ? `<small>${esc(p.descripcion.split('\n')[0])}</small>` : ''}
      ${precioDe(p) ? `<strong class="tnum">${esc(precioDe(p))}</strong>` : ''}
    </span>
    <span class="vehiculo-enviar">${ic('send')}Enviar</span>
  </button></li>`

function renderCatalogo() {
  const todos = listaCatalogo() || []
  // Cada palabra buscada tiene que estar (en cualquier orden): "tracker 2023", "cronos drive".
  const palabras = sinTildes($('#catalogoBuscar').value).split(/\s+/).filter(Boolean)
  const marcas = new Map()
  for (const p of todos) if (marcaDe(p)) marcas.set(marcaDe(p), (marcas.get(marcaDe(p)) || 0) + 1)
  if (!marcas.has(marcaCatalogo)) marcaCatalogo = ''
  $('#catalogoFiltros').innerHTML =
    marcas.size > 1
      ? `<div class="chips catalogo-marcas">${chipMarca('', 'Todas las marcas', todos.length)}${[...marcas]
          .sort(([a], [b]) => a.localeCompare(b, 'es'))
          .map(([m, n]) => chipMarca(m, m, n))
          .join('')}</div>`
      : ''
  const lista = todos.filter((p) => {
    if (marcaCatalogo && marcaDe(p) !== marcaCatalogo) return false
    const texto = sinTildes(`${p.nombre} ${p.descripcion} ${p.retailerId || ''}`)
    return palabras.every((w) => texto.includes(w))
  })
  $('#catalogoLista').innerHTML = lista.length
    ? lista.map(cardProducto).join('')
    : `<li class="empty">${todos.length ? 'Ningún vehículo coincide.' : fuenteCatalogo === 'web' ? 'No hay autos publicados en la página.' : 'El catálogo de WhatsApp Business está vacío.'}</li>`
}

async function mandarProducto(boton) {
  if (!state.activo) return
  boton.disabled = true
  try {
    const r = await api(`/api/chats/${enc(state.activo)}/${fuenteCatalogo === 'web' ? 'vehiculo-web' : 'producto'}`, { method: 'POST', json: { id: boton.dataset.producto } })
    $('#catalogoDlg').close()
    if (r?.enCola) toast('Sin conexión: quedó en la bandeja de salida y se manda solo cuando vuelva.', 5000)
    else toast('Vehículo enviado.')
  } catch (err) {
    toast(err.message)
  } finally {
    boton.disabled = false
  }
}

/* Respuestas rápidas: las del celular. Se usan con "/" en el cuadro de texto. */
let respuestas = null

async function cargarRespuestas() {
  if (respuestas) return respuestas
  try {
    respuestas = await api('/api/respuestas')
  } catch {
    respuestas = []
  }
  return respuestas
}

async function abrirRespuestas() {
  $('#respuestasBuscar').value = ''
  mostrarFormRespuesta(null)
  $('#respuestasDlg').showModal()
  await cargarRespuestas()
  renderRespuestas()
}

function renderRespuestas() {
  const q = $('#respuestasBuscar').value.trim().toLowerCase()
  const lista = (respuestas || []).filter((r) => !q || `${r.atajo} ${r.texto}`.toLowerCase().includes(q))
  $('#respuestasLista').innerHTML = lista.length
    ? lista
        .map((r) => `<li class="respuesta-fila">
            <button class="respuesta-usar" data-rapida="${esc(r.id)}" title="Usar en el chat"><b>/${esc(r.atajo)}</b><span>${esc(r.texto)}</span></button>
            <button class="icon-btn" data-rapida-editar="${esc(r.id)}" aria-label="Editar /${esc(r.atajo)}" title="Editar">${ic('edit')}</button>
            <button class="icon-btn peligro" data-rapida-borrar="${esc(r.id)}" aria-label="Borrar /${esc(r.atajo)}" title="Borrar">${ic('x')}</button>
          </li>`)
        .join('')
    : `<li class="empty">${respuestas?.length ? 'Ninguna coincide.' : 'Todavía no hay respuestas rápidas. Creá una con "Nueva" o traé las del celular.'}</li>`
}

function mostrarFormRespuesta(r) {
  const form = $('#respuestaForm')
  const abierto = r !== null
  form.hidden = !abierto
  $('#respuestasPie').hidden = abierto
  $('#respuestasLista').hidden = abierto
  $('#respuestasBuscar').hidden = abierto
  $('#respuestaErr').hidden = true
  form.dataset.id = r?.id || ''
  $('#respuestaAtajo').value = r?.atajo || ''
  $('#respuestaTexto').value = r?.texto || ''
  if (abierto) $('#respuestaAtajo').focus()
}

async function guardarRespuesta() {
  const form = $('#respuestaForm')
  const errEl = $('#respuestaErr')
  errEl.hidden = true
  $('#respuestaGuardar').disabled = true
  try {
    await api('/api/respuestas', { method: 'POST', json: { id: form.dataset.id || undefined, atajo: $('#respuestaAtajo').value, texto: $('#respuestaTexto').value } })
    respuestas = null
    await cargarRespuestas()
    mostrarFormRespuesta(null)
    renderRespuestas()
  } catch (err) {
    errEl.textContent = err.message
    errEl.hidden = false
  } finally {
    $('#respuestaGuardar').disabled = false
  }
}

async function borrarRespuesta(id) {
  const r = respuestas?.find((x) => x.id === id)
  if (!r) return
  if (!(await confirmar('También se borra del celular.', { titulo: `¿Borrar la respuesta /${r.atajo}?`, aceptar: 'Borrar' }))) return
  try {
    await api(`/api/respuestas/${enc(id)}`, { method: 'DELETE' })
    respuestas = respuestas.filter((x) => x.id !== id)
    renderRespuestas()
  } catch (err) {
    toast(err.message)
  }
}

async function traerRespuestas(boton) {
  boton.disabled = true
  try {
    respuestas = await api('/api/respuestas/traer', { method: 'POST' })
    renderRespuestas()
    toast(`Listo: ${fmtNum(respuestas.length)} ${respuestas.length === 1 ? 'respuesta' : 'respuestas'} del celular.`)
  } catch (err) {
    toast(err.message)
  } finally {
    boton.disabled = false
  }
}

/** Pone el texto de la respuesta en el cuadro, donde estaba el cursor (se puede retocar antes de mandar). */
function usarRespuesta(id) {
  const r = respuestas?.find((x) => x.id === id)
  const ta = $('#msgInput')
  if (!r || !ta) return
  const antes = ta.value.slice(0, ta.selectionStart)
  const despues = ta.value.slice(ta.selectionStart)
  ta.value = antes + r.texto + despues
  ta.selectionStart = ta.selectionEnd = (antes + r.texto).length
  cerrarMenusChat()
  if ($('#respuestasDlg').open) $('#respuestasDlg').close()
  autoAlto(ta)
  guardarBorrador(state.activo, ta.value)
  syncSendBtn()
  ta.focus()
}

/*
 * Botones del chat: respuestas rápidas (la lista del celular: se elige una y queda en el
 * cuadro para mandarla) y catálogo (se manda con un toque).
 */
function cerrarMenusChat() {
  for (const sel of ['#menuRapidas', '#menuCatalogo']) {
    const m = $(sel)
    if (m && !m.hidden) m.hidden = true
  }
  for (const act of ['btn-rapidas', 'btn-catalogo']) $(`[data-act="${act}"]`)?.setAttribute('aria-expanded', 'false')
}

function mostrarMenuChat(menu, boton) {
  const abierto = !menu.hidden
  cerrarMenusChat()
  cerrarAdjuntar()
  if (abierto) return
  menu.hidden = false
  ubicarMenu(menu, boton.getBoundingClientRect(), false)
  anclarSobreBarra(menu, boton)
  boton.setAttribute('aria-expanded', 'true')
}

async function abrirMenuRapidas(boton) {
  const menu = $('#menuRapidas')
  const lista = await cargarRespuestas()
  menu.innerHTML = `
    <div class="menu-titulo">Respuestas rápidas</div>
    <div class="menu-lista">${
      lista.length
        ? lista.map((r) => `<button class="item rapida-item" role="menuitem" data-rapida="${esc(r.id)}"><b>/${esc(r.atajo)}</b><span>${esc(r.texto)}</span></button>`).join('')
        : `<p class="menu-vacio">No hay respuestas rápidas. Se crean en el celular (WhatsApp Business)${puede.linea() ? ' o con "Administrar respuestas"' : ''}.</p>`
    }</div>
    ${puede.linea() ? `<button class="item menu-pie" role="menuitem" data-act="adj-respuestas">${ic('edit')}Administrar respuestas</button>` : ''}`
  mostrarMenuChat(menu, boton)
}

function abrirMenuCatalogo(boton) {
  $('#menuCatalogo').innerHTML = `
    <div class="menu-titulo">Mandar el catálogo</div>
    <button class="item catalogo-item" role="menuitem" data-act="adj-catalogo">${ic('search')}<span><b>Un vehículo</b><small>Le llega como en WhatsApp Business: foto, descripción y el botón Ver</small></span></button>
    <button class="item catalogo-item" role="menuitem" data-catalogo-enviar="web-usados">${ic('store')}<span><b>Usados de la página</b><small>Enlace a /catalogo</small></span></button>
    <button class="item catalogo-item" role="menuitem" data-catalogo-enviar="web-0km">${ic('store')}<span><b>0 km de la página</b><small>Enlace a /catalogo-0km</small></span></button>`
  mostrarMenuChat($('#menuCatalogo'), boton)
}

/** Un toque: manda el catálogo elegido al chat abierto. */
async function enviarCatalogoRapido(cual) {
  const chat = state.activo
  cerrarMenusChat()
  if (!chat) return
  try {
    const r = await api(`/api/chats/${enc(chat)}/catalogo-web`, { method: 'POST', json: { cual: cual === 'web-0km' ? '0km' : 'usados' } })
    toast(r?.enCola ? 'Sin conexión: el catálogo quedó en la bandeja de salida.' : 'Catálogo enviado.')
  } catch (err) {
    toast(err.message)
  }
}

/* ---------------- Menciones (@) en grupos ---------------- */

// Integrantes del grupo abierto ({ jid, telefono, nombre }) y los mencionados del borrador.
let integrantesChat = { chat: null, lista: [] }
const mencionesBorrador = new Map() // jid → nombre

async function cargarIntegrantes(chat) {
  if (integrantesChat.chat === chat) return integrantesChat.lista
  const lista = await api(`/api/chats/${enc(chat)}/integrantes`).catch(() => [])
  integrantesChat = { chat, lista }
  state.nombresIntegrantes = new Map(lista.map((p) => [p.jid, p.nombre]))
  return lista
}

/** Con "@algo" justo antes del cursor, en un grupo, muestra a quién mencionar. */
async function revisarMencion() {
  const ta = $('#msgInput')
  const panel = $('#mencionPanel')
  if (!ta || !panel) return
  const antes = ta.value.slice(0, ta.selectionStart)
  const m = /(^|\s)@([^\s@]{0,30})$/.exec(antes)
  if (!esGrupoActivo() || !m) {
    panel.hidden = true
    return
  }
  const chat = state.activo
  const lista = await cargarIntegrantes(chat)
  if (state.activo !== chat) return
  const q = m[2].toLowerCase()
  const opciones = lista.filter((p) => !q || p.nombre.toLowerCase().includes(q) || (p.telefono || '').includes(q)).slice(0, 8)
  if (!opciones.length) {
    panel.hidden = true
    return
  }
  panel.innerHTML = opciones
    .map((p) => `<button type="button" role="option" data-mencion="${esc(p.jid)}" data-nombre="${esc(p.nombre)}">${ic('user')}<span>${esc(p.nombre)}</span>${p.telefono && p.telefono !== p.nombre ? `<small class="tnum">${esc(p.telefono)}</small>` : ''}</button>`)
    .join('')
  panel.hidden = false
}

/** Cambia el "@algo" que se está escribiendo por "@número" y lo anota como mención. */
function ponerMencion(jid, nombre) {
  const ta = $('#msgInput')
  if (!ta) return
  const antes = ta.value.slice(0, ta.selectionStart)
  const despues = ta.value.slice(ta.selectionStart)
  const numero = jid.split('@')[0]
  const nuevoAntes = antes.replace(/@([^\s@]{0,30})$/, `@${numero} `)
  ta.value = nuevoAntes + despues
  ta.selectionStart = ta.selectionEnd = nuevoAntes.length
  mencionesBorrador.set(jid, nombre)
  $('#mencionPanel').hidden = true
  ta.focus()
  syncSendBtn()
}

function syncSendBtn() {
  const btn = $('#sendBtn')
  const input = $('#msgInput')
  if (!btn || !input) return
  const hayTexto = input.value.trim().length > 0
  btn.classList.toggle('rec', !hayTexto)
  btn.dataset.act = hayTexto ? 'enviar' : 'grabar'
  btn.setAttribute('aria-label', hayTexto ? 'Enviar mensaje' : 'Grabar nota de voz')
  btn.innerHTML = ic(hayTexto ? 'send' : 'mic')
}

async function enviarTexto() {
  const input = $('#msgInput')
  const texto = input?.value.trim()
  const chat = state.activo
  if (!texto || !chat) return
  const citadoId = state.respondiendo
  input.value = ''
  autoAlto(input)
  guardarBorrador(chat, '')
  syncSendBtn()
  state.respondiendo = null
  renderRespuesta()
  state.sinLeerDesde = null
  $('#msgList .sin-leer')?.remove()
  // Solo las menciones que siguen en el texto (se pudieron borrar después de elegirlas).
  const menciones = [...mencionesBorrador.keys()].filter((jid) => texto.includes(`@${jid.split('@')[0]}`))
  mencionesBorrador.clear()
  if ($('#mencionPanel')) $('#mencionPanel').hidden = true
  try {
    const r = await api(`/api/chats/${enc(chat)}/texto`, { method: 'POST', json: { texto, citadoId, menciones } })
    if (r?.enCola) toast('Sin conexión: el mensaje quedó en la bandeja de salida y se manda solo cuando vuelva.', 5000)
  } catch (err) {
    if (state.activo === chat) {
      input.value = texto
      autoAlto(input)
      guardarBorrador(chat, texto)
      syncSendBtn()
      state.respondiendo = citadoId
      renderRespuesta()
    }
    toast(err.message)
  }
}

async function enviarArchivo(file) {
  if (!file || !state.activo) return
  if (file.size > limiteSubidaMb() * 1024 * 1024) {
    // Más grande que lo que deja pasar el túnel: se manda desde el celular de la línea.
    const porTunel = limiteSubidaMb() < limiteMb()
    return toast(`El archivo supera ${textoMb(limiteSubidaMb())}${porTunel ? ', lo máximo que se puede mandar desde el CRM. Mandalo desde el celular de la línea (WhatsApp acepta hasta 2 GB).' : '.'}`, 7000)
  }
  const input = $('#msgInput')
  const texto = input?.value.trim() || ''
  const params = new URLSearchParams({ nombre: file.name })
  if (texto) params.set('texto', texto)
  toast(`Enviando ${file.name}…`, 60000)
  try {
    const r = await api(`/api/chats/${enc(state.activo)}/archivo?${params}`, {
      method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' },
    })
    if (input) {
      input.value = ''
      autoAlto(input)
      guardarBorrador(state.activo, '')
      syncSendBtn()
    }
    toast(r?.enCola ? 'Sin conexión: el archivo quedó en la bandeja de salida y se manda solo cuando vuelva.' : 'Archivo enviado.', r?.enCola ? 5000 : 3200)
  } catch (err) {
    toast(`No se pudo enviar: ${err.message}`)
  }
}

async function empezarGrabacion() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Este navegador no permite grabar audio.')
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    return toast('Sin permiso para usar el micrófono. Habilitalo desde el candado de la barra de direcciones.')
  }
  const tipo = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
  const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined)
  const g = { rec, stream, partes: [], chat: state.activo, inicio: Date.now(), fin: 0, enviar: false }
  rec.ondataavailable = (e) => e.data.size && g.partes.push(e.data)
  rec.onstop = async () => {
    clearInterval(g.timer)
    stream.getTracks().forEach((t) => t.stop())
    state.grabacion = null
    renderComposer()
    if (!g.enviar) return
    const segundos = Math.round((g.fin - g.inicio) / 1000)
    const blob = new Blob(g.partes, { type: rec.mimeType || 'audio/webm' })
    if (segundos < 1 || blob.size < 1000) return toast('La grabación es demasiado corta.')
    toast('Enviando nota de voz…', 60000)
    try {
      const r = await api(`/api/chats/${enc(g.chat)}/nota-voz?segundos=${segundos}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } })
      toast(r?.enCola ? 'Sin conexión: la nota de voz quedó en la bandeja de salida y se manda sola cuando vuelva.' : 'Nota de voz enviada.', r?.enCola ? 5000 : 3200)
    } catch (err) {
      toast(`No se pudo enviar: ${err.message}`)
    }
  }
  g.timer = setInterval(() => {
    const t = $('#recT')
    if (t) t.textContent = fmtDur((Date.now() - g.inicio) / 1000)
  }, 250)
  state.grabacion = g
  rec.start(250)
  renderComposer()
}

function terminarGrabacion(enviar) {
  const g = state.grabacion
  if (!g) return
  g.enviar = enviar
  g.fin = Date.now()
  g.rec.stop()
}

/* ---------------- Conexión ---------------- */

const TEXTO_CONEXION = {
  iniciando: ['info', 'Iniciando el servicio…'],
  conectando: ['wait', 'Conectando con WhatsApp…'],
  qr: ['off', 'Esperando que escanees el código'],
  conectado: ['', 'Conectada · recibiendo y enviando mensajes'],
  desconectado: ['off', 'Desconectada'],
  servicio: ['off', 'Servidor sin conexión'],
  nube: ['wait', 'Solo lectura · servidor apagado'],
}

let actualizando = false
const puedeActualizar = () => puede.escribir() && state.conn.conexion === 'conectado'

/**
 * El botón de actualizar: trae del celular los chats (archivados, fijados, silenciados) y
 * los grupos en los que está la línea, todo de una vez.
 */
async function actualizarTodo() {
  if (actualizando || !puedeActualizar()) return
  actualizando = true
  renderPill()
  toast('Trayendo chats y grupos de WhatsApp…', 120000)
  try {
    const chats = await api('/api/sincronizar-chats', { method: 'POST' })
    const grupos = await api('/api/sincronizar-grupos', { method: 'POST' })
    toast(`Listo: ${chats.archivados} archivados, ${chats.fijados} fijados y ${grupos.grupos} grupos${grupos.nuevos ? ` (${grupos.nuevos} nuevos)` : ''}.`, 5000)
    sincronizar()
  } catch (err) {
    toast(err.message)
  } finally {
    actualizando = false
    renderPill()
  }
}

function renderPill() {
  const { conexion, yo } = state.conn
  const [cls, texto] = TEXTO_CONEXION[conexion] || TEXTO_CONEXION.iniciando
  const etiqueta = conexion === 'conectado' ? `Conectada · ${yo?.telefono || ''}` : conexion === 'qr' ? 'Sin vincular' : texto
  $('#linePill').innerHTML = `<span class="dot ${cls}"></span><span class="tnum">${esc(etiqueta)}</span>`
  const btn = $('#btnActualizar')
  btn.hidden = !puede.escribir()
  btn.disabled = actualizando || !puedeActualizar()
  btn.classList.toggle('girando', actualizando)
  // Embebido, el encabezado lo dibuja el CRM con estos datos.
  avisarAlCrm({
    tipo: 'nf-wa:estado',
    conexion,
    clase: cls,
    texto: conexion === 'conectado' ? 'Conectada' : etiqueta,
    telefono: conexion === 'conectado' ? yo?.telefono || null : null,
    vista: state.view,
    hayLinea: hayLinea(),
    puedeActualizar: puede.escribir(),
    actualizarHabilitado: puedeActualizar(),
    // Descargar el respaldo: cualquiera que entra. Cargar uno: solo los que manejan la línea.
    // Las dos, con el servidor andando.
    puedeRespaldar: !NUBE && !['servicio', 'nube'].includes(conexion),
    puedeHistorial: puede.linea() && !NUBE && !['servicio', 'nube'].includes(conexion),
    actualizando,
  })

  const banner = $('#banner')
  clearTimeout(renderPill.timer)
  if (conexion === 'conectado' || state.view === 'connect') {
    banner.hidden = true
    renderPill.desde = 0
    return
  }
  // Celular: al abrir (y en cortes cortos) no hay cartel rojo: del cargador se pasa a los chats,
  // como la app. Si el problema sigue más de 10 s, recién ahí se avisa.
  if (matchMedia('(max-width: 720px)').matches && ['iniciando', 'conectando', 'servicio'].includes(conexion)) {
    renderPill.desde ||= Date.now()
    const falta = 10000 - (Date.now() - renderPill.desde)
    if (falta > 0) {
      banner.hidden = true
      renderPill.timer = setTimeout(renderPill, falta)
      return
    }
  } else renderPill.desde = 0
  let mensaje
  if (conexion === 'nube' && state.conn.motivoOcultos === 'sinLinea') mensaje = '<b>Sin línea asignada.</b> Este CRM todavía no tiene un WhatsApp: se asigna solo la primera vez que se enciende su servidor.'
  else if (conexion === 'nube' && state.conn.chatsOcultos) mensaje = '<b>Chats ocultos.</b> La PC servidor del WhatsApp está apagada y los chats no se pueden ver hasta que vuelva.'
  else if (conexion === 'nube' && state.conn.errorNube) mensaje = `<b>No se pudieron leer los chats guardados.</b> ${esc(state.conn.errorNube)} Probá de nuevo en un rato o avisale a quien administra el sistema.`
  else if (conexion === 'nube') mensaje = '<b>Modo lectura.</b> La PC servidor del WhatsApp está apagada: ves los chats y mensajes guardados y podés bajar los archivos que ya estaban descargados. Para escribir tiene que estar encendida; se conecta sola cuando vuelva.'
  else if (conexion === 'servicio') mensaje = '<b>El servidor de WhatsApp no responde.</b> La PC servidor está apagada o la app cerrada. Los chats vuelven solos cuando se reconecte.'
  else if (conexion === 'qr') mensaje = 'La línea no está vinculada: podés ver los chats guardados, pero no enviar.'
  else mensaje = `${esc(texto)} Mientras tanto podés ver los chats guardados.`
  banner.innerHTML = `<span>${mensaje}</span>${conexion === 'servicio' || conexion === 'nube' ? '' : '<button class="btn ghost" data-view="connect">Ir a Conexión</button>'}`
  banner.hidden = false
}

function renderConexion() {
  const { conexion, qr, yo, intentos, numeroLinea, rechazo } = state.conn
  const [cls, texto] = TEXTO_CONEXION[conexion] || TEXTO_CONEXION.iniciando
  // Reconectar y desvincular son de quien maneja la línea (WHATSAPP_ROLES_LINEA).
  const acciones = !puede.linea()
    ? ''
    : conexion === 'conectado'
      ? `<button class="btn ghost" data-act="reconectar">${ic('refresh')}Reconectar</button><button class="btn ghost" data-act="desvincular">${ic('unlink')}Desvincular</button>`
      : conexion === 'desconectado' ? `<button class="btn primary" data-act="reconectar">${ic('refresh')}Reconectar</button>` : ''

  $('#lineaCard').innerHTML = `
    <h2>Línea de WhatsApp</h2>
    <p class="card-sub">El número de la concesionaria. Se vincula una sola vez y lo usan todos.</p>
    <div class="status-row">
      <span class="avatar">${ic('phone')}</span>
      <div>
        <div class="phone tnum">${esc(conexion === 'conectado' || conexion === 'nube' ? yo?.telefono || yo?.id : 'Sin vincular')}</div>
        <div class="state"><span class="dot ${cls}"></span>${esc(texto)}${conexion === 'conectando' && intentos ? ` · intento ${intentos}` : ''}</div>
      </div>
      <div class="actions">${acciones}</div>
    </div>
    ${conexion === 'conectado' && yo?.nombre ? `<p class="path">Nombre de la cuenta: ${esc(yo.nombre)}</p>` : ''}`

  let cuerpo
  if (conexion === 'conectado') {
    cuerpo = `<div class="conn-ok">${ic('circle-check')}<div>La línea está vinculada.</div></div>`
  } else if (conexion === 'qr' && !puede.linea()) {
    cuerpo = `<div class="conn-ok">${ic('clock')}<div>La línea no está vinculada. Pedile a un administrador que la vincule desde su usuario.</div></div>`
  } else if (conexion === 'qr' && !qr) {
    cuerpo = `<div class="conn-ok">${ic('clock')}<div>Generando el código…</div></div>`
  } else if (conexion === 'qr') {
    const aviso = rechazo && Date.now() - rechazo.ts < 10 * 60 * 1000
      ? `<div class="conn-error">${ic('unlink')}<div>Se escaneó con <b class="tnum">${esc(rechazo.telefono)}</b>, que no es el número de la concesionaria. No se vinculó.</div></div>`
      : ''
    cuerpo = `${aviso}
      <div class="qr-wrap">
        <div class="qr"><img class="qr-img" src="${qr}" alt="Código QR para vincular WhatsApp"></div>
        <div class="stack">
          <ol class="steps">
            <li>Abrí <b>WhatsApp</b> en el celular ${numeroLinea ? `de la concesionaria (<b class="tnum">${esc(numeroLinea)}</b>)` : 'de la concesionaria'}.</li>
            <li>Tocá <b>⋮</b> (Android) o <b>Configuración</b> (iPhone) y entrá a <b>Dispositivos vinculados</b>.</li>
            <li>Tocá <b>Vincular un dispositivo</b> y escaneá este código.</li>
          </ol>
          <p class="timer">El código se renueva solo cada unos segundos.${numeroLinea ? ' Con otro número no se vincula.' : ''}</p>
        </div>
      </div>`
  } else if (conexion === 'nube' && state.conn.motivoOcultos === 'sinLinea') {
    cuerpo = `<div class="conn-ok">${ic('clock')}<div>Este CRM todavía no tiene una línea de WhatsApp asignada. Se asigna sola cuando se enciende por primera vez su servidor (la app con este CRM configurado).</div></div>`
  } else if (conexion === 'nube') {
    // Leyendo de la base con la PC servidor apagada: la línea sigue vinculada.
    cuerpo = `<div class="conn-ok">${ic('clock')}<div>La PC servidor está apagada o la app cerrada. La línea sigue vinculada: cuando el servidor vuelva se conecta solo y se puede volver a escribir. ${state.conn.chatsOcultos ? 'Mientras tanto los chats están ocultos.' : 'Mientras tanto se ven los chats guardados.'}</div></div>`
  } else {
    cuerpo = `<div class="conn-ok">${ic('clock')}<div>${esc(texto)}</div></div>`
  }
  $('#vincularCard').innerHTML = `<h2>Vincular WhatsApp</h2>${cuerpo}`
}

const NIVEL_LOG = { ok: ['', 'Listo'], info: ['info', 'Info'], aviso: ['wait', 'Aviso'], error: ['off', 'Error'] }
const esProblema = (l) => l.nivel === 'aviso' || l.nivel === 'error'

/** Actividad del servidor (solo administradores): por día, con hora, tipo, qué pasó y quién. */
function renderLog() {
  if (!puede.registro()) return
  const filtro = state.logFiltro || 'todo'
  const problemas = state.logs.filter(esProblema).length
  $('#logFiltros').innerHTML = [['todo', 'Todo', state.logs.length], ['problemas', 'Avisos y errores', problemas]]
    .map(([id, label, n]) => `<button class="chip" data-act="log-filtro" data-valor="${id}" aria-pressed="${filtro === id}">${label}<em class="tnum">${n}</em></button>`)
    .join('')
  const logs = (filtro === 'todo' ? state.logs : state.logs.filter(esProblema)).slice(0, 200)
  if (!logs.length) {
    $('#logList').innerHTML = `<p class="log-vacio">${filtro === 'todo' ? 'Sin actividad todavía.' : 'Sin avisos ni errores: todo en orden.'}</p>`
    return
  }
  const filas = ['<div class="log-fila log-cabeza"><span>Hora</span><span>Tipo</span><span>Qué pasó</span><span>Quién</span></div>']
  let dia = null
  let explicado = null
  for (const l of logs) {
    const d = new Date(l.ts)
    const esteDia = diaDe(l.ts / 1000)
    if (esteDia !== dia) {
      dia = esteDia
      filas.push(`<div class="log-dia">${esc(dia)}</div>`)
    }
    const [cls, nivel] = NIVEL_LOG[l.nivel] || NIVEL_LOG.info
    // Qué significa y qué hacer: en los avisos y errores, una sola vez si se repite el mismo seguido.
    const explicar = esProblema(l) && l.que && l.que !== explicado
    explicado = l.que
    filas.push(`<div class="log-fila ${esc(l.nivel)}">
      <time class="tnum">${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}</time>
      <span class="log-nivel"><span class="dot ${cls}"></span>${nivel}</span>
      <div class="log-texto">${esc(l.texto)}${l.origen || l.detalle ? `<small>${esc([l.origen, l.detalle].filter(Boolean).join(' · '))}</small>` : ''}${explicar ? `<small class="log-ayuda"><b>Qué pasó:</b> ${esc(l.que)}<br><b>Qué hacer:</b> ${esc(l.hacer)}</small>` : ''}</div>
      <span class="log-quien">${esc(l.quien || 'Servidor')}</span>
    </div>`)
  }
  $('#logList').innerHTML = filas.join('')
}

function renderPrefs() {
  $$('[data-pref]').forEach((b) => b.setAttribute('aria-checked', String(!!state.config[b.dataset.pref])))
}

function onEstado(nuevo) {
  const antes = state.conn
  const habiaLinea = !!antes.yo
  state.conn = nuevo
  // Sin servidor no se puede leer ni mandar nada: se vuelve a la bandeja, se cierra el chat
  // y la lista queda bloqueada hasta que vuelva (ver servidorCaido / .sin-servidor).
  const caido = nuevo.conexion === 'servicio' || nuevo.conexion === 'nube'
  // Servidor apagado con los chats ocultos: Bandeja muestra solo el aviso (Conexión igual).
  document.documentElement.classList.toggle('chats-ocultos', !!nuevo.chatsOcultos)
  $('#avisoOcultos').hidden = !nuevo.chatsOcultos
  if (nuevo.chatsOcultos) {
    const sinLinea = nuevo.motivoOcultos === 'sinLinea'
    $('#avisoOcultosTitulo').textContent = sinLinea ? 'Este CRM no tiene una línea asignada' : 'Los chats están ocultos'
    $('#avisoOcultosTxt').textContent = sinLinea
      ? 'Todavía no se encendió el servidor de WhatsApp de este CRM. Cuando arranque por primera vez queda asignada su línea y se ven sus chats; los de otras líneas no se muestran acá.'
      : nuevo.motivoOcultos === 'apagado'
        ? 'El servidor de WhatsApp está apagado y al apagarlo se ocultaron los chats. Se vuelven a ver cuando la PC servidor esté encendida.'
        : 'El servidor de WhatsApp está apagado y un administrador ocultó los chats. Se ven solo con la PC servidor encendida.'
  }
  document.documentElement.classList.toggle('sin-servidor', caido)
  // En modo lectura (nube) no se "perdió" nada: se entró así a propósito.
  if (nuevo.conexion === 'servicio' && antes.conexion !== 'servicio') servidorCaido()
  // Volvió el servidor: se va el "Solo lectura" del chat abierto.
  if (!caido && ['servicio', 'nube'].includes(antes.conexion) && state.activo) renderHead()
  renderPill()

  if (habiaLinea && !nuevo.yo) {
    // Se desvinculó: lo que quedaba en pantalla es de una sesión que ya no existe.
    olvidarBandeja()
    setView('connect')
    toast('Se desvinculó la línea. Escaneá el QR para volver a usar el panel.', 6000)
    return
  }
  if (!habiaLinea && nuevo.yo) {
    // Recién vinculada: se entra a la bandeja, que es a lo que se vino.
    sincronizar()
    setView('inbox')
    return
  }

  if (state.view === 'connect') {
    const img = $('.qr-img')
    if (antes.conexion === 'qr' && nuevo.conexion === 'qr' && img && nuevo.qr) img.src = nuevo.qr
    else renderConexion()
  }
  $('#tabInbox').disabled = !hayLinea()
  actualizarComposer()
}

/**
 * El servidor dejó de responder: queda todo en solo lectura. El chat abierto sigue a la
 * vista y se pueden abrir otros para leer lo que ya estaba cargado; escribir y cambiar
 * cosas vuelve solo cuando se reconecte.
 */
function servidorCaido() {
  if (state.activo) guardarLeido(state.activo)
  if (state.view !== 'inbox' && hayLinea()) setView('inbox')
  if (state.activo) renderHead()
  toast('Se perdió la conexión con el servidor de WhatsApp. Podés seguir leyendo; escribir vuelve solo cuando se reconecte.', 6000)
}

/** Sale del chat abierto y vuelve a la pantalla de bienvenida, como Esc en WhatsApp Web. */
/*
 * Atrás del celular (gesto de iPhone o botón de Android): con un chat o los archivados abiertos,
 * vuelve a la lista de chats en vez de salir del WhatsApp. Cada pantalla deja una entrada en el
 * historial y "atrás" la saca. Solo en pantallas de celular: en la PC queda como siempre.
 */
const esPantallaCelular = () => window.matchMedia('(max-width: 720px)').matches
function marcarEnHistorial(marca) {
  // iPhone: sin entradas en el historial. Con entradas, el gesto de volver del sistema muestra
  // una foto vieja de la pantalla y después la real (parpadeo). Ahí se vuelve con el gesto
  // propio de abajo (deslizar desde el borde izquierdo), como WhatsApp.
  if (!esPantallaCelular() || SISTEMA === 'ios') return
  const actual = history.state || {}
  const nuevo = { ...actual, ...marca }
  // Ya estaba (abrió otro chat desde un chat): se reemplaza, así "atrás" va directo a la lista.
  if (Object.keys(marca).every((k) => actual[k])) history.replaceState(nuevo, '')
  else history.pushState(nuevo, '')
}
/*
 * Volver con el gesto del sistema (deslizar desde el borde en iPhone o Android): el sistema
 * ya mostró su propia animación de "atrás". Si encima se anima el chat saliendo, se ve dos
 * veces y parpadea. En ese caso se cierra sin animar. El botón de Android sí se anima.
 */
let toqueBorde = 0
let inicioBorde = null
document.addEventListener('touchstart', (e) => {
  const x = e.touches[0]?.clientX ?? 99
  inicioBorde = x < 28 || x > innerWidth - 28 ? x : null
}, { passive: true, capture: true })
// Solo cuenta si el dedo se desliza desde el borde: tocar la flecha "‹" (que está pegada al
// borde) no es el gesto, y ahí sí se anima.
document.addEventListener('touchmove', (e) => {
  if (inicioBorde !== null && Math.abs((e.touches[0]?.clientX ?? inicioBorde) - inicioBorde) > 12) toqueBorde = Date.now()
}, { passive: true, capture: true })
if ('scrollRestoration' in history) history.scrollRestoration = 'manual' // que "atrás" no mueva la pantalla

/*
 * Pantalla táctil: sin :hover. El iPhone lo deja "pegado" en lo último que pasó bajo el dedo
 * y al volver se veían chats o botones marcados al azar. Se sacan de las hojas de estilo
 * (la respuesta al toque la dan .pulsada y :active).
 */
if (matchMedia('(hover: none)').matches) {
  const sinHover = (grupo) => {
    let reglas
    try {
      reglas = grupo.cssRules
    } catch {
      return // hoja de otro origen
    }
    for (let i = reglas.length - 1; i >= 0; i--) {
      const r = reglas[i]
      if (!r.selectorText) {
        if (r.cssRules) sinHover(r)
        continue
      }
      if (!r.selectorText.includes(':hover')) continue
      const quedan = r.selectorText.split(',').filter((s) => !s.includes(':hover'))
      if (quedan.length) r.selectorText = quedan.join(',')
      if (r.selectorText.includes(':hover')) grupo.deleteRule(i)
    }
  }
  for (const hoja of document.styleSheets) sinHover(hoja)
}
window.addEventListener('popstate', (e) => {
  if (e.hasUAVisualTransition || Date.now() - toqueBorde < 1500) {
    const raiz = document.documentElement
    raiz.classList.add('sin-anim')
    requestAnimationFrame(() => requestAnimationFrame(() => raiz.classList.remove('sin-anim')))
  }
  if (!$('#lightbox').hidden && !e.state?.nfVisor) ocultarVisor()
  if (!$('#infoPane').hidden && info.vista === 'media' && e.state?.nfInfo && !e.state?.nfGaleria) volverDeGaleria()
  if (!$('#infoPane').hidden && !e.state?.nfInfo) cerrarInfo({ animar: true })
  if (state.activo && !e.state?.nfChat) cerrarChat()
  if (state.verArchivados && !e.state?.nfArch && !e.state?.nfChat) {
    state.verArchivados = false
    renderList()
    $('#chatList').scrollTop = 0
    $('.list-pane').scrollTop = 0
  }
})

function cerrarChat() {
  if (!state.activo) return
  if (!$('#msgInput')?.value.trim()) guardarBorrador(state.activo, '')
  guardarLeido(state.activo)
  avisarViendo(null)
  detenerAudios()
  cerrarMenu()
  cerrarInfo()
  state.activo = null
  state.mensajes = new Map()
  state.respondiendo = null
  const anima = transicion()
  $('#viewInbox').classList.remove('open')
  // Mientras el chat sale deslizándose se sigue viendo (no el panel vacío).
  const vaciar = () => {
    if (state.activo) return // en el medio se abrió otro chat
    $('#convEmpty').hidden = false
    for (const sel of ['#convHead', '#messages', '#composer']) $(sel).hidden = true
  }
  if (anima) setTimeout(vaciar, 380)
  else vaciar()
  renderRespuesta()
  // La lista se repinta cuando el chat ya salió: repintarla durante la animación se veía como un parpadeo.
  renderList() // espera a que el chat termine de salir (ver transicion)
}

/*
 * iPhone: deslizar desde el borde izquierdo vuelve atrás, como en WhatsApp. La pantalla sigue
 * al dedo (el chat se corre a la derecha y la lista aparece debajo, oscurecida) y al soltar
 * termina de volver o se queda, según cuánto y qué tan rápido se deslizó.
 */
if (SISTEMA === 'ios') {
  let arr = null
  const ancho = () => innerWidth || 1
  const pantallaDe = (objetivo) => (objetivo === 'chat' ? $('#convPane') : $('#infoPane'))
  // Solo se tocan transform y opacity de capas propias, una vez por cuadro.
  const pintarArrastre = (a) => {
    a.cuadro = 0
    const p = Math.min(1, a.dx / ancho())
    a.pantalla.style.transform = `translateX(${a.dx}px)`
    if (a.fondo) a.fondo.style.transform = `translateX(${-30 * (1 - p)}%)`
    if (a.sombra) {
      a.lista.style.transform = `translateX(${-30 * (1 - p)}%)`
      a.sombra.style.opacity = String(1 - p)
    }
  }
  const limpiar = (a) => {
    a.fondo?.remove()
    a.sombra?.remove()
    for (const el of [a.pantalla, a.lista]) {
      el.style.transition = ''
      el.style.transform = ''
    }
    $('#viewInbox').classList.remove('arrastrando')
  }
  document.addEventListener('touchstart', (e) => {
    arr = null
    const t = e.touches[0]
    if (e.touches.length !== 1 || !esPantallaCelular() || t.clientX > 24) return
    if (!$('#lightbox').hidden || !$('#menuMsg').hidden || document.getElementById('focoFondo')) return
    const objetivo = !$('#infoPane').hidden ? (info.vista === 'media' && info.ficha ? 'galeria' : 'info') : state.activo ? 'chat' : $('.list-pane').classList.contains('buscando') ? 'busqueda' : null
    if (objetivo) arr = { objetivo, x: t.clientX, y: t.clientY, dx: 0, eje: null, ts: performance.now(), v: 0 }
  }, { passive: true })
  document.addEventListener('touchmove', (e) => {
    const a = arr
    if (!a) return
    const t = e.touches[0]
    const dx = t.clientX - a.x
    if (!a.eje) {
      // Con poco recorrido es un toque (la flecha de volver está pegada al borde).
      if (Math.hypot(dx, t.clientY - a.y) < 12) return
      a.eje = dx > 0 && Math.abs(dx) > Math.abs(t.clientY - a.y) ? 'x' : 'y'
      if (a.eje === 'y') return (arr = null)
      if (a.objetivo === 'busqueda') return
      document.activeElement?.blur?.()
      a.pantalla = pantallaDe(a.objetivo)
      a.lista = $('.list-pane')
      if (a.objetivo === 'galeria') a.fondo = fichaDebajo() // debajo se ve la ficha, como en WhatsApp
      if (a.objetivo === 'chat') {
        a.sombra = document.createElement('div')
        a.sombra.className = 'sombra-arrastre'
        a.pantalla.before(a.sombra)
        $('#viewInbox').classList.add('arrastrando')
      }
      for (const el of [a.pantalla, a.lista]) el.style.transition = 'none'
    }
    e.preventDefault()
    const ahora = performance.now()
    a.v = (Math.max(0, dx) - a.dx) / Math.max(1, ahora - a.ts) // px por ms
    a.ts = ahora
    a.dx = Math.max(0, dx)
    if (a.objetivo !== 'busqueda' && !a.cuadro) a.cuadro = requestAnimationFrame(() => arr === a && pintarArrastre(a))
  }, { passive: false })
  const soltar = () => {
    const a = arr
    arr = null
    if (!a?.eje || a.eje !== 'x') return
    const volver = a.dx > ancho() * 0.35 || (a.v > 0.45 && a.dx > 30)
    if (a.objetivo === 'busqueda') {
      if (volver) $('.buscar-atras')?.click()
      return
    }
    cancelAnimationFrame(a.cuadro)
    const curva = `transform 0.3s ${CURVA_IOS}`
    const { pantalla, lista } = a
    pantalla.style.transition = curva
    pantalla.style.transform = volver ? 'translateX(100%)' : 'translateX(0)'
    if (a.fondo) {
      a.fondo.style.transition = curva
      a.fondo.style.transform = volver ? 'none' : 'translateX(-30%)'
    }
    if (a.sombra) {
      lista.style.transition = curva
      lista.style.transform = volver ? 'translateX(0)' : 'translateX(-30%)'
      a.sombra.style.transition = `opacity 0.3s ${CURVA_IOS}`
      a.sombra.style.opacity = volver ? '0' : '1'
    }
    setTimeout(() => {
      // Ya quedó en su lugar: se cierra sin otra animación encima. "sin-anim" solo al cerrar
      // una pantalla: si la ficha queda a la vista (volvió de la galería o no llegó a cerrarse),
      // al sacarla el iPhone repetía la animación de entrada (parecía un segundo deslizamiento).
      const raiz = document.documentElement
      const cierra = volver && a.objetivo !== 'galeria'
      if (cierra) raiz.classList.add('sin-anim')
      if (volver && a.objetivo === 'galeria') adoptarFicha(a.fondo)
      else if (volver) a.objetivo === 'info' ? cerrarInfo() : cerrarChat()
      limpiar(a)
      if (cierra) requestAnimationFrame(() => requestAnimationFrame(() => raiz.classList.remove('sin-anim')))
    }, 310)
  }
  document.addEventListener('touchend', soltar, { passive: true })
  document.addEventListener('touchcancel', soltar, { passive: true })
}

/** Deja la bandeja en blanco: se usa al desvincular. */
function olvidarBandeja() {
  state.chats = new Map()
  state.mensajes = new Map()
  state.activo = null
  state.revelados.clear()
  state.presencias.clear()
  cerrarMenu()
  $('#viewInbox').classList.remove('open')
  $('#convEmpty').hidden = false
  for (const sel of ['#convHead', '#messages', '#composer']) $(sel).hidden = true
  renderList()
}

function onPresencia({ chatId, estado, visto }) {
  state.presencias.set(chatId, { estado, visto, recibido: Date.now() })
  pedirLista()
  if (chatId === state.activo) renderHead()
}

/* ---------------- Vistas, tema y eventos en vivo ---------------- */

/**
 * Sin línea vinculada no hay bandeja que mostrar: los chats guardados son de una sesión
 * que ya no existe. Hasta vincular, el panel queda en Conexión.
 */
const hayLinea = () => !!state.conn.yo

// Al entrar (o al refrescar) no se sabe todavía si hay una línea vinculada: se muestra
// "Verificando la línea…" y recién con la respuesta del servidor se va a la bandeja o a
// Conexión. Así no se ve Conexión un instante antes de saltar a la bandeja.
let arrancando = true

function terminarArranque() {
  if (!arrancando) return
  arrancando = false
  $('#viewCargando').hidden = true
  setView(hayLinea() ? 'inbox' : 'connect')
}
// Por si el servidor no contesta nunca: no se queda cargando para siempre.
setTimeout(terminarArranque, 15000)

function setView(view) {
  if (view === 'inbox' && !hayLinea()) view = 'connect'
  if (arrancando) view = 'cargando'
  const antes = state.view
  state.view = view
  // El candado del chat es de quien lo está mirando: fuera de la Bandeja se suelta.
  if (state.activo && antes === 'inbox' && view !== 'inbox') avisarViendo(null)
  if (state.activo && antes !== 'inbox' && view === 'inbox') {
    const id = state.activo
    entrarAlChat(id).then((ok) => !ok && state.activo === id && cerrarChat())
  }
  $('#viewCargando').hidden = view !== 'cargando'
  $('#viewInbox').hidden = view !== 'inbox'
  $('#viewConnect').hidden = view !== 'connect'
  $('#tabInbox').setAttribute('aria-selected', String(view === 'inbox'))
  $('#tabConnect').setAttribute('aria-selected', String(view === 'connect'))
  const sinLinea = !hayLinea()
  $('#tabInbox').disabled = sinLinea
  $('#tabInbox').title = sinLinea ? 'Vinculá la línea para ver los chats' : ''
  cerrarMenu()
  if (view === 'connect') {
    renderConexion()
    renderLog()
    renderPrefs()
    renderPrivacidad()
    renderRespaldoMensajes()
    renderSofia()
  }
  renderPill()
}

/**
 * Lo que guarda el respaldo, según la definición de privacidad del servidor
 * (WA_CONSERVAR_ELIMINADOS / WA_CONSERVAR_EDICIONES, ver docs/PRIVACIDAD.md).
 */
function renderPrivacidad() {
  const c = state.config || {}
  const filas = [
    ['Mensajes eliminados para todos', c.conservarEliminados !== false ? 'Se conservan en el respaldo, marcados como eliminados.' : 'Se borran también del respaldo (como en el celular).'],
    ['Mensajes editados', c.conservarEdiciones !== false ? 'Se guarda la versión anterior.' : 'Se guarda solo la última versión.'],
    ['Fotos, videos y audios "para ver una vez"', 'No se guardan nunca: queda solo el aviso.'],
    ['Cuánto tiempo', `Los últimos ${c.ventanaDias || 365} días; lo anterior se borra solo cada día.`],
  ]
  $('#privacidadCard').innerHTML = `<ul class="priv">${filas.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join('')}</ul>
    <p class="card-sub">Lo define la concesionaria en la configuración del servidor. Todo lo que se hace desde el panel queda registrado con el nombre de quien lo hizo.</p>`
}

/*
 * Sofía (el asistente con IA) en Conexión: si el bot está conectado, cuánto lleva usado del cupo mensual y el recuento
 * de lo que atendió (clientes, mensajes y caracteres). Lo manda el bot cada minuto (GET /api/sofia). Se actualiza solo
 * mientras la pestaña está abierta.
 */
const SOFIA_ESTADOS = {
  conectado: ['ok', 'Conectada'],
  sin_senal: ['mal', 'Sin señal del bot'],
  desconectado: ['aviso', 'Sin WhatsApp (falta vincular el número)'],
  sin_numero: ['aviso', 'Sin número vinculado'],
  apagado: ['nada', 'Apagada'],
  nunca: ['nada', 'El bot todavía no avisó'],
}
const haceTexto = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return 'hace instantes'
  if (s < 3600) return `hace ${Math.round(s / 60)} min`
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`
  return `hace ${Math.round(s / 86400)} días`
}
let sofiaTimer = null

async function renderSofia() {
  const el = $('#sofiaCard')
  if (!el) return
  clearTimeout(sofiaTimer)
  let v
  try {
    v = await api('/api/sofia')
  } catch (err) {
    el.innerHTML = `<p class="path">No se pudo leer el estado de Sofía: ${esc(err.message)}</p>`
    return
  }
  const rep = v.reporte
  const [clase, rotulo] = SOFIA_ESTADOS[v.conexion.estado] || SOFIA_ESTADOS.nunca
  const nombre = rep?.asistente || 'Sofía'
  const partes = [`<div class="sofia-estado"><span class="sofia-pill ${clase}">${esc(rotulo)}</span>`]
  if (v.conexion.estado === 'conectado') {
    partes.push(v.conexion.respondiendo
      ? '<span>Respondiendo ahora (fuera del horario de atención)</span>'
      : `<span>En horario de atención: atienden personas, ${esc(nombre)} no responde</span>`)
  }
  partes.push('</div>')
  if (rep) {
    const detalle = [
      `Último aviso del bot: ${haceTexto(v.ahora - rep.recibidoEn)}`,
      rep.numero ? `número de Sofía: +${rep.numero}` : '',
      rep.numeroPropio ? 'con su propio número' : 'con el mismo número de envíos',
      rep.horario?.activo ? `responde fuera de: ${rep.horario.texto || 'el horario cargado'}` : 'responde a cualquier hora',
      `charlas abiertas ahora: ${fmtNum(rep.atendiendo)}`,
      rep.version ? `versión ${rep.version}` : '',
    ].filter(Boolean).join(' · ')
    partes.push(`<p class="sofia-sub">${esc(detalle)}</p>`)

    // Capacidad: respuestas con IA de este mes frente al cupo de la licencia.
    if (rep.ia?.cupo) {
      const pct = Math.min(100, Math.round((rep.ia.usadas / rep.ia.cupo) * 100))
      const nivel = pct >= 100 ? 'lleno' : pct >= 80 ? 'alto' : ''
      partes.push(`<div class="sofia-uso"><b>Respuestas con IA este mes: ${fmtNum(rep.ia.usadas)} de ${fmtNum(rep.ia.cupo)} (${pct}%)</b>
        <div class="sofia-barra ${nivel}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <p class="sofia-sub">Quedan ${fmtNum(Math.max(0, rep.ia.cupo - rep.ia.usadas))} hasta el día 1${rep.ia.porMinuto ? ` · tope de ${fmtNum(rep.ia.porMinuto)} respuestas por minuto` : ''}. Las pruebas del bot también cuentan.</p></div>`)
    } else {
      partes.push('<p class="sofia-sub">Todavía no se sabe cuánto lleva usado del cupo (el bot lo informa con la primera respuesta o a los pocos minutos).</p>')
    }
    if (rep.ultimaFalla?.ts) partes.push(`<div class="sofia-falla">Última falla (${haceTexto(v.ahora - rep.ultimaFalla.ts)}): ${esc(rep.ultimaFalla.que)}</div>`)
  }

  // Recuento de lo que atendió.
  const e = v.estadisticas
  const fila = (rotuloFila, clave) => `<tr><td>${rotuloFila}</td><td>${fmtNum(e.hoy[clave])}</td><td>${fmtNum(e.mes[clave])}</td><td>${fmtNum(e.total[clave])}</td></tr>`
  partes.push(`<table class="sofia-tabla"><thead><tr><th></th><th>Hoy</th><th>Este mes</th><th>Total</th></tr></thead><tbody>
    ${fila('Clientes atendidos', 'clientes')}
    ${fila('Conversaciones', 'conversaciones')}
    ${fila('Mensajes de clientes', 'mensajesCliente')}
    ${fila(`Mensajes de ${esc(nombre)}`, 'mensajesSofia')}
    ${fila('Caracteres de clientes', 'caracteresCliente')}
    ${fila(`Caracteres de ${esc(nombre)}`, 'caracteresSofia')}
    ${fila('Derivadas a un asesor', 'derivadas')}
  </tbody></table>`)
  const maximo = Math.max(1, ...e.porDia.map((d) => d.mensajes))
  const barras = e.porDia.map((d) => `<i class="${d.mensajes ? '' : 'cero'}" style="height:${d.mensajes ? Math.max(8, Math.round((d.mensajes / maximo) * 100)) : 4}%" title="${esc(d.dia)}: ${fmtNum(d.clientes)} clientes, ${fmtNum(d.mensajes)} mensajes"></i>`).join('')
  partes.push(`<div class="sofia-dias" role="img" aria-label="Mensajes por día, últimos 30 días">${barras}</div>
    <p class="sofia-sub">Mensajes por día, últimos 30 días${e.desde ? ` · desde el ${esc(new Date(e.desde).toLocaleDateString('es-AR'))}` : ''}.</p>`)
  el.innerHTML = partes.join('')
  // Mientras se mira la pestaña, se actualiza solo.
  sofiaTimer = setTimeout(() => {
    const tarjeta = $('#sofiaCard')
    if (tarjeta && tarjeta.offsetParent !== null && !document.hidden) renderSofia()
  }, 30_000)
}

/** Respaldo programado de los mensajes (solo quien maneja la línea): el último en la nube, si se pudo leer de vuelta, y el último local. */
async function renderRespaldoMensajes() {
  if (!puede.linea()) return
  const el = $('#respaldoMsgCard')
  let r
  try {
    r = await api('/api/respaldo/mensajes')
  } catch (err) {
    el.innerHTML = `<p class="path">No se pudo leer el estado del respaldo: ${esc(err.message)}</p>`
    return
  }
  const fecha = r.ultimoOk ? new Date(r.ultimoOk).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : null
  const estado = !r.activo
    ? 'Inactivo: falta configurar R2 y WA_BACKUP_CLAVE en el servidor.'
    : r.error
      ? `Error: ${r.error}`
      : r.verificado ? 'Verificado ✓ (se pudo leer de vuelta)' : 'Todavía no hay respaldo.'
  const loc = r.local
  const ultimoLocal = loc?.ultimo ? new Date(loc.ultimo).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : null
  const detalleLocal = loc?.historial?.[0]
  el.innerHTML = `<div class="toggle-row"><div>${fecha ? `Respaldo en la nube: ${esc(fecha)}` : 'Respaldo en la nube: todavía no hay'}<span>${esc(estado)}${r.ultimoOk ? ` · ${fmtNum(r.chats)} chats · ${fmtNum(r.mensajes)} mensajes` : ''}</span></div></div>
    <p class="card-sub">En la nube: se hace solo cada 2 días, solo el texto (las fotos y archivos ya están en R2), cifrado. Si deja de funcionar se avisa solo al administrador.</p>
    <div class="toggle-row"><div>${ultimoLocal ? `Respaldo local: ${esc(ultimoLocal)}` : 'Respaldo local: todavía no se hizo ninguno'}<span>${loc?.atrasado ? `⚠ Hace ${loc.diasSinRespaldo} días sin respaldo local` : detalleLocal?.completo === false ? '⚠ La última descarga no terminó (o sigue en curso)' : 'Al día'}${detalleLocal ? ` · ${fmtNum(detalleLocal.chats)} chats · ${fmtNum(detalleLocal.mensajes)} mensajes${detalleLocal.usuario ? ` · ${esc(detalleLocal.usuario)}` : ''}` : ''}</span></div>
    <button class="btn ghost" data-act="exportar-todo">${ic('download')}Descargar</button></div>
    <p class="card-sub">Local: el que se descarga y se guarda en la PC o en un disco. El primero es completo y los siguientes traen lo nuevo: guardalos todos. Queda anotado apenas tocás el botón; el de la nube no cuenta como local. Si pasan más de ${loc?.avisoDias || 7} días sin uno, se avisa a admin, dueño y a quienes marques abajo. Se pueden solapar entre sí: al cargarlos no se duplica nada.</p>
    <div id="avisarRespaldo"></div>`
  renderAvisarRespaldo()
}

/** Empleados del CRM que reciben el aviso de que falta el respaldo local (admin y dueño, siempre). */
async function renderAvisarRespaldo() {
  const el = $('#avisarRespaldo')
  if (!el) return
  const usuarios = await api('/api/crm/usuarios').catch(() => null)
  if (!usuarios?.length) return (el.innerHTML = '')
  const elegidos = new Set(state.config.avisarRespaldo || [])
  const fila = (u) => {
    const siempre = ['admin', 'dueno'].includes(u.rol)
    return `<label class="check-row"><input type="checkbox" data-avisar-respaldo="${esc(u.id)}" ${siempre || elegidos.has(u.id) ? 'checked' : ''} ${siempre ? 'disabled' : ''}>
      <span>${esc(u.nombre || u.usuario)}${siempre ? ' <small>(siempre)</small>' : ''}</span></label>`
  }
  el.innerHTML = `<h3 class="sub-titulo">Avisar si falta el respaldo local</h3><div class="check-lista">${usuarios.map(fila).join('')}</div>`
}

document.addEventListener('change', async (e) => {
  const id = e.target.dataset?.avisarRespaldo
  if (!id) return
  const elegidos = new Set(state.config.avisarRespaldo || [])
  if (e.target.checked) elegidos.add(id)
  else elegidos.delete(id)
  try {
    state.config = await api('/api/config', { method: 'POST', json: { avisarRespaldo: [...elegidos] } })
    toast(e.target.checked ? 'Va a recibir el aviso si falta el respaldo local.' : 'Ya no recibe el aviso.')
  } catch (err) {
    e.target.checked = !e.target.checked
    toast(`No se pudo guardar: ${err.message}`)
  }
})

function esOscuro() {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}
// Lo elegido en "Tema" (menú •••): 'sistema' sigue al teléfono.
let temaModo = 'sistema'
function syncTema() {
  $$('[data-act="theme"]').forEach((b) => (b.innerHTML = ic(esOscuro() ? 'sun' : 'moon')))
  const valor = document.getElementById('telTemaValor')
  if (valor) valor.textContent = { sistema: 'Sistema', light: 'Claro', dark: 'Oscuro' }[temaModo]
  document.querySelectorAll('[data-tema-tel]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.temaTel === temaModo)))
}

async function sincronizar() {
  try {
    // La actividad del servidor es solo para administradores.
    const [estado, chats, logs] = await Promise.all([api('/api/estado'), api('/api/chats'), puede.registro() ? api('/api/log') : []])
    state.config = estado.config
    state.logs = logs
    state.chats = new Map(chats.map((c) => [c.id, c]))
    onEstado(estado)
    renderList()
    renderPrefs()
    terminarArranque()
    if (state.view === 'connect') renderLog()
    if (state.activo) abrirChat(state.activo)
  } catch (err) {
    // Leyendo de la base (PC apagada): si falla, se dice por qué en vez de "no responde".
    if (NUBE) onEstado({ ...state.conn, conexion: 'nube', yo: state.conn.yo || {}, errorNube: err.message })
    else onEstado({ ...state.conn, conexion: 'servicio' })
    terminarArranque()
  }
}

function conectarEventos() {
  const es = new EventSource(`/api/eventos?pestana=${PESTANA}&pc=${esteNavegador()}`)
  es.addEventListener('open', () => {
    sincronizar()
    // Tras un corte el servidor olvidó qué chat tenía abierto esta pestaña.
    if (state.activo) avisarViendo(state.activo)
  })
  es.addEventListener('agentes', (e) => {
    state.agentes = JSON.parse(e.data)
    renderYo()
    pedirLista()
    // Otra persona en el chat que tengo abierto: un administrador me lo tomó.
    if (state.activo && sesion.login && ocupanteDe(state.activo)) echadoDelChat(ocupanteDe(state.activo))
    if (state.activo) renderHead()
  })
  es.addEventListener('error', () => {
    // El navegador reintenta solo; un microcorte no tiene que cerrar el chat que se está usando.
    setTimeout(() => {
      if (es.readyState !== EventSource.OPEN) onEstado({ ...state.conn, conexion: 'servicio' })
    }, 4000)
  })
  es.addEventListener('estado', (e) => onEstado(JSON.parse(e.data)))
  // Respuestas rápidas cambiadas (acá, en otra pestaña o en el celular).
  // El catálogo guardado se actualizó (se trajo de nuevo de WhatsApp).
  es.addEventListener('catalogo', (e) => {
    productos = JSON.parse(e.data)
    if ($('#catalogoDlg').open) renderCatalogo()
  })
  es.addEventListener('importacion', (e) => avanceRespaldo(JSON.parse(e.data)))
  es.addEventListener('exportacion', (e) => avanceDescarga(JSON.parse(e.data)))
  es.addEventListener('masivos', (e) => {
    Object.assign(masivo, JSON.parse(e.data))
    if ($('#masivoDlg').open) renderMasivosActivos()
  })
  es.addEventListener('respuestas', (e) => {
    respuestas = JSON.parse(e.data)
    if ($('#respuestasDlg').open && $('#respuestaForm').hidden) renderRespuestas()
  })
  es.addEventListener('chat', (e) => {
    const c = JSON.parse(e.data)
    state.chats.set(c.id, c)
    pedirLista()
    if (c.id === state.activo) renderHead()
  })
  // Chats que quedaron vacíos al pasar la ventana de días, o que se borraron del respaldo.
  es.addEventListener('chats-borrados', (e) => {
    const ids = JSON.parse(e.data).ids || []
    for (const id of ids) state.chats.delete(id)
    if (ids.includes(state.activo)) cerrarChat()
    pedirLista()
  })
  // Un mensaje que se quita (el borrador de la bandeja de salida cuando ya salió el real).
  es.addEventListener('mensaje-quitado', (e) => {
    const { chatId, id } = JSON.parse(e.data)
    if (chatId !== state.activo || !state.mensajes.delete(id)) return
    document.getElementById(domId(id))?.remove()
  })
  es.addEventListener('chat-migrado', (e) => {
    const { de, a } = JSON.parse(e.data)
    state.chats.delete(de)
    pedirLista()
    if (state.activo === de) abrirChat(a)
  })
  es.addEventListener('foto', (e) => {
    const { id, ts } = JSON.parse(e.data)
    // Los avatares de los integrantes del grupo no son chats: se actualizan en el lugar.
    for (const av of document.querySelectorAll(`.avatar[data-jid="${CSS.escape(id)}"]`)) {
      if (av.querySelector('img')) continue
      av.insertAdjacentHTML('beforeend', `<img src="${rutaApi(`/api/chats/${enc(id)}/foto?v=${ts}`)}" alt="" loading="lazy">`)
    }
  })
  es.addEventListener('mensaje', (e) => onMensaje(JSON.parse(e.data)))
  es.addEventListener('presencia', (e) => onPresencia(JSON.parse(e.data)))
  es.addEventListener('log', (e) => {
    state.logs.unshift(JSON.parse(e.data))
    if (state.view === 'connect') renderLog()
  })
  es.addEventListener('config', (e) => {
    state.config = JSON.parse(e.data)
    renderPrefs()
  })
}

/* Click derecho: menú del mensaje sobre una burbuja, menú del chat sobre una fila. */
document.addEventListener('contextmenu', (e) => {
  const burbuja = e.target.closest('.msg')
  const fila = e.target.closest('[data-chat]')
  if (!burbuja && !fila) return // fuera de la app queda el menú del navegador
  e.preventDefault()
  if (toqueLargo || Date.now() < largoHasta) return // en el celular lo abre la pulsación larga
  if (burbuja) {
    const id = burbuja.dataset.id
    const m = state.mensajes.get(id)
    if (m && m.tipo !== 'desconocido') abrirMenu(id, puntoDe(e))
    return
  }
  // Sin servidor es solo lectura: el menú del chat es para archivar, fijar, silenciar…
  if (sinServidor()) return
  abrirMenuChat(fila.dataset.chat, puntoDe(e))
})

document.addEventListener('click', async (e) => {
  // El panel de información del chat se cierra con un clic afuera. Se mira el recorrido del
  // clic (composedPath) porque lo de adentro puede redibujarse antes de llegar acá. No
  // cuentan el encabezado del chat (lo abre y lo cierra), los menús, los diálogos ni el visor.
  if (!$('#infoPane').hidden) {
    const dentro = e.composedPath().some((n) => n instanceof Element && n.matches('#infoPane, .who-btn, .menu-msg, dialog, #lightbox, #emojiPanel, #toast'))
    if (!dentro) cerrarInfo()
  }
  if (seleccion.activa) {
    const burbuja = e.target.closest('.msg')
    if (burbuja && !e.target.closest('[data-act]')) return burbuja.classList.contains('sofia') || alternarSeleccion(burbuja.dataset.id)
  }
  const enMenu = e.target.closest('#menuMsg, #menuChat, [data-opciones]')
  if (!enMenu) cerrarMenu()
  if (!e.target.closest('#emojiPanel, #emojiBtn')) cerrarEmojis()
  if (!e.target.closest('#menuAdjuntar, [data-act="adjuntar"]')) cerrarAdjuntar()
  if (!e.target.closest('#menuRapidas, #menuCatalogo, [data-act="btn-rapidas"], [data-act="btn-catalogo"]')) cerrarMenusChat()
  const emo = e.target.closest('[data-emoji]')
  if (emo && reaccionPara) {
    const id = reaccionPara
    cerrarEmojis()
    return reaccionar(id, emo.dataset.emoji)
  }
  if (emo) return ponerEmoji(emo.dataset.emoji)
  const t = e.target.closest('[data-chat],[data-filter],[data-play],[data-seek],[data-ver],[data-view],[data-act],[data-pref],[data-descargar],[data-opciones],[data-reaccionar],[data-cita],[data-velocidad],[data-revelar],[data-chat-act],[data-persona],[data-info-tab],[data-res],[data-fwd],[data-bajar],[data-salida-act],[data-mencion],[data-contacto-fila],[data-masivo-fila],[data-producto],[data-rapida],[data-rapida-editar],[data-rapida-borrar],[data-escribirle],[data-catalogo-enviar],[data-copiar]')
  if (!t) {
    if (e.target.id === 'lightbox' || e.target.classList?.contains('lb-zona')) cerrarVisor()
    return
  }
  if (t.dataset.mencion) return ponerMencion(t.dataset.mencion, t.dataset.nombre)
  if (t.dataset.contactoFila) return alternarContacto(t.dataset.contactoFila)
  if (t.dataset.masivoFila) {
    const id = t.dataset.masivoFila
    if (!masivo.ids.delete(id)) masivo.ids.add(id)
    renderMasivo()
    return $(`[data-masivo-fila="${CSS.escape(id)}"]`)?.focus()
  }
  if (t.dataset.producto) return mandarProducto(t)
  if (t.dataset.rapida) return usarRespuesta(t.dataset.rapida)
  if (t.dataset.rapidaEditar) return mostrarFormRespuesta(respuestas?.find((r) => r.id === t.dataset.rapidaEditar) || null)
  if (t.dataset.rapidaBorrar) return borrarRespuesta(t.dataset.rapidaBorrar)
  if (t.dataset.escribirle) return escribirleA(t.dataset.escribirle)
  if (t.dataset.catalogoEnviar) return enviarCatalogoRapido(t.dataset.catalogoEnviar)
  if (t.dataset.salidaAct) {
    // Bandeja de salida: reintentar un mensaje que falló, o descartarlo.
    const chat = state.activo
    const accion = t.dataset.salidaAct
    if (accion === 'descartar' && !(await confirmar('No se va a mandar.', { titulo: '¿Descartar este mensaje?', aceptar: 'Descartar' }))) return
    t.disabled = true
    try {
      const r = await api(`/api/chats/${enc(chat)}/salida/${enc(t.dataset.id)}/${accion}`, { method: 'POST' })
      if (accion === 'reintentar' && r?.id && state.activo === chat) onMensaje({ chatId: chat, mensaje: r })
    } catch (err) {
      toast(err.message)
      t.disabled = false
    }
    return
  }
  if (t.dataset.opciones) {
    if (state.menuBoton === t) return cerrarMenu()
    return abrirMenu(t.dataset.opciones, t.getBoundingClientRect(), t)
  }
  if (t.dataset.revelar) {
    // Destapar o volver a tapar un mensaje eliminado.
    const id = t.dataset.revelar
    if (state.revelados.has(id)) state.revelados.delete(id)
    else state.revelados.add(id)
    const el = document.getElementById(domId(id))
    const m = state.mensajes.get(id)
    if (el && m) el.outerHTML = msgHtml(m, el.classList.contains('cola'))
    return
  }
  if (t.dataset.fwd) {
    if (seleccion.destinos.has(t.dataset.fwd)) seleccion.destinos.delete(t.dataset.fwd)
    else seleccion.destinos.add(t.dataset.fwd)
    return renderReenviar($('#fwdBuscar')?.value || '')
  }
  if (t.dataset.bajar) return bajarUno(t.dataset.bajar, t)
  if (t.dataset.res) return irAResultado(t.dataset.res, t.dataset.resMsg)
  if (t.dataset.persona) return cargarInfo(t.dataset.persona)
  if (t.dataset.infoTab) {
    info.tab = t.dataset.infoTab
    return renderInfo()
  }
  if (t.dataset.chatAct) {
    // El mismo botón sirve en el menú del click derecho y en la ficha del chat.
    const id = t.closest('#menuChat') ? $('#menuChat').dataset.chat : state.activo
    return accionChat(id, t.dataset.chatAct, t.dataset.valor)
  }
  if (t.dataset.reaccionar) {
    const id = $('#menuMsg').dataset.msg
    cerrarMenu()
    return reaccionar(id, t.dataset.reaccionar)
  }
  if (t.dataset.cita) return irAMensaje(t.dataset.cita)
  if (t.dataset.velocidad) {
    const id = t.dataset.velocidad
    const actual = state.velocidades.get(id) || 1
    const siguiente = VELOCIDADES[(VELOCIDADES.indexOf(actual) + 1) % VELOCIDADES.length]
    state.velocidades.set(id, siguiente)
    if (audios.has(id)) audios.get(id).playbackRate = siguiente
    t.textContent = etiquetaVelocidad(siguiente)
    return
  }
  if (t.dataset.descargar) {
    const chat = state.activo
    t.disabled = true
    try {
      const mensaje = await api(`/api/chats/${enc(chat)}/media/${enc(t.dataset.descargar)}/descargar`, { method: 'POST' })
      if (state.activo === chat) onMensaje({ chatId: chat, mensaje })
    } catch (err) {
      toast(err.message)
      t.disabled = false
    }
    return
  }
  if (t.dataset.chat) {
    // Recién abierto por el toque (ver abajo): el click que llega después no abre otro.
    if (Date.now() - abiertoPorToque < 800) return
    if (state.activo && state.activo !== t.dataset.chat) guardarBorrador(state.activo, $('#msgInput')?.value || '')
    return abrirChat(t.dataset.chat)
  }
  if (t.dataset.filter) {
    state.filter = t.dataset.filter
    return renderList()
  }
  if (t.dataset.play) {
    const id = t.dataset.play
    for (const [otro, a] of audios) if (otro !== id) a.pause()
    const a = audioDe(id)
    if (a.paused) reproducir(id)
    else a.pause()
    return
  }
  if (t.dataset.seek) {
    const id = t.dataset.seek
    const a = audioDe(id)
    const total = (Number.isFinite(a.duration) && a.duration) || state.mensajes.get(id)?.media?.segundos || 0
    const r = t.getBoundingClientRect()
    if (total) a.currentTime = total * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    return actualizarVoz(id)
  }
  if (t.dataset.ver) {
    // Foto de perfil (ficha): sin descargar. Foto de un mensaje: quién la mandó, cuándo y su texto.
    if (t.dataset.perfil) return abrirVisor(t.dataset.ver, { titulo: t.dataset.perfil, bajar: false })
    const m = state.mensajes.get(t.closest('.msg')?.dataset.id)
    return abrirVisor(t.dataset.ver, {
      titulo: m ? autorDe(m) : '',
      sub: m?.ts ? `${new Date(m.ts).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}, ${new Date(m.ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}` : '',
      texto: m?.texto || '',
    })
  }
  if (t.dataset.copiar) return copiarTexto(t.dataset.copiar, 'Número copiado.')
  if (t.dataset.view) return setView(t.dataset.view)
  if (t.dataset.pref) {
    const k = t.dataset.pref
    try {
      state.config = await api('/api/config', { method: 'POST', json: { [k]: !state.config[k] } })
      renderPrefs()
    } catch (err) {
      toast(err.message)
    }
    return
  }

  switch (t.dataset.act) {
    case 'theme':
      document.documentElement.dataset.theme = esOscuro() ? 'light' : 'dark'
      guardarLocal('wa-tema', document.documentElement.dataset.theme)
      syncTema()
      break
    case 'responder':
      state.respondiendo = $('#menuMsg').dataset.msg
      cerrarMenu()
      renderRespuesta()
      $('#msgInput')?.focus()
      break
    case 'copiar': {
      const m = state.mensajes.get($('#menuMsg').dataset.msg)
      cerrarMenu()
      try {
        await navigator.clipboard.writeText(m?.texto || '')
        toast('Texto copiado.')
      } catch {
        toast('No se pudo copiar el texto.')
      }
      break
    }
    case 'ir-citado': {
      const m = state.mensajes.get($('#menuMsg').dataset.msg)
      cerrarMenu()
      if (m?.citado) irAMensaje(m.citado)
      break
    }
    case 'ver-eliminado': {
      const id = $('#menuMsg').dataset.msg
      cerrarMenu()
      if (state.revelados.has(id)) state.revelados.delete(id)
      else state.revelados.add(id)
      const el = document.getElementById(domId(id))
      const m = state.mensajes.get(id)
      if (el && m) el.outerHTML = msgHtml(m, el.classList.contains('cola'))
      break
    }
    case 'destacar': {
      const id = $('#menuMsg').dataset.msg
      const m = state.mensajes.get(id)
      cerrarMenu()
      if (!m) break
      try {
        const act = await api(`/api/chats/${enc(state.activo)}/destacar`, { method: 'POST', json: { id, destacar: !m.destacado } })
        onMensaje({ chatId: state.activo, mensaje: act })
        toast(act.destacado ? 'Mensaje destacado, también en el celular.' : 'Se quitó el destacado.')
      } catch (err) {
        toast(err.message)
      }
      break
    }
    case 'info-msg': {
      const m = state.mensajes.get($('#menuMsg').dataset.msg)
      cerrarMenu()
      if (m) infoMensaje(m)
      break
    }
    case 'eliminar-msg': {
      const id = $('#menuMsg').dataset.msg
      cerrarMenu()
      if (!(await confirmar('Desaparece del chat del contacto. Acá queda guardado el original.', { titulo: '¿Eliminar este mensaje para todos?', aceptar: 'Eliminar' }))) break
      try {
        const act = await api(`/api/chats/${enc(state.activo)}/eliminar`, { method: 'POST', json: { id } })
        onMensaje({ chatId: state.activo, mensaje: act })
        toast('Mensaje eliminado para todos. El original queda en el respaldo.')
      } catch (err) {
        toast(err.message)
      }
      break
    }
    case 'reenviar': {
      const id = $('#menuMsg').dataset.msg
      entrarSeleccion(id)
      abrirReenviar()
      break
    }
    case 'seleccionar':
      entrarSeleccion($('#menuMsg').dataset.msg)
      break
    case 'sel-salir': salirSeleccion(); break
    case 'sel-reenviar': abrirReenviar(); break
    case 'sel-destacar': await accionEnLote('destacar'); break
    case 'sel-eliminar': await accionEnLote('eliminar'); break
    case 'fwd-cancelar': $('#fwdDlg').close(); break
    case 'fwd-enviar': await confirmarReenvio(); break
    case 'buscar-chat':
      buscarEnChat()
      break
    case 'salir-busqueda':
      salirDeBusqueda()
      break
    case 'info-chat':
      alternarInfo()
      break
    case 'bajar-todo': {
      const f = info.ficha
      if (!f) break
      try {
        const r = await api(`/api/chats/${enc(f.id)}/descargar-todo`, { method: 'POST', json: { reintentar: !!t.dataset.reintentar } })
        if (r.encolados) toast(`Bajando ${fmtNum(r.encolados)} archivos. Van apareciendo de a poco.`)
        else if (r.perdidos) toast(`Los ${fmtNum(r.perdidos)} que faltan ya no están en WhatsApp. Podés probar de nuevo con "Reintentar".`, 6000)
        else toast('No hay nada pendiente.')
      } catch (err) {
        toast(err.message)
      }
      break
    }
    case 'info-buscar':
      // "Buscar" de la ficha (celular): cierra la ficha y abre la búsqueda del chat.
      cerrarInfo()
      $('[data-act="buscar-chat"]')?.click()
      break
    case 'info-ver-msg': {
      // Cierra la ficha (y la galería) y lleva al mensaje en el chat.
      const id = t.dataset.msg
      const pasos = (history.state?.nfGaleria ? 1 : 0) + (history.state?.nfInfo ? 1 : 0)
      if (pasos) history.go(-pasos)
      else cerrarInfo({ animar: true })
      setTimeout(() => irAMensaje(id), 320)
      break
    }
    case 'info-archivos':
      marcarEnHistorial({ nfGaleria: true })
      info.vista = 'media'
      renderInfo()
      deslizarInfo()
      break
    case 'info-volver':
      // Desde la galería se vuelve a la ficha; desde la ficha de otra persona, al chat.
      if (info.vista === 'media') {
        if (history.state?.nfGaleria) return history.back() // vuelve popstate
        volverDeGaleria()
      } else {
        cargarInfo()
      }
      break
    case 'salir-grupo': {
      const f = info.ficha
      if (!f?.esGrupo) break
      if (!(await confirmar('Dejás de recibir sus mensajes. La conversación guardada queda acá.', { titulo: `¿Salir de "${f.nombre}"?`, aceptar: 'Salir del grupo' }))) break
      try {
        await api(`/api/chats/${enc(f.id)}/salir`, { method: 'POST' })
        toast('Saliste del grupo. La conversación queda guardada.')
        cargarInfo()
      } catch (err) {
        toast(err.message)
      }
      break
    }
    case 'cerrar-info':
      if (history.state?.nfInfo) return history.back() // lo cierra popstate
      cerrarInfo({ animar: esPantallaCelular() }) // en el celular sale deslizándose, como WhatsApp
      break
    case 'crm-ver':
      // El CRM abre la ficha del cliente (el panel está embebido en el CRM).
      if (crmUi.ficha?.cliente) avisarAlCrm({ tipo: 'nf-wa:abrir', ruta: `/crm/clientes/${crmUi.ficha.cliente.id}` })
      break
    case 'crm-form':
      abrirFormCrm(t.dataset.form)
      break
    case 'crm-cancelar':
      crmUi.form = null
      renderCrm()
      break
    case 'crm-elegir':
      enviarCrm('vincular', { clienteId: t.dataset.cliente }, t)
      break
    case 'crm-desvincular':
      enviarCrm('vincular', { clienteId: t.dataset.cliente || null }, t)
      break
    case 'emojis':
      abrirEmojis(t)
      break
    case 'emo-borrar': borrarUltimo(); break
    case 'cancelar-respuesta':
      state.respondiendo = null
      renderRespuesta()
      break
    case 'ver-archivados':
      state.verArchivados = true
      marcarEnHistorial({ nfArch: true })
      renderList()
      $('#chatList').scrollTop = 0
      $('.list-pane').scrollTop = 0
      break
    case 'salir-archivados':
      if (history.state?.nfArch && !history.state?.nfChat) return history.back() // lo cierra popstate
      state.verArchivados = false
      renderList()
      $('#chatList').scrollTop = 0
      $('.list-pane').scrollTop = 0
      break
    case 'bajar': irAlFinal(); break
    case 'buscar-mas': buscarEnMensajes({ mas: true }); break
    case 'nuevo-chat':
      $('#nuevoErr').hidden = true
      $('#dlgNuevo').showModal()
      break
    case 'cerrar-dlg': $('#dlgNuevo').close(); break
    case 'masivo': await abrirMasivo(); break
    case 'cerrar-masivo': $('#masivoDlg').close(); break
    case 'masivo-tipo':
      masivo.grupos = t.dataset.valor === 'grupos'
      renderMasivo()
      break
    case 'masivo-cuando':
      masivo.programar = t.dataset.valor === 'programar'
      renderMasivo()
      if (masivo.programar) $('#masivoInicio').focus()
      break
    case 'masivo-todos':
      for (const c of chatsDelMasivo()) masivo.ids.add(c.id)
      renderMasivo()
      break
    case 'masivo-ultimos':
      masivo.ids = new Set(chatsDelMasivo().slice(0, Number(t.dataset.valor)).map((c) => c.id))
      renderMasivo()
      break
    case 'masivo-ninguno':
      masivo.ids.clear()
      renderMasivo()
      break
    case 'masivo-cambiar':
      t.disabled = true
      try {
        await api(`/api/masivos/${enc(t.dataset.id)}/${t.dataset.valor}`, { method: 'POST' })
      } catch (err) {
        toast(err.message)
        t.disabled = false
      }
      break
    case 'volver':
      // En el celular "Volver" cierra el chat de verdad: si no, seguía contando como abierto
      // (marcaba leído lo que llegaba y les decía a los demás que había alguien mirando).
      if (history.state?.nfChat) return history.back() // lo cierra popstate, y no queda un "atrás" de más
      cerrarChat()
      break
    case 'salir-sesion':
      await salirDeSesion()
      break
    case 'adjuntar': abrirAdjuntar(t); break
    case 'adj-archivo': cerrarAdjuntar(); $('#fileInput').click(); break
    case 'adj-contacto': cerrarAdjuntar(); abrirContactos(); break
    case 'adj-catalogo': cerrarAdjuntar(); cerrarMenusChat(); abrirCatalogo(); break
    case 'adj-respuestas': cerrarAdjuntar(); cerrarMenusChat(); abrirRespuestas(); break
    case 'btn-rapidas': abrirMenuRapidas(t); break
    case 'btn-catalogo': abrirMenuCatalogo(t); break
    case 'cerrar-foco': cerrarMenu(); break
    case 'ver-silencio': $('#menuChat').classList.add('ver-sil'); break
    case 'reaccion-mas': {
      const id = $('#menuMsg').dataset.msg
      cerrarMenu()
      abrirEmojis($('#composer') || t)
      reaccionPara = id
      break
    }
    case 'menu-mas': {
      // "Más…": se ve el resto de las opciones en el mismo lugar, sin salirse de la pantalla.
      const menu = t.closest('.menu-msg') || $('#menuMsg')
      if (menu.classList.contains('barra-android')) {
        menu.classList.toggle('ver-mas')
        break
      }
      menu.classList.add('ver-mas')
      const r = menu.getBoundingClientRect()
      if (r.bottom > innerHeight - 8) menu.style.top = `${Math.max(8, innerHeight - 8 - r.height)}px`
      break
    }
    // Desde el menú del + en el celular: se abren en el mismo lugar, sobre la barra.
    case 'adj-rapidas': abrirMenuRapidas($('[data-act="adjuntar"]')); break
    case 'adj-catalogo-menu': abrirMenuCatalogo($('[data-act="adjuntar"]')); break
    case 'cerrar-contacto': $('#contactoDlg').close(); break
    case 'contacto-enviar': enviarContactosElegidos(); break
    case 'cerrar-catalogo': $('#catalogoDlg').close(); break
    case 'catalogo-actualizar': if (fuenteCatalogo === 'web') vehiculosWeb = null; abrirCatalogo(true); break
    case 'catalogo-fuente': fuenteCatalogo = t.dataset.valor; marcaCatalogo = ''; abrirCatalogo(); break
    case 'catalogo-marca': marcaCatalogo = t.dataset.valor; renderCatalogo(); break
    case 'cerrar-respuestas': $('#respuestasDlg').close(); break
    case 'respuesta-nueva': mostrarFormRespuesta({}); break
    case 'respuesta-cancelar': mostrarFormRespuesta(null); renderRespuestas(); break
    case 'respuestas-traer': traerRespuestas(t); break
    case 'grabar': empezarGrabacion(); break
    case 'enviar': enviarTexto(); break
    case 'rec-cancelar': terminarGrabacion(false); break
    case 'rec-enviar': terminarGrabacion(true); break
    case 'reconectar':
      api('/api/reconectar', { method: 'POST' }).catch((err) => toast(err.message))
      break
    case 'desvincular':
      if (await confirmar('Los chats guardados no se borran. Para volver a usar la línea hay que escanear el QR de nuevo.', { titulo: '¿Desvincular este WhatsApp?', aceptar: 'Desvincular' })) {
        api('/api/desvincular', { method: 'POST' }).then(() => toast('Línea desvinculada.')).catch((err) => toast(err.message))
      }
      break
    case 'actualizar': actualizarTodo(); break
    case 'exportar-todo': {
      await exportarTodo()
      break
    }
    case 'descarga-ocultar':
      descargaOculta = true
      $('#descarga').hidden = true
      break
    case 'descarga-seguir':
      await exportarTodo()
      break
    case 'log-filtro':
      state.logFiltro = t.dataset.valor
      renderLog()
      break
    case 'lb-close':
      cerrarVisor()
      break
  }
})

// "Todos" marca o desmarca a todos; y se tilda solo cuando están todos elegidos.
document.addEventListener('change', (e) => {
  const caja = e.target
  if (!(caja instanceof HTMLInputElement) || caja.type !== 'checkbox') return
  const grupo = caja.closest('.crm-destinatarios')
  if (!grupo) return
  const personas = [...grupo.querySelectorAll('input[name="asignados"]')]
  if (caja.matches('[data-crm-todos]')) personas.forEach((p) => { p.checked = caja.checked })
  else grupo.querySelector('[data-crm-todos]').checked = personas.every((p) => p.checked)
})

document.addEventListener('submit', async (e) => {
  const crmForm = e.target.dataset?.crmForm
  if (crmForm) {
    e.preventDefault()
    if (crmForm === 'vincular') return
    const formulario = new FormData(e.target)
    const datos = Object.fromEntries(formulario)
    if (crmForm === 'tarea' || crmForm === 'alerta') {
      datos.asignados = formulario.getAll('asignados')
      if (e.target.querySelector('input[name="asignados"]') && !datos.asignados.length) {
        const err = e.target.querySelector('.crm-err')
        err.textContent = 'Elegí a quién se le asigna.'
        err.hidden = false
        return
      }
    }
    return enviarCrm(crmForm, datos, e.target.querySelector('.btn.primary'))
  }
  if (e.target.id === 'respuestaForm') {
    e.preventDefault()
    return guardarRespuesta()
  }
  if (e.target.id === 'masivoForm') {
    e.preventDefault()
    return programarMasivo()
  }
  if (e.target.id === 'formNuevo') {
    e.preventDefault()
    const errEl = $('#nuevoErr')
    errEl.hidden = true
    $('#nuevoOk').disabled = true
    try {
      const { id } = await api('/api/chats', { method: 'POST', json: { telefono: $('#nuevoTel').value } })
      $('#dlgNuevo').close()
      $('#nuevoTel').value = ''
      setView('inbox')
      abrirChat(id)
    } catch (err) {
      errEl.textContent = err.message
      errEl.hidden = false
    } finally {
      $('#nuevoOk').disabled = false
    }
  }
})

document.addEventListener('input', (e) => {
  if (e.target.id === 'search') alBuscar(e.target.value)
  if (e.target.id === 'fwdBuscar') renderReenviar(e.target.value)
  if (e.target.id === 'contactoBuscar') renderContactos()
  if (e.target.id === 'masivoBuscar' || e.target.id === 'masivoInicio') renderMasivo()
  if (e.target.id === 'contactoTel') syncContactoEnviar()
  if (e.target.id === 'catalogoBuscar') renderCatalogo()
  if (e.target.id === 'respuestasBuscar') renderRespuestas()
  if (e.target.id === 'crmBuscar') buscarClienteCrm(e.target.value)
  if (e.target.id === 'msgInput') {
    autoAlto(e.target)
    syncSendBtn()
    guardarBorrador(state.activo, e.target.value)
    revisarMencion()
  }
})

document.addEventListener('keydown', (e) => {
  // Con el selector de menciones abierto, Enter elige el primero.
  if (e.key === 'Enter' && e.target.id === 'msgInput' && !$('#mencionPanel')?.hidden) {
    const primero = $('#mencionPanel [data-mencion]')
    if (primero) {
      e.preventDefault()
      return ponerMencion(primero.dataset.mencion, primero.dataset.nombre)
    }
  }
  // Enter envía; Shift+Enter hace un salto de línea, como en WhatsApp Web.
  if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'msgInput' && !e.isComposing) {
    e.preventDefault()
    enviarTexto()
  }
  if (e.key === 'Escape') {
    if (!$('#lightbox').hidden) cerrarVisor()
    else if (!$('#emojiPanel').hidden) cerrarEmojis()
    else if (!$('#menuAdjuntar').hidden) cerrarAdjuntar()
    else if (!$('#menuRapidas').hidden || !$('#menuCatalogo').hidden) cerrarMenusChat()
    else if (!$('#infoPane').hidden) cerrarInfo()
    else if (seleccion.activa) salirSeleccion()
    else if (!$('#menuMsg').hidden || !$('#menuChat').hidden) cerrarMenu()
    else if (state.respondiendo) {
      state.respondiendo = null
      renderRespuesta()
    } else if (state.activo) cerrarChat()
  }
})

// Foto que no se pudo abrir: el avatar vuelve a las iniciales y el mensaje muestra un aviso en vez del ícono roto.
document.addEventListener('error', (e) => {
  const el = e.target
  if (el instanceof HTMLImageElement && el.closest('.avatar')) {
    el.remove()
    return
  }
  if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement) || !el.closest('#messages')) return
  const aviso = document.createElement('div')
  aviso.className = 'media-missing'
  aviso.innerHTML = `${ic('alert')}<span>No se pudo abrir el archivo. Si es un mensaje viejo, WhatsApp puede haberlo borrado de sus servidores.</span>`
  ;(el.closest('.media-img') || el).replaceWith(aviso)
}, true)

$('#fileInput').addEventListener('change', (e) => {
  const file = e.target.files[0]
  e.target.value = ''
  enviarArchivo(file)
})

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.activo) marcarLeido(state.activo)
})
window.addEventListener('resize', cerrarMenu)

// Vence el "escribiendo…" de quien dejó de escribir sin avisar.
setInterval(() => {
  if (![...state.presencias.values()].some((p) => ['composing', 'recording'].includes(p.estado))) return
  pedirLista()
  if (state.activo) renderHead()
}, 10000)

/* ---------------- Inicio ---------------- */
// Embebido manda el tema del CRM (llega por mensaje); suelto, el que eligió la persona.
const tema = EMBEBIDO ? null : leerLocal('wa-tema', null)
if (tema) document.documentElement.dataset.theme = tema
if (tema === 'light' || tema === 'dark') temaModo = tema
document.documentElement.classList.toggle('embebido', EMBEBIDO)
syncTema()
setView('inbox')
renderList()
entrar()
  // Leyendo de la base (PC servidor apagada) no hay eventos en vivo: se carga una vez.
  .then((ok) => ok && (NUBE ? arrancarNube() : conectarEventos()))
  .catch(() => pantallaSinSesion({ error: 'No se pudo conectar con el servidor del WhatsApp.' }))

/* Modo teléfono: el "•••" abre el menú con "Volver al CRM" (le avisa al CRM que salga del modo). */
$('#telMas').addEventListener('click', (e) => {
  e.stopPropagation()
  const menu = $('#telMenu')
  menu.hidden = !menu.hidden
  $('#telMas').setAttribute('aria-expanded', String(!menu.hidden))
})
document.addEventListener('click', (e) => {
  // "Tema" despliega Claro / Oscuro dentro del mismo menú (el menú queda abierto).
  if (e.target.closest('[data-act="tema-tel"]')) {
    const sub = $('#telTemas')
    sub.hidden = !sub.hidden
    $('#telTema').setAttribute('aria-expanded', String(!sub.hidden))
    return
  }
  const elegido = e.target.closest('[data-tema-tel]')?.dataset.temaTel
  if (elegido) {
    temaModo = elegido
    if (elegido === 'sistema') delete document.documentElement.dataset.theme // sigue al teléfono
    else document.documentElement.dataset.theme = elegido
    if (EMBEBIDO) avisarAlCrm({ tipo: 'nf-wa:tema-elegido', tema: elegido }) // el CRM lo guarda y lo recuerda
    else guardarLocal('wa-tema', elegido === 'sistema' ? null : elegido)
    syncTema()
  }
  if (e.target.closest('[data-act="cerrar-sesion-tel"]')) avisarAlCrm({ tipo: 'nf-wa:cerrar-sesion' })
  if (e.target.closest('[data-act="avisos-tel"]')) avisarAlCrm({ tipo: 'nf-wa:avisos', activar: $('#telAvisos').getAttribute('aria-checked') !== 'true' })
  if (e.target.closest('[data-act="instalar-app"]')) avisarAlCrm({ tipo: 'nf-wa:instalar' })
  if (!$('#telMenu').hidden) {
    $('#telMenu').hidden = true
    $('#telMas').setAttribute('aria-expanded', 'false')
    $('#telTemas').hidden = true
    $('#telTema').setAttribute('aria-expanded', 'false')
  }
})

/*
 * Celular: el chat se abre al levantar el dedo sobre la fila donde se apoyó, sin esperar el
 * "click". Si la pantalla se mueve bajo el dedo (se cierra el teclado del buscador, entra un
 * mensaje y la lista se reordena), el navegador descarta el click: en iPhone había que tocar
 * dos veces y en Android a veces no entraba.
 */
let toqueFila = null
let abiertoPorToque = 0
document.addEventListener('pointerdown', (e) => {
  const fila = e.pointerType === 'touch' ? e.target.closest('[data-chat]') : null
  toqueFila = fila ? { id: fila.dataset.chat, x: e.clientX, y: e.clientY, t: Date.now() } : null
}, { passive: true })
document.addEventListener('pointercancel', () => (toqueFila = null), { passive: true })
document.addEventListener('pointerup', (e) => {
  const toque = toqueFila
  toqueFila = null
  if (!toque || e.pointerType !== 'touch') return
  // Fue un deslizamiento (scroll) o una pulsación larga (menú del chat): no se abre.
  if (Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 12 || Date.now() - toque.t > 550 || Date.now() < largoHasta) return
  abiertoPorToque = Date.now()
  document.activeElement?.blur?.()
  cerrarMenu()
  if (state.activo && state.activo !== toque.id) guardarBorrador(state.activo, $('#msgInput')?.value || '')
  abrirChat(toque.id)
}, { passive: true })

/*
 * Celular: tocar fuera de la caja de texto (o del buscador) esconde el teclado, como en la
 * app. No lo esconden enviar, los emojis ni las menciones, para seguir escribiendo.
 * Deslizar los mensajes o la lista: en iPhone lo esconde (como WhatsApp de iPhone); en Android
 * no (como WhatsApp de Android).
 */
let toqueAfuera = null
document.addEventListener('pointerdown', (e) => {
  toqueAfuera = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, lista: !!e.target.closest?.('#messages, #chatList') } : null
}, { passive: true, capture: true })
// Al empezar a deslizar, el navegador cancela el toque (pointercancel): ahí arranca el scroll.
document.addEventListener('pointercancel', (e) => {
  const toque = toqueAfuera
  toqueAfuera = null
  const campo = document.activeElement
  if (SISTEMA === 'ios' && toque?.lista && e.pointerType === 'touch' && campo?.matches?.('input, textarea')) campo.blur()
}, { passive: true, capture: true })
document.addEventListener('pointerup', (e) => {
  const toque = toqueAfuera
  toqueAfuera = null
  const campo = document.activeElement
  if (!toque || e.pointerType !== 'touch' || !campo?.matches?.('input, textarea')) return
  if (Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 12) return
  if (campo.contains(e.target) || e.target.closest?.('input, textarea, .composer .field, .search, #sendBtn, #emojiPanel, #emojiBtn, #mencionPanel')) return
  campo.blur()
}, { passive: true, capture: true })

/* ---------------- Visor de fotos (como WhatsApp en el celular) ----------------
   Fondo negro, arriba ← con quién la mandó y cuándo, y descargar; abajo el texto de la foto.
   Doble toque: zoom. Deslizar hacia abajo o "atrás" del celular: cierra. En la PC se ve como antes. */
function abrirVisor(src, { titulo = '', sub = '', texto = '', bajar = true } = {}) {
  const descarga = bajar ? `${src}${src.includes('?') ? '&' : '?'}descargar=1` : ''
  $('#lbFig').innerHTML = `
    <div class="lb-barra">
      <button type="button" class="lb-atras" data-act="lb-close" aria-label="Cerrar">${ic('back')}</button>
      <div class="lb-titulo"><b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
      ${descarga ? `<a class="lb-bajar" href="${descarga}" aria-label="Descargar">${ic('download')}</a>` : ''}
    </div>
    <div class="lb-zona"><img src="${src}" alt="Foto ampliada"></div>
    ${texto ? `<p class="lb-texto">${formatear(texto)}</p>` : ''}
    ${descarga ? `<a class="btn ghost chico lb-bajar-pc" href="${descarga}">${ic('download')}Descargar</a>` : ''}`
  $('#lightbox').hidden = false
  marcarEnHistorial({ nfVisor: true })
}
function ocultarVisor() {
  $('#lightbox').hidden = true
  $('#lbFig').innerHTML = ''
}
function cerrarVisor() {
  if (history.state?.nfVisor) return history.back() // lo cierra popstate
  ocultarVisor()
}

function copiarTexto(texto, aviso) {
  // Primero el método viejo: es sincrónico y anda dentro del iframe del CRM y en el iPhone.
  // El portapapeles moderno puede quedar colgado sin permiso, así que va de respaldo.
  const campo = Object.assign(document.createElement('textarea'), { value: texto, readOnly: true })
  campo.style.cssText = 'position:fixed;opacity:0;top:0;left:0'
  document.body.append(campo)
  campo.select()
  campo.setSelectionRange(0, texto.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {}
  campo.remove()
  if (ok) return toast(aviso)
  navigator.clipboard?.writeText(texto).then(() => toast(aviso), () => toast('No se pudo copiar.'))
}

// Doble toque: zoom (después se mueve con el dedo). Deslizar hacia abajo sin zoom: cierra.
let visorToque = { ultimo: 0, y: 0, x: 0, arrastre: false }
$('#lightbox').addEventListener('pointerdown', (e) => {
  const zona = e.target.closest('.lb-zona')
  if (!zona || e.pointerType !== 'touch') return
  visorToque = { ...visorToque, x: e.clientX, y: e.clientY, arrastre: !zona.classList.contains('zoom') }
})
$('#lightbox').addEventListener('pointermove', (e) => {
  const img = $('#lbFig .lb-zona img')
  if (!visorToque.arrastre || !img) return
  const dy = Math.max(0, e.clientY - visorToque.y)
  img.style.transform = `translateY(${dy}px)`
  $('#lightbox').style.backgroundColor = `rgba(0, 0, 0, ${Math.max(0.35, 1 - dy / 400)})`
})
$('#lightbox').addEventListener('pointerup', (e) => {
  const zona = $('#lbFig .lb-zona')
  const img = zona?.querySelector('img')
  if (!zona || e.pointerType !== 'touch') return
  const dy = e.clientY - visorToque.y
  const arrastraba = visorToque.arrastre
  visorToque.arrastre = false
  if (img) img.style.transform = ''
  $('#lightbox').style.backgroundColor = ''
  if (arrastraba && dy > 110) return cerrarVisor()
  if (Math.hypot(e.clientX - visorToque.x, dy) > 12) return
  const ahora = Date.now()
  if (ahora - visorToque.ultimo < 320) {
    visorToque.ultimo = 0
    const r = zona.getBoundingClientRect()
    const fx = (e.clientX - r.left) / r.width
    const fy = (e.clientY - r.top) / r.height
    zona.classList.toggle('zoom')
    if (zona.classList.contains('zoom')) {
      zona.scrollLeft = fx * zona.scrollWidth - r.width / 2
      zona.scrollTop = fy * zona.scrollHeight - r.height / 2
    }
  } else visorToque.ultimo = ahora
})

/*
 * Deslizar un mensaje hacia la derecha lo responde, como en WhatsApp: la burbuja acompaña al
 * dedo (con freno al pasar el tope), a la izquierda aparece la flecha de responder, al llegar
 * vibra (Android) y al soltar queda la respuesta armada con el teclado abierto.
 */
const TOPE_RESPONDER = 64
let arrastreResp = null
function soltarArrastreResp() {
  const a = arrastreResp
  arrastreResp = null
  if (!a?.icono) return
  a.burbuja.style.transition = `transform 0.28s ${CURVA_IOS}`
  a.burbuja.style.transform = ''
  a.icono.style.transition = 'opacity 0.2s, transform 0.2s'
  a.icono.style.opacity = '0'
  setTimeout(() => {
    a.icono.remove()
    a.burbuja.style.transition = ''
  }, 300)
  if (a.dx >= TOPE_RESPONDER * 0.85 && state.mensajes.has(a.id)) {
    state.respondiendo = a.id
    renderRespuesta()
    $('#msgInput')?.focus() // dentro del toque: el iPhone abre el teclado
  }
}
document.addEventListener('touchstart', (e) => {
  arrastreResp = null
  if (e.touches.length !== 1 || seleccion.activa || sinServidor() || !esPantallaCelular()) return
  const burbuja = e.target.closest?.('#messages .msg')
  const m = burbuja && state.mensajes.get(burbuja.dataset.id)
  if (!m || m.sofia || m.tipo === 'sistema' || m.tipo === 'desconocido') return
  const t = e.touches[0]
  arrastreResp = { burbuja, id: m.id, x: t.clientX, y: t.clientY, dx: 0, eje: null, icono: null, vibro: false }
}, { passive: true })
document.addEventListener('touchmove', (e) => {
  const a = arrastreResp
  if (!a) return
  const t = e.touches[0]
  const dx = t.clientX - a.x
  const dy = t.clientY - a.y
  if (!a.eje) {
    if (Math.hypot(dx, dy) < 8) return
    a.eje = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y'
    if (a.eje === 'y') return (arrastreResp = null) // es scroll: no se toca nada
    const r = a.burbuja.getBoundingClientRect()
    a.icono = Object.assign(document.createElement('span'), { className: 'resp-icono', innerHTML: ic('reply') })
    a.icono.style.top = `${r.top + r.height / 2}px`
    a.base = Math.max(10, r.left - 36)
    document.body.append(a.icono)
    a.burbuja.style.transition = 'none'
  }
  e.preventDefault()
  a.dx = Math.max(0, dx < TOPE_RESPONDER ? dx : TOPE_RESPONDER + (dx - TOPE_RESPONDER) * 0.2)
  const p = Math.min(1, a.dx / TOPE_RESPONDER)
  a.burbuja.style.transform = `translateX(${a.dx}px)`
  a.icono.style.left = `${a.base + a.dx * 0.45}px`
  a.icono.style.opacity = String(p)
  a.icono.style.transform = `translateY(-50%) scale(${0.5 + p * 0.5})`
  const listo = a.dx >= TOPE_RESPONDER * 0.85
  a.icono.classList.toggle('listo', listo)
  if (listo && !a.vibro) navigator.vibrate?.(10)
  a.vibro = listo
}, { passive: false })
for (const tipo of ['touchend', 'touchcancel']) document.addEventListener(tipo, soltarArrastreResp, { passive: true })

/*
 * Celular: mantener apretado un mensaje abre sus opciones (reacciones, responder, copiar…) y
 * mantener apretado un chat de la lista abre las del chat, como en WhatsApp de iPhone y Android.
 * El iPhone no manda "contextmenu" con la pulsación larga, por eso se mide acá.
 */
let toqueLargo = null
let largoHasta = 0
document.addEventListener('pointerdown', (e) => {
  clearTimeout(toqueLargo?.timer)
  toqueLargo = null
  if (e.pointerType !== 'touch' || seleccion.activa || e.target.closest('input, textarea')) return
  const burbuja = e.target.closest('#messages .msg')
  const fila = burbuja ? null : e.target.closest('#chatList [data-chat]')
  if (!burbuja && !fila) return
  const toque = { x: e.clientX, y: e.clientY }
  toque.timer = setTimeout(() => {
    toqueLargo = null
    largoHasta = Date.now() + 800 // el click que llega al soltar no cierra el menú
    getSelection()?.removeAllRanges() // iPhone: que la pulsación no deje una palabra marcada
    navigator.vibrate?.(12)
    document.activeElement?.blur?.()
    if (burbuja) {
      const m = state.mensajes.get(burbuja.dataset.id)
      if (m && m.tipo !== 'desconocido') {
        abrirMenu(m.id, burbuja.getBoundingClientRect(), burbuja.querySelector('[data-opciones]'))
        enfocarMensaje(burbuja)
      }
    } else if (!sinServidor()) {
      abrirMenuChat(fila.dataset.chat, fila.getBoundingClientRect())
      enfocarChat(fila)
    }
  }, 480)
  toqueLargo = toque
}, { passive: true })
document.addEventListener('pointermove', (e) => {
  if (toqueLargo && Math.hypot(e.clientX - toqueLargo.x, e.clientY - toqueLargo.y) > 10) {
    clearTimeout(toqueLargo.timer)
    toqueLargo = null
  }
}, { passive: true })
for (const tipo of ['pointerup', 'pointercancel']) {
  document.addEventListener(tipo, () => {
    clearTimeout(toqueLargo?.timer)
    toqueLargo = null
  }, { passive: true })
}
document.addEventListener('click', (e) => {
  if (Date.now() < largoHasta && !e.target.closest('#menuMsg, #menuChat')) {
    e.stopPropagation()
    e.preventDefault()
  }
}, true)

/*
 * Pulsación larga en un chat de la lista, como WhatsApp.
 * iPhone: el fondo se desenfoca y la fila crece hasta una vista previa del chat (con los
 * últimos mensajes); el menú queda debajo. Tocar la vista previa abre el chat; tocar afuera
 * la achica de vuelta a su fila.
 * Android: la fila queda marcada (verde, con el tilde en la foto) y arriba aparece la barra
 * de íconos (fijar, silenciar, archivar y ⋮ con el resto).
 */
function enfocarChat(fila) {
  const menu = $('#menuChat')
  if (menu.hidden) return
  const id = fila.dataset.chat
  if (SISTEMA === 'android') {
    fila.classList.add('sel-android')
    menu.classList.add('foco', 'barra-android', 'ver-sil') // en el ⋮ los tiempos de silencio van a la vista
    const orden = ['fijar', 'ver-silencio', 'activar-sonido', 'archivar']
    const items = [...menu.querySelectorAll(':scope > .item')]
    const resto = items.filter((b) => !orden.includes(b.dataset.chatAct || b.dataset.act))
    for (const clave of orden) {
      const b = items.find((x) => (x.dataset.chatAct || x.dataset.act) === clave)
      if (!b) continue
      b.title = b.textContent.trim()
      b.setAttribute('aria-label', b.title)
      if (clave === 'ver-silencio') b.dataset.act = 'menu-mas' // en Android abre la lista con los tiempos
      menu.append(b)
    }
    const lista = document.createElement('div')
    lista.className = 'mas-lista'
    lista.append(...resto)
    menu.insertAdjacentHTML('beforeend', `<button class="item" role="menuitem" data-act="menu-mas" aria-label="Más opciones">${ic('kebab')}</button>`)
    menu.append(lista)
    menu.insertAdjacentHTML('afterbegin', `<button class="item cerrar-foco" role="menuitem" data-act="cerrar-foco" aria-label="Cerrar">${ic('back')}</button><span class="sel-cuenta">1</span>`)
    Object.assign(menu.style, { left: '0px', top: '0px', bottom: '' })
    return
  }

  const c = state.chats.get(id)
  const r = fila.getBoundingClientRect()
  const fondo = document.createElement('div')
  fondo.id = 'focoFondo'
  fondo.className = 'previa'
  const tarjeta = document.createElement('div')
  tarjeta.className = 'previa-chat'
  tarjeta.dataset.chat = id // tocarla abre el chat (lo maneja el click general)
  tarjeta.innerHTML = `<div class="previa-cab"><b>${esc(tituloChat(c))}</b></div>
    <div class="previa-cuerpo" inert><div class="msg-list previa-lista"><div class="sys">Cargando…</div></div></div>`
  fondo.append(tarjeta)
  document.body.append(fondo)
  menu.classList.add('foco', 'previa')

  // Medidas finales: la vista previa arriba y el menú debajo, todo adentro de la pantalla.
  const margen = Math.round(innerWidth * 0.03)
  const sep = 10
  const ancho = Math.round(innerWidth * 0.72)
  menu.style.maxHeight = `${Math.round(innerHeight * 0.5)}px`
  const altoMenu = menu.offsetHeight
  const alto = Math.max(140, Math.min(Math.round(innerHeight * 0.42), innerHeight - altoMenu - sep - margen * 3))
  const arriba = Math.max(margen * 2, Math.min(r.top - alto / 3, innerHeight - margen - altoMenu - sep - alto))
  Object.assign(tarjeta.style, { left: `${margen}px`, top: `${arriba}px`, width: `${ancho}px`, height: `${alto}px` })
  Object.assign(menu.style, { left: `${margen}px`, top: `${arriba + alto + sep}px`, bottom: '' })
  // Sale de la fila: arranca con el tamaño y el lugar de la fila y crece hasta su lugar.
  tarjeta.style.transformOrigin = 'top left'
  tarjeta.style.transform = desdeFila(r, tarjeta)
  tarjeta.dataset.desde = JSON.stringify({ top: r.top, left: r.left, width: r.width, height: r.height })
  requestAnimationFrame(() => requestAnimationFrame(() => tarjeta.classList.add('abierta')))

  // Los últimos mensajes: los de esta sesión si ya se abrió, si no se piden.
  const dibujar = (mensajes) => {
    if (!fondo.isConnected || !mensajes) return
    const ultimos = mensajes.slice(-25)
    // msgHtml arma las direcciones de los archivos con el chat abierto: se presta un momento.
    const abierto = state.activo
    state.activo = id
    let lado = null
    const html = ultimos.map((m) => {
      const actual = `${m.deMi ? 'out' : 'in'}:${firmanteDe(m)}`
      const h = msgHtml(m, actual !== lado)
      lado = actual
      return h
    }).join('')
    state.activo = abierto
    const lista = tarjeta.querySelector('.previa-lista')
    lista.innerHTML = html || '<div class="sys">Sin mensajes</div>'
    const cuerpo = tarjeta.querySelector('.previa-cuerpo')
    cuerpo.scrollTop = cuerpo.scrollHeight
  }
  const guardado = leidosEnSesion.get(id)
  if (guardado) dibujar(guardado.mensajes)
  else pedirPagina(id).then((p) => dibujar(p.pagina?.mensajes))
}

/** transform que lleva la tarjeta (ya ubicada en su lugar final) al rectángulo de la fila. */
function desdeFila(r, tarjeta) {
  const t = tarjeta.getBoundingClientRect()
  return `translate(${r.left - t.left}px, ${r.top - t.top}px) scale(${r.width / t.width}, ${r.height / t.height})`
}

/** Cierra la vista previa del chat achicándola hacia su fila (si sigue a la vista). */
function cerrarPreviaChat() {
  const fondo = $('#focoFondo.previa')
  if (!fondo) return
  fondo.id = '' // ya no es "el" fondo: otro menú puede abrir el suyo mientras este se va
  fondo.classList.add('cerrando')
  const tarjeta = fondo.querySelector('.previa-chat')
  const fila = tarjeta && document.querySelector(`#chatList [data-chat="${CSS.escape(tarjeta.dataset.chat)}"]`)
  if (tarjeta && fila && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    tarjeta.classList.remove('abierta')
    tarjeta.style.transform = desdeFila(fila.getBoundingClientRect(), tarjeta)
    tarjeta.style.opacity = '0'
    setTimeout(() => fondo.remove(), 260)
  } else fondo.remove()
}

/*
 * Pulsación larga en un mensaje, como WhatsApp: el fondo se desenfoca, el mensaje queda nítido,
 * las reacciones van en una píldora arriba y el menú abajo. El mensaje que se ve es una copia
 * (no se puede tocar); tocar el fondo cierra todo.
 */
function enfocarMensaje(burbuja) {
  const menu = $('#menuMsg')
  if (menu.hidden) return
  const reac = menu.querySelector('.reac-bar')
  const r = burbuja.getBoundingClientRect()
  const fondo = document.createElement('div')
  fondo.id = 'focoFondo'
  const copia = burbuja.cloneNode(true)
  copia.removeAttribute('data-id')
  copia.inert = true
  copia.classList.add('msg-foco')
  // Dentro de una .msg-list, para que la copia tenga el mismo tamaño de letra y la hora en su lugar.
  const lista = document.createElement('div')
  lista.className = 'msg-list foco-lista'
  lista.append(copia)
  fondo.append(lista)
  document.body.append(fondo)
  menu.classList.add('foco')

  const margen = 8
  const sep = 8
  const encuadrar = (ancho, desde) => Math.max(margen, Math.min(desde, innerWidth - ancho - margen))
  const mia = burbuja.classList.contains('out')

  if (SISTEMA === 'android') {
    // Android: el mensaje queda en su lugar marcado en verde, arriba la barra de íconos
    // (en lugar del encabezado del chat) y las reacciones en una píldora sobre el mensaje.
    fondo.classList.add('android')
    const marca = document.createElement('div')
    marca.className = 'foco-marca'
    Object.assign(marca.style, { top: `${r.top - 3}px`, height: `${r.height + 6}px` })
    fondo.prepend(marca)
    Object.assign(copia.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px` })
    menu.classList.add('barra-android')
    // Como WhatsApp de Android: responder, destacar, eliminar, copiar y reenviar como íconos; el resto en ⋮.
    const orden = ['responder', 'destacar', 'eliminar-msg', 'copiar', 'reenviar']
    const barra = [...menu.querySelectorAll(':scope > .item')]
    for (const act of orden) {
      const b = barra.find((x) => x.dataset.act === act)
      if (b) {
        b.title = b.textContent.trim()
        b.setAttribute('aria-label', b.title)
        menu.append(b)
      }
    }
    const resto = barra.filter((b) => !orden.includes(b.dataset.act))
    if (resto.length) {
      const lista = document.createElement('div')
      lista.className = 'mas-lista'
      lista.append(...resto)
      menu.insertAdjacentHTML('beforeend', `<button class="item" role="menuitem" data-act="menu-mas" aria-label="Más opciones">${ic('kebab')}</button>`)
      menu.append(lista)
    }
    menu.insertAdjacentHTML('afterbegin', `<button class="item cerrar-foco" role="menuitem" data-act="cerrar-foco" aria-label="Cerrar">${ic('back')}</button>`)
    Object.assign(menu.style, { left: '0px', top: '0px', bottom: '' })
    if (reac) {
      const altoBarra = menu.offsetHeight
      let arribaReac = r.top - sep - reac.offsetHeight
      if (arribaReac < altoBarra + margen) arribaReac = r.bottom + sep
      reac.style.left = `${encuadrar(reac.offsetWidth, mia ? r.right - reac.offsetWidth : r.left)}px`
      reac.style.top = `${arribaReac}px`
    }
    return
  }

  // iPhone: arriba lo de todos los días y el resto en "Más…", como el menú de WhatsApp.
  const items = [...menu.querySelectorAll(':scope > .item')]
  const principal = (b) => b.tagName === 'A' || ['responder', 'reenviar', 'copiar', 'eliminar-msg'].includes(b.dataset.act)
  const extras = items.filter((b) => !principal(b))
  if (extras.length > 1) {
    extras.forEach((b) => b.classList.add('item-mas'))
    const eliminar = menu.querySelector('[data-act="eliminar-msg"]')
    if (eliminar) menu.append(eliminar)
    menu.insertAdjacentHTML('beforeend', `<hr class="mas-sep"><button class="item" role="menuitem" data-act="menu-mas">${ic('more')}Más…</button>`)
  }

  const altoReac = reac?.offsetHeight || 0
  const altoMenu = menu.offsetHeight
  const izqReacDe = () => encuadrar(reac.offsetWidth, mia ? r.right - reac.offsetWidth : r.left)

  // Mensaje largo que no entra entre las reacciones y el menú: como WhatsApp, el menú queda
  // fijo abajo y las reacciones con el mensaje se deslizan para leerlo entero.
  if (r.height > innerHeight - margen * 2 - altoReac - altoMenu - sep * 3) {
    const scroll = document.createElement('div')
    scroll.className = 'foco-scroll'
    scroll.style.padding = `${margen}px 0 ${altoMenu + margen + sep}px`
    if (reac) {
      reac.style.marginLeft = `${izqReacDe()}px`
      scroll.append(reac) // fuera del menú, para que se deslice con el mensaje
    }
    Object.assign(copia.style, { width: `${r.width}px`, marginLeft: `${r.left}px`, marginTop: `${sep}px` })
    scroll.append(lista)
    fondo.append(scroll)
    fondo.classList.add('largo')
    menu.style.left = `${encuadrar(menu.offsetWidth, mia ? r.right - menu.offsetWidth : r.left)}px`
    menu.style.top = `${innerHeight - margen - altoMenu}px`
    menu.style.bottom = ''
    return
  }
  const altoMsg = r.height
  // El mensaje se corre lo justo para que entren las reacciones arriba y el menú abajo.
  let arriba = Math.min(r.top, innerHeight - margen - altoMenu - sep - altoMsg)
  arriba = Math.max(arriba, margen + altoReac + sep)
  Object.assign(copia.style, { top: `${arriba}px`, left: `${r.left}px`, width: `${r.width}px` })

  const izqMenu = encuadrar(menu.offsetWidth, mia ? r.right - menu.offsetWidth : r.left)
  menu.style.left = `${izqMenu}px`
  menu.style.top = `${arriba + altoMsg + sep}px`
  menu.style.bottom = ''
  if (reac) {
    reac.style.left = `${izqReacDe() - izqMenu}px`
    reac.style.top = `${-(altoMsg + sep * 2 + altoReac)}px`
  }
}

/*
 * Pulsación larga abierta (iPhone): arrastrar el mensaje para arriba o para abajo lo cierra,
 * como WhatsApp. Si el mensaje es largo, primero se desliza; se cierra al tirar más allá del
 * principio o del final. Va con eventos de toque porque mientras se desliza el navegador
 * corta los de puntero.
 */
let arrastreFoco = null
const CIERRE_ARRASTRE = 70
function moverFoco(px) {
  const fondo = $('#focoFondo')
  if (!fondo) return
  const transform = px ? `translateY(${px}px)` : ''
  for (const el of [fondo.querySelector('.foco-lista'), $('#menuMsg')]) {
    if (!el) continue
    el.style.transition = px ? 'none' : 'transform 0.2s ease-out'
    el.style.transform = transform
  }
}
document.addEventListener('touchstart', (e) => {
  arrastreFoco = null
  const fondo = e.target.closest?.('#focoFondo')
  if (!fondo || fondo.classList.contains('android') || e.target.closest('.reac-bar')) return
  arrastreFoco = { y: e.touches[0].clientY, scroll: fondo.querySelector('.foco-scroll'), tirado: 0 }
}, { passive: true })
document.addEventListener('touchmove', (e) => {
  if (!arrastreFoco) return
  const dy = e.touches[0].clientY - arrastreFoco.y
  const sc = arrastreFoco.scroll
  let tirado = dy
  if (sc) {
    const arriba = sc.scrollTop <= 0
    const abajo = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1
    // Mensaje largo: mientras haya para leer, se desliza normal.
    tirado = (arriba && dy > 0) || (abajo && dy < 0) ? dy : 0
    if (!tirado) arrastreFoco.y = e.touches[0].clientY
  }
  arrastreFoco.tirado = tirado
  moverFoco(tirado * 0.6)
}, { passive: true })
document.addEventListener('touchend', () => {
  const a = arrastreFoco
  arrastreFoco = null
  if (!a) return
  if (Math.abs(a.tirado) > CIERRE_ARRASTRE) {
    largoHasta = Date.now() + 400 // el toque que termina el arrastre no abre nada de abajo
    cerrarMenu()
  } else moverFoco(0)
}, { passive: true })
