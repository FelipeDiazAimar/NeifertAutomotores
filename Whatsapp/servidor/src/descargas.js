/*
 * Partes del respaldo local que se están bajando en este momento (el respaldo entero, con lo que ya
 * terminó, está en respaldoLocal.js). El navegador pide todas las partes juntas, así siguen solas
 * aunque se cierre el CRM; acá salen de a una, en orden.
 *
 * Esperar (el turno, o en pausa) es no mandar nada: el navegador sigue con la descarga abierta.
 * Mientras tanto va un `latido` cada tanto, porque Cloudflare corta una respuesta que queda callada.
 */
export const LATIDO_MS = 20_000
// Sin que salga un solo byte durante este tiempo, la PC que descargaba ya no está (se cortó la luz).
export const TRABADA_MS = 120_000
const vivas = new Set()

const delRespaldo = (id) => [...vivas].filter((d) => d.respaldo.id === id)
const esSuTurno = (d) => !delRespaldo(d.respaldo.id).some((x) => x.parte < d.parte)

/**
 * `avisar()` manda el avance a los paneles de esa persona, `cortar()` cierra la descarga y `salida()`
 * dice cuántos bytes salieron si está esperando a la otra punta (null si no espera).
 */
export function abrirDescarga({ respaldo, parte, avisar, cortar, salida = () => null }) {
  // La misma parte pedida de nuevo reemplaza a la anterior.
  for (const x of delRespaldo(respaldo.id)) if (x.parte === parte) x.cortar()
  const d = { respaldo, parte, hechos: 0, pausada: false, avisar, cortar }
  let ultima = null
  let quietaMs = 0
  const reloj = setInterval(() => {
    if (!esSuTurno(d)) return
    // Se avisa aunque no haya cambios: un archivo grande tarda, y así el panel sabe que sigue viva.
    avisar()
    const ahora = d.pausada ? null : salida()
    quietaMs = ahora !== null && ahora === ultima ? quietaMs + LATIDO_MS : 0
    ultima = ahora
    if (quietaMs >= TRABADA_MS) cortarDescargas(respaldo.id)
  }, LATIDO_MS)
  d.cerrar = () => {
    clearInterval(reloj)
    vivas.delete(d)
  }
  vivas.add(d)
  return d
}

export const seEstaBajando = (id) => delRespaldo(id).length > 0
export function cortarDescargas(id) {
  for (const d of delRespaldo(id)) d.cortar()
}

function cambiar(id, pausada) {
  const tocadas = delRespaldo(id).filter((d) => d.pausada !== pausada)
  for (const d of tocadas) d.pausada = pausada
  tocadas[0]?.avisar()
  return tocadas.length
}
export const pausarDescargas = (id) => cambiar(id, true)
export const seguirDescargas = (id) => cambiar(id, false)

/** Cómo viene el respaldo, para el panel. Sin ninguna parte bajando (se apagó esa PC) está en pausa. */
export function estadoRespaldo(respaldo) {
  const { id, partes, hechas, pc, total } = respaldo
  const bajando = delRespaldo(id)
  const suma = (lista, bytes) => lista.reduce((s, x) => s + bytes(x), 0)
  return {
    estado: !bajando.length || bajando.some((d) => d.pausada) ? 'pausada' : 'bajando',
    hechos: suma(hechas, (n) => partes[n].bytes) + suma(bajando, (d) => d.hechos),
    total,
    parte: Math.min(hechas.length + 1, partes.length),
    partes: partes.length,
    pc,
  }
}

/** Espera mientras esté en pausa o falten partes anteriores. Vuelve enseguida si `cortada()`. */
export async function esperarTurno(d, { latido, cortada, cadaMs = 1000 }) {
  let ultimo = 0 // el primero va ya: manda las cabeceras y el navegador muestra la descarga
  while ((d.pausada || !esSuTurno(d)) && !cortada()) {
    if (Date.now() - ultimo >= LATIDO_MS) {
      ultimo = Date.now()
      latido()
    }
    await new Promise((r) => setTimeout(r, cadaMs))
  }
}
