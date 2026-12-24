/**
 * Mensaje masivo: un mismo texto a varios chats de la bandeja, programado y de a uno.
 *
 * El ritmo es más lento que el del bot de grupos (15 a 45 s): acá los destinos son clientes, y
 * WhatsApp puede bloquear el número por envíos masivos (docs/OPERACION.md § 10). Solo va a chats
 * que ya existen, y si WhatsApp rechaza la línea o fallan varios seguidos se frena solo.
 *
 * Todo queda guardado (meta.masivos): si se apaga la PC, al volver sigue por donde iba.
 */
import crypto from 'node:crypto'
import { conTope } from './alertas.js'
import { existeChat, listarMensajes, meta, nombreDe, pnDeLid, setMeta } from './almacen.js'
import { comoUsuario, puedeEscribir } from './auth.js'
import { emitir, log } from './eventos.js'

export const RITMO = {
  pausaMin: [0.75, 1.75], // minutos entre un mensaje y el siguiente, al azar (unas 3 h para 120)
  cada: 15, // cada tantos mensajes...
  descansoMin: [4, 7], // ...una pausa más larga
  desde: 9, // hora del día en que puede empezar a mandar
  hasta: 21, // y en la que deja de mandar hasta el otro día
}
const MAX_ERRORES_SEGUIDOS = 3
const CONSERVAR = 5 // terminados o detenidos que quedan en la lista
const MIRAR_MS = 10_000

const azarMin = ([min, max]) => (min + Math.random() * (max - min)) * 60_000
const lista = () => meta().masivos || []
const error = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status })

const vista = ({ destinos, ...c }) => ({
  ...c,
  total: destinos.length,
  enviados: destinos.filter((d) => d.estado === 'enviado').length,
  errores: destinos.filter((d) => d.estado === 'error').length,
})
export const listarMasivos = () => ({ ritmo: RITMO, lista: lista().map(vista) })

function guardar(nueva = lista()) {
  let otros = 0
  setMeta({ masivos: nueva.filter((c) => c.estado === 'activo' || ++otros <= CONSERVAR) })
  emitir('masivos', (usuario) => (puedeEscribir(usuario) ? listarMasivos() : undefined))
}

export function crearMasivo({ texto, destinos, inicio } = {}, usuario = null, ahora = Date.now()) {
  const t = String(texto || '').trim()
  if (!t) throw error('Falta el mensaje')
  if (t.length > 4000) throw error('El mensaje es demasiado largo')
  const ids = [...new Set([].concat(destinos || []))].filter(existeChat)
  if (!ids.length) throw error('Elegí al menos un chat')
  const cuando = inicio ? Number(inicio) : ahora
  if (!Number.isFinite(cuando)) throw error('La fecha de inicio no es válida')
  const c = {
    id: crypto.randomUUID(),
    texto: t,
    inicio: Math.max(cuando, ahora),
    por: usuario ? { id: usuario.id, nombre: usuario.nombre } : null,
    estado: 'activo',
    destinos: ids.map((id) => ({ id })),
  }
  guardar([c, ...lista()])
  return vista(c)
}

export function cambiarMasivo(id, accion) {
  const c = lista().find((x) => x.id === id)
  if (!c) throw error('Ese mensaje masivo ya no está', 404)
  if (c.estado === 'listo') throw error('Ya terminó')
  if (!['detener', 'seguir'].includes(accion)) throw error('Acción inválida')
  c.estado = accion === 'seguir' ? 'activo' : 'detenido'
  c.motivo = null
  if (accion === 'seguir') c.erroresSeguidos = 0
  guardar()
  return vista(c)
}

/** Frena todo lo que esté en curso (por ejemplo, si WhatsApp rechaza la línea). Se sigue a mano. */
export function frenarMasivos(motivo) {
  const activos = lista().filter((c) => c.estado === 'activo')
  if (!activos.length) return
  for (const c of activos) Object.assign(c, { estado: 'detenido', motivo })
  guardar()
  log('error', 'Mensaje masivo detenido', motivo)
}

const mismoDia = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()
const enviadosHoy = (ahora) => lista().reduce((n, c) => n + c.destinos.filter((d) => d.ts && mismoDia(d.ts, ahora)).length, 0)

let enviando = false
/** Una vuelta: manda como mucho un mensaje, si ya toca. */
export async function vueltaMasivos({ conectado, enviarTexto, ahora = Date.now() }) {
  if (enviando || !conectado() || ahora < (meta().masivosProximo || 0)) return
  const hora = new Date(ahora).getHours()
  if (hora < RITMO.desde || hora >= RITMO.hasta) return
  // El más viejo primero: de a un masivo por vez, así dos juntos no duplican el ritmo.
  const c = lista().filter((x) => x.estado === 'activo' && x.inicio <= ahora).at(-1)
  if (!c) return

  enviando = true
  try {
    const d = c.destinos.find((x) => !x.estado)
    const jid = pnDeLid(d.id) || d.id // el chat pudo pasar a su número desde que se programó
    const yaLoTiene = listarMensajes(jid).some((m) => m.deMi && m.texto === c.texto && m.ts * 1000 >= c.inicio - 1000)
    if (yaLoTiene) d.estado = 'enviado'
    else if (!existeChat(jid)) d.estado = 'error'
    else {
      // Se anota antes de mandar: si se corta justo ahí, nadie lo recibe dos veces.
      Object.assign(d, { estado: 'enviado', ts: ahora })
      const descansa = enviadosHoy(ahora) % RITMO.cada === 0
      setMeta({ masivosProximo: ahora + azarMin(descansa ? RITMO.descansoMin : RITMO.pausaMin) })
      try {
        await conTope(comoUsuario(c.por, () => enviarTexto(jid, c.texto)))
        c.erroresSeguidos = 0
      } catch (err) {
        d.estado = 'error'
        c.erroresSeguidos = (c.erroresSeguidos || 0) + 1
        log('aviso', 'No salió un mensaje masivo', `${nombreDe(jid)} · ${err.message}`)
      }
    }
    if (c.destinos.every((x) => x.estado)) {
      c.estado = 'listo'
      const v = vista(c)
      log('ok', 'Mensaje masivo terminado', `${v.enviados} enviados${v.errores ? ` · ${v.errores} no salieron` : ''}`)
    } else if (c.erroresSeguidos >= MAX_ERRORES_SEGUIDOS) {
      return frenarMasivos(`Fallaron ${MAX_ERRORES_SEGUIDOS} envíos seguidos. Revisá la línea antes de seguir.`)
    }
    guardar()
  } finally {
    enviando = false
  }
}

export function vigilarMasivos(deps) {
  setInterval(() => vueltaMasivos(deps).catch((err) => log('error', 'Error en el mensaje masivo', err.message)), MIRAR_MS).unref()
}
