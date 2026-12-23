/*
 * Textos de ayuda al pasar el mouse, con el estilo de la web en vez del globito del navegador.
 * Lo usan el panel (index.html) y el CRM (src/main.jsx): alcanza con poner `title` como siempre.
 * El estilo es .nf-globo (base.css acá, src/styles/index.css en el CRM).
 *
 * Mientras el globo está a la vista se le saca el `title` al elemento (si no, el navegador muestra
 * también el suyo) y al salir se le devuelve.
 */
const ESPERA_MS = 300
const MARGEN = 8

const globo = document.createElement('div')
globo.className = 'nf-globo'
globo.setAttribute('aria-hidden', 'true') // el lector de pantalla ya lee el title o el aria-label
// Popover: se dibuja por encima de todo, también de los <dialog> abiertos.
globo.setAttribute('popover', 'manual')

let actual = null // elemento con el mouse encima (o con el foco del teclado)
let texto = ''
let nombrePropio = false // se le puso un aria-label mientras no tiene title
let timer = 0

function ubicar() {
  globo.textContent = texto
  const r = actual.getBoundingClientRect()
  const { offsetWidth: ancho, offsetHeight: alto } = globo
  const x = Math.min(Math.max(MARGEN, r.left + r.width / 2 - ancho / 2), Math.max(MARGEN, innerWidth - ancho - MARGEN))
  const arriba = r.top - alto - MARGEN
  globo.style.left = `${Math.round(x)}px`
  globo.style.top = `${Math.round(arriba >= MARGEN ? arriba : Math.min(r.bottom + MARGEN, innerHeight - alto - MARGEN))}px`
}

function mostrar() {
  if (!actual?.isConnected || !texto) return
  if (!globo.isConnected) document.body.append(globo)
  // Cerrar y abrir lo deja arriba de un diálogo que se haya abierto después.
  globo.hidePopover?.()
  globo.showPopover?.()
  globo.dataset.visible = ''
  ubicar()
}

/** Se queda con el texto del title y lo saca, para que el navegador no muestre el suyo. */
function tomarTitulo() {
  texto = actual.getAttribute('title').trim()
  actual.removeAttribute('title')
  if (!actual.hasAttribute('aria-label') && !actual.textContent.trim()) {
    nombrePropio = true
    actual.setAttribute('aria-label', texto)
  }
}

// El texto cambió con el globo a la vista (el avance de una descarga, por ejemplo).
const cambios = new MutationObserver(() => {
  if (!actual?.getAttribute('title')) return
  tomarTitulo()
  if ('visible' in globo.dataset) ubicar()
})

function soltar() {
  clearTimeout(timer)
  cambios.disconnect()
  if (actual) {
    if (nombrePropio) actual.removeAttribute('aria-label')
    if (!actual.hasAttribute('title')) actual.setAttribute('title', texto)
  }
  actual = null
  nombrePropio = false
  delete globo.dataset.visible
  if (globo.isConnected) globo.hidePopover?.()
}

function tomar(el) {
  if (el === actual) return
  soltar()
  if (!el) return
  actual = el
  tomarTitulo()
  cambios.observe(el, { attributes: true, attributeFilter: ['title'] })
  timer = setTimeout(mostrar, ESPERA_MS)
}

/** El elemento con ayuda más cercano. El title de un iframe es su nombre, no una ayuda. */
function conAyuda(nodo) {
  if (!(nodo instanceof Element)) return null
  const el = nodo.closest('[title]:not([title=""], iframe)')
  // El actual no tiene title mientras se muestra: si está más cerca, sigue siendo él.
  return actual?.contains(nodo) && !(el && actual.contains(el)) ? actual : el
}

document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'touch') tomar(conAyuda(e.target))
})
document.documentElement.addEventListener('pointerleave', soltar)
document.addEventListener('focusin', (e) => {
  if (e.target.matches?.(':focus-visible')) tomar(conAyuda(e.target))
})
document.addEventListener('focusout', soltar)
// Al tocar, mover la página o apretar Escape se esconde, pero el title no vuelve hasta salir.
const esconder = () => {
  clearTimeout(timer)
  delete globo.dataset.visible
  if (globo.isConnected) globo.hidePopover?.()
}
document.addEventListener('pointerdown', esconder)
document.addEventListener('scroll', esconder, true)
document.addEventListener('keydown', (e) => e.key === 'Escape' && esconder())
