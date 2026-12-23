/*
 * Copia del registro de actividad en la base (wa.estado, clave "registro"), para poder verlo desde el CRM
 * con esta PC apagada o sin internet (src/server/whatsappLectura.js del CRM). Los archivos de data/logs
 * siguen siendo el registro completo: a la base van solo las últimas MAX_NUBE entradas.
 *
 * Una PC a la que se le cortó la luz no puede avisar nada: mientras está caída, el CRM lo deduce del último
 * latido (nube.js); y al volver, diagnosticoArranque() anota cuánto estuvo caída y qué se sabe del motivo.
 */
import os from 'node:os'
import { alRegistrar, ultimosLogs } from './eventos.js'
import { guardarEstadoNube } from './nube.js'

const MAX_NUBE = 300
const ESPERA_MS = 5_000
const REINTENTO_MS = 30_000

export const CIERRE = 'Cerrando el servicio'
export const ARRANQUE = 'Panel listo'

let timer = null
let guardar = guardarEstadoNube

/** Guarda ya la copia (al cerrar o antes de caerse). Tira si no se pudo. */
export async function guardarRegistro() {
  clearTimeout(timer)
  timer = null
  await guardar('registro', { ts: Date.now(), host: os.hostname(), items: ultimosLogs().slice(0, MAX_NUBE) })
}

// Si falla no se anota en el registro (cada intento sumaría una entrada): se reintenta hasta que vuelva la base.
function programar(ms = ESPERA_MS) {
  timer ??= setTimeout(() => {
    timer = null
    guardarRegistro().catch(() => programar(REINTENTO_MS))
  }, ms)
  timer.unref?.()
}

/** Desde acá, cada entrada nueva se copia a la base (en tandas). */
export function copiarRegistroALaNube({ guardarEn = guardarEstadoNube } = {}) {
  guardar = guardarEn
  alRegistrar(() => programar())
  programar()
}

export function duracion(ms) {
  const min = Math.round(ms / 60e3)
  if (min < 1) return 'menos de 1 minuto'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ${min % 60} min`
  return `${Math.floor(h / 24)} días ${h % 24} h`
}

/**
 * Qué pasó con la corrida anterior. `items`: el registro al arrancar (lo más nuevo primero), antes de anotar
 * nada; `latido`: ts del último latido en la base; `encendidaDesde`: cuándo arrancó Windows.
 * Devuelve { nivel, texto, detalle }, o null si no hay corrida anterior.
 */
export function diagnosticoArranque({ items, latido = 0, encendidaDesde, ahora = Date.now() }) {
  if (!items.length) return null
  const cierre = items.find((l) => l.texto === CIERRE || l.texto.startsWith(ARRANQUE))
  const ultima = Math.max(items[0].ts, latido || 0)
  const caido = duracion(ahora - ultima)
  if (cierre?.texto === CIERRE) {
    return { nivel: 'info', texto: 'El servidor volvió a encenderse', detalle: `Estuvo apagado ${caido} · se había cerrado bien${cierre.detalle ? `: ${cierre.detalle}` : ''}` }
  }
  const hora = (ts) => new Date(ts).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium', hour12: false })
  const causa = encendidaDesde > ultima
    ? `La PC se reinició, se apagó o se quedó sin luz (Windows arrancó el ${hora(encendidaDesde)})`
    : 'Windows no se reinició: se cerró la app, falló el servidor, o la PC se apagó con el inicio rápido de Windows'
  return { nivel: 'error', texto: 'El servidor se había cortado de golpe', detalle: `Última señal: ${hora(ultima)} · estuvo caído ${caido} · ${causa}` }
}
