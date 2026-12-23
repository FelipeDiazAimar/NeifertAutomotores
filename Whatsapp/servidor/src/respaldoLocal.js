/*
 * Respaldo LOCAL: el que alguien baja a mano con "Exportar todos los chats" (todos los chats, con o sin
 * archivos) y guarda en la PC o en un disco. Es distinto del respaldo automático en la nube
 * (respaldoMensajes.js, R2), que si falla solo avisa al admin.
 *
 * Cada vez que se pide una exportación completa (al tocar el botón, sin esperar a que termine) se anota en la base (wa.estado, clave
 * "respaldo_local"): cuándo, quién, cuántos chats y mensajes y hasta qué mensaje llega, y se dan por
 * hechas las alertas pendientes. Si
 * pasan más de WA_RESPALDO_LOCAL_AVISO_DIAS (7) sin ninguno, se crea una alerta del CRM para
 * admin, dueño y a quienes se hayan marcado en el panel, una vez por semana.
 *
 * Sale en partes (varios .enc, cada uno sirve solo). Cada PC (navegador) lleva el suyo, así las
 * copias quedan enteras en cada una. Lo que falta queda en `enCurso`: si se apaga la PC que lo bajaba, o el
 * servidor, después se sigue ahí con las partes que faltan.
 *
 * Los respaldos locales pueden solaparse entre sí (cada uno repite un poco del anterior, a
 * propósito): "Importar respaldo" (importar.js) los junta sin duplicar ni perder mensajes.
 */
import crypto from 'node:crypto'
import { MAX_HISTORIAL, almacenDeEstado } from './historialRespaldos.js'
import { destinatariosAviso, avisarUsuarios } from './respaldoMensajes.js'
import * as crm from './crm.js'
import { log } from './eventos.js'

const CLAVE = 'respaldo_local'
const DIA_MS = 86400e3
const AVISO_DIAS = () => (Number(process.env.WA_RESPALDO_LOCAL_AVISO_DIAS) > 0 ? Number(process.env.WA_RESPALDO_LOCAL_AVISO_DIAS) : 7)

const COMO = 'Bajalo desde una computadora: WhatsApp → Conexión → Exportar todos los chats (con la ventana angosta: menú ••• → Descargar respaldo), y esperá a que la barra llegue al final.'

// Lo que cada respaldo repite del anterior, para que no quede ningún hueco entre los dos.
const SOLAPE_SEG = 2 * 86400

const VACIO = { ultimo: null, vigilarDesde: null, ultimoAviso: null, historial: [] }

const almacenPorDefecto = almacenDeEstado(CLAVE)

const leerTodo = async (almacen) => ({ ...VACIO, ...(await almacen.leer()) })

// Todo se guarda en un solo valor (leer, cambiar, guardar): de a uno, para que no se pisen.
let fila = Promise.resolve()
const enFila = (fn) => {
  const turno = fila.then(fn)
  fila = turno.catch(() => {})
  return turno
}

/** Estado para el panel. */
export async function vistaRespaldoLocal({ almacen = almacenPorDefecto, ahora = new Date() } = {}) {
  const { enCurso: _, ...e } = await leerTodo(almacen)
  const referencia = e.ultimo || e.vigilarDesde
  const dias = referencia ? (ahora - new Date(referencia)) / DIA_MS : null
  return { ...e, avisoDias: AVISO_DIAS(), atrasado: dias !== null && dias > AVISO_DIAS(), diasSinRespaldo: dias === null ? null : Math.floor(dias) }
}

/**
 * Anota un respaldo local pedido y cierra las alertas pendientes. `datos`: { usuario, chats, mensajes, conArchivos, hasta }
 * (`hasta`: fecha, en segundos, del último mensaje que entró). Nunca tira: si no se puede
 * anotar o cerrar las alertas, la descarga sigue igual; solo queda en el registro.
 */
export async function registrarRespaldoLocal(datos, { almacen = almacenPorDefecto, ahora = new Date(), rest = crm.rest, configurado = crm.CRM_CONFIGURADO } = {}) {
  try {
    const registro = {
      ts: ahora.toISOString(),
      usuario: String(datos.usuario || '').slice(0, 80) || null,
      chats: datos.chats || 0,
      mensajes: datos.mensajes || 0,
      conArchivos: !!datos.conArchivos,
      archivos: datos.archivos || 0,
      cifrado: !!datos.cifrado,
      hasta: datos.hasta || null,
      desde: datos.desde || null,
      pc: datos.pc || null,
      completo: false,
    }
    await enFila(async () => {
      const e = await leerTodo(almacen)
      await almacen.guardar({ ...e, ultimo: registro.ts, ultimoAviso: null, historial: [registro, ...e.historial].slice(0, MAX_HISTORIAL) })
    })
    log('ok', 'Respaldo local registrado', `${registro.chats} chats · ${registro.mensajes} mensajes${registro.usuario ? ` · ${registro.usuario}` : ''}`)
    if (configurado) await cerrarAlertas(ahora, rest)
    return registro
  } catch (err) {
    log('aviso', 'No se pudo anotar el respaldo local', err.message)
    return null
  }
}

