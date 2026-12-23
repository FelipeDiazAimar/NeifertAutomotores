/*
 * Respaldos locales que se están bajando en este momento, uno por PC (`pc`: el navegador), para mostrar el
 * avance al volver a entrar y para pausarlos si se cierra la sesión del CRM.
 *
 * Pausar es dejar de mandar: el navegador sigue con la descarga abierta. Mientras tanto va un `latido`
 * cada tanto, porque Cloudflare corta una respuesta que queda callada.
 */
export const LATIDO_MS = 20_000
// Sin que salga un solo byte durante este tiempo, la PC que descargaba ya no está (se cortó la luz).
export const TRABADA_MS = 120_000
const vivas = new Map()

/**
 * `id` lo inventa el navegador: con él, el CRM la pausa. `avisar()` manda el avance a esa PC, `cortar()` cierra
 * la descarga y `salida()` dice cuántos bytes salieron si está esperando a la otra punta (null si no espera).
 */
export function abrirDescarga({ id, pc, total, avisar, cortar, salida = () => null }) {
  vivas.get(pc)?.cortar() // empezaron otra en la misma PC: reemplaza a la anterior
  const d = { id, total, hechos: 0, pausada: false, avisar, cortar }
  let ultima = null
  let quietaMs = 0
  const reloj = setInterval(() => {
    // Se avisa aunque no haya cambios: un archivo grande tarda, y así el panel sabe que sigue viva.
    avisar()
    const ahora = d.pausada ? null : salida()
    quietaMs = ahora !== null && ahora === ultima ? quietaMs + LATIDO_MS : 0
    ultima = ahora
    if (quietaMs >= TRABADA_MS) cortar()
  }, LATIDO_MS)
  d.cerrar = () => {
    clearInterval(reloj)
    if (vivas.get(pc) === d) vivas.delete(pc)
  }
  vivas.set(pc, d)
  return d
}

/** Cómo viene la descarga de esa PC, para el panel, o undefined si no hay ninguna. */
export function estadoDescarga(pc) {
  const d = vivas.get(pc)
  return d && { estado: d.pausada ? 'pausada' : 'bajando', hechos: d.hechos, total: d.total }
}

function cambiar(d, pausada) {
  if (!d || d.pausada === pausada) return false
  d.pausada = pausada
  d.avisar()
  return true
}
export const pausarDescarga = (id) => cambiar([...vivas.values()].find((d) => id && d.id === id), true)
export const seguirDescarga = (pc) => cambiar(vivas.get(pc), false)

/** Espera mientras esté en pausa. Vuelve enseguida si `cortada()`. */
export async function esperarSiPausada(d, { latido, cortada, cadaMs = 1000 }) {
  let ultimo = Date.now()
  while (d.pausada && !cortada()) {
    await new Promise((r) => setTimeout(r, cadaMs))
    if (Date.now() - ultimo < LATIDO_MS) continue
    ultimo = Date.now()
    latido()
  }
}