/**
 * Desde qué fecha (en segundos) tiene que salir el próximo respaldo de esa PC: 2 días antes de donde llegó el
 * último que terminó de bajarse ahí (los de otras PCs no cuentan: esa no tiene los archivos). 0 = todo (todavía no terminó ninguno, o no se pudo leer el historial). Los
 * anotados sin `completo` son de antes, cuando solo se anotaban al terminar.
 */
export async function desdeRespaldoLocal(pc, { almacen = almacenPorDefecto } = {}) {
  try {
    const e = await leerTodo(almacen)
    const anterior = e.historial.find((h) => h.completo !== false && h.hasta && h.pc === pc)
    return anterior ? Math.max(0, anterior.hasta - SOLAPE_SEG) : 0
  } catch (err) {
    log('aviso', 'No se pudo leer el respaldo anterior: sale completo', err.message)
    return 0
  }
}

/** La descarga anotada en `ts` terminó entera: recién ahí sirve de base para la siguiente. Nunca tira. */
export async function completarRespaldoLocal(ts, { archivos = 0 } = {}, { almacen = almacenPorDefecto } = {}) {
  try {
    await enFila(async () => {
      const e = await leerTodo(almacen)
      await almacen.guardar({ ...e, historial: e.historial.map((h) => (h.ts === ts ? { ...h, archivos, completo: true } : h)) })
    })
  } catch (err) {
    log('aviso', 'No se pudo anotar que la descarga del respaldo terminó', err.message)
  }
}

/* ---------------- En partes ---------------- */

export const PARTE_BYTES = 500e6
const MINUTO = 60

/**
 * Corta los mensajes por fecha en partes de hasta `tope` bytes de archivos: [{ desde, hasta, bytes }], en
 * segundos, `hasta` sin incluir. Nunca corta un minuto al medio: al cargar, dos mensajes iguales del mismo
 * minuto en archivos distintos se toman por el mismo.
 */
export function partirRespaldo(mensajes, desde = 0, tope = PARTE_BYTES) {
  const porMinuto = new Map()
  for (const m of mensajes) {
    const minuto = Math.floor((m.ts || 0) / MINUTO) * MINUTO
    porMinuto.set(minuto, (porMinuto.get(minuto) || 0) + (m.media?.estado === 'ok' ? m.media.tamano || 0 : 0))
  }
  const partes = [{ desde, hasta: desde, bytes: 0 }]
  for (const [minuto, bytes] of [...porMinuto].sort((a, b) => a[0] - b[0])) {
    let p = partes.at(-1)
    if (p.bytes && bytes && p.bytes + bytes > tope) {
      p.hasta = minuto
      partes.push((p = { desde: minuto, hasta: minuto, bytes: 0 }))
    }
    p.bytes += bytes
    p.hasta = minuto + MINUTO
  }
  return partes
}

// Los respaldos a medio bajar, uno por persona y PC (`usuario|pc`). En memoria (el avance los mira todo el tiempo) y en la base.
const memoria = new WeakMap()
function enCurso(almacen) {
  if (!memoria.has(almacen)) {
    const lectura = leerTodo(almacen).then((e) => e.enCurso || {})
    lectura.catch(() => memoria.delete(almacen))
    memoria.set(almacen, lectura)
  }
  return memoria.get(almacen)
}
const guardarEnCurso = async (almacen) => {
  const pendientes = await enCurso(almacen)
  return enFila(async () => almacen.guardar({ ...(await leerTodo(almacen)), enCurso: pendientes }))
}

/** Los respaldos que esa persona tiene sin terminar, uno por PC. */
export async function respaldosPendientes(usuarioId, { almacen = almacenPorDefecto } = {}) {
  return Object.values(await enCurso(almacen)).filter((r) => r.usuarioId === usuarioId)
}

// Los que nadie siguió (una PC que ya no se usa) se olvidan.
const VENCE_MS = 60 * DIA_MS

/** Empieza uno nuevo. `pc`: el navegador que lo baja, el único que lo puede seguir. */
export async function empezarRespaldo(datos, { almacen = almacenPorDefecto, ahora = Date.now() } = {}) {
  const { usuarioId, ts, pc, desde, total, partes } = datos
  const respaldo = { id: crypto.randomBytes(16).toString('hex'), usuarioId, ts, pc, desde, total, partes, hechas: [], archivos: 0 }
  const pendientes = await enCurso(almacen)
  for (const [clave, r] of Object.entries(pendientes)) if (ahora - new Date(r.ts) > VENCE_MS) delete pendientes[clave]
  pendientes[`${usuarioId}|${pc}`] = respaldo
  await guardarEnCurso(almacen)
  return respaldo
}

/** La parte `n` terminó de bajarse. Con la última, el respaldo queda completo. Nunca tira. */
export async function anotarParte(respaldo, n, { archivos = 0 } = {}, { almacen = almacenPorDefecto } = {}) {
  try {
    if (respaldo.hechas.includes(n)) return
    const pendientes = await enCurso(almacen)
    respaldo.hechas.push(n)
    respaldo.archivos += archivos
    if (respaldo.hechas.length === respaldo.partes.length) {
      delete pendientes[`${respaldo.usuarioId}|${respaldo.pc}`]
      await completarRespaldoLocal(respaldo.ts, { archivos: respaldo.archivos }, { almacen })
    }
    await guardarEnCurso(almacen)
  } catch (err) {
    log('aviso', 'No se pudo anotar una parte del respaldo', err.message)
  }
}

/** Marca como hechas las alertas de respaldo local que seguían pendientes. */
async function cerrarAlertas(ahora, rest) {
  const filtro = `hecha=eq.false&titulo=like.${encodeURIComponent('*respaldo local de WhatsApp')}`
  try {
    await rest(`alertas?${filtro}`, { metodo: 'PATCH', cuerpo: { hecha: true, hecha_en: ahora.toISOString() } })
  } catch (err) {
    log('aviso', 'No se pudieron cerrar las alertas del respaldo local', err.message)
  }
}

/**
 * Una vuelta: si hace más de 7 días que no se baja un respaldo local, avisa (una vez por semana).
 * Si todavía no hay ninguno anotado, cuenta desde la primera vez que se revisó: no avisa de
 * golpe el día que se instala.
 */
export async function revisarRespaldoLocal({ almacen = almacenPorDefecto, ahora = new Date(), rest = crm.rest, configurado = crm.CRM_CONFIGURADO } = {}) {
  const anotar = (datos) => enFila(async () => almacen.guardar({ ...(await leerTodo(almacen)), ...datos }))
  let e = await leerTodo(almacen)
  if (!e.vigilarDesde) {
    e = { ...e, vigilarDesde: ahora.toISOString() }
    await anotar({ vigilarDesde: e.vigilarDesde })
  }
  const hace = (iso) => (iso ? ahora - new Date(iso) : Infinity)
  const sinRespaldo = hace(e.ultimo || e.vigilarDesde)
  if (sinRespaldo <= AVISO_DIAS() * DIA_MS || hace(e.ultimoAviso) < AVISO_DIAS() * DIA_MS) return { avisado: 0 }

  log('error', 'Falta el respaldo local', `Hace ${Math.floor(sinRespaldo / DIA_MS)} días que nadie baja los chats (Exportar todos los chats)`)
  if (!configurado) return { avisado: 0 }
  const ultimo = e.ultimo ? new Date(e.ultimo).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : null
  const descripcion = ultimo
    ? `El último respaldo local de los chats se hizo el ${ultimo}. ${COMO}`
    : `Todavía no se registró ningún respaldo local de los chats. ${COMO}`
  const usuarios = destinatariosAviso(await rest('usuarios?select=id,rol&activo=eq.true'))
  const avisado = await avisarUsuarios(usuarios, { titulo: `Hace más de ${AVISO_DIAS()} días que no se hace el respaldo local de WhatsApp`, descripcion }, ahora, rest)
  await anotar({ ultimoAviso: ahora.toISOString() })
  return { avisado }
}

let vigilando = false
/** Revisa a los 3 minutos de arrancar y después cada hora. */
export function vigilarRespaldoLocal() {
  if (vigilando) return
  vigilando = true
  const vuelta = () => revisarRespaldoLocal().catch((err) => log('aviso', 'No se pudo revisar el respaldo local', err.message))
  setTimeout(vuelta, 3 * 60e3).unref()
  setInterval(vuelta, 3600e3).unref()
}
