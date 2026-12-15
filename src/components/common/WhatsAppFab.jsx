import { useEffect, useRef, useState } from 'react'
import { motion, useDragControls } from 'framer-motion'
import { WhatsAppIcon } from '@/components/common/SocialIcons'
import { GENERAL_INQUIRY_MESSAGE, waLink } from '@/lib/whatsapp'
import { trackEvent } from '@/services/events.service'
import { detectSource } from '@/lib/provenance'
import { useSiteStore } from '@/store/useSiteStore'

const POSITION_KEY = 'nf-whatsapp-fab-pos'
// Por debajo de este desplazamiento (px) un gesto se toma como toque, no
// arrastre — evita que un tap con la mano temblando dispare drag por error.
const DRAG_THRESHOLD = 6
// En pantallas táctiles el botón solo se mueve tras mantenerlo presionado:
// así, un dedo que empieza a scrollear encima del botón scrollea la página
// en vez de "agarrar" el botón y trabar el scroll.
const LONG_PRESS_MS = 350

function loadPosition() {
  try {
    const raw = localStorage.getItem(POSITION_KEY)
    if (!raw) return { x: 0, y: 0 }
    const parsed = JSON.parse(raw)
    return { x: Number(parsed.x) || 0, y: Number(parsed.y) || 0 }
  } catch {
    return { x: 0, y: 0 }
  }
}

// Margen mínimo (px) entre el botón y el borde de la pantalla.
const EDGE_MARGIN = 8

/** Corrección (dx, dy) para que un rect quede dentro de la pantalla. */
function correccionDentroDePantalla(rect) {
  const w = window.innerWidth
  const h = window.innerHeight
  let dx = 0
  let dy = 0
  if (rect.left < EDGE_MARGIN) dx = EDGE_MARGIN - rect.left
  else if (rect.right > w - EDGE_MARGIN) dx = w - EDGE_MARGIN - rect.right
  if (rect.top < EDGE_MARGIN) dy = EDGE_MARGIN - rect.top
  else if (rect.bottom > h - EDGE_MARGIN) dy = h - EDGE_MARGIN - rect.bottom
  return { dx, dy }
}

function savePosition(pos) {
  try {
    localStorage.setItem(POSITION_KEY, JSON.stringify(pos))
  } catch {
    // localStorage lleno/bloqueado (modo privado) — no persiste, no rompe.
  }
}

/** Botón flotante de WhatsApp. Se puede arrastrar a cualquier posición de la
 *  pantalla (con mouse, directo; en táctil, manteniéndolo presionado); la
 *  posición queda guardada en localStorage y se recuerda entre visitas. El
 *  offset (x, y) es relativo a su posición CSS por defecto
 *  (bottom-24 right-5 / md:bottom-8 md:right-8). */
export default function WhatsAppFab({ message = GENERAL_INQUIRY_MESSAGE }) {
  const phone = useSiteStore((s) => s.socials.whatsappPhone)
  const href = waLink(phone, message)
  const [pos, setPos] = useState(loadPosition)
  const draggedRef = useRef(false)
  const fabRef = useRef(null)
  const dragControls = useDragControls()
  // Long-press táctil: timer pendiente, punto inicial y si ya quedó "armado".
  const pressRef = useRef({ timer: null, x: 0, y: 0, armed: false })

  const cancelPress = () => {
    clearTimeout(pressRef.current.timer)
    pressRef.current.timer = null
    pressRef.current.armed = false
  }

  // Con el arrastre armado, frena el scroll nativo del navegador (si no,
  // el navegador toma el gesto como scroll y corta el drag). Tiene que ser un
  // listener no pasivo, por eso no va como prop de React.
  useEffect(() => {
    const el = fabRef.current
    const press = pressRef.current
    if (!el) return undefined
    const onTouchMove = (e) => {
      if (press.armed && e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      el.removeEventListener('touchmove', onTouchMove)
      clearTimeout(press.timer)
    }
  }, [])

  // Sin dragConstraints de framer-motion a propósito: con ellos, framer
  // re-mide y reubica el botón en cada "resize" de la ventana, y en móvil
  // la barra de direcciones dispara resizes durante el scroll → el botón
  // saltaba y se trababa. Acá solo se corrige si de verdad quedó afuera
  // (rotar el celular, achicar la ventana).
  useEffect(() => {
    const onResize = () => {
      const el = fabRef.current
      if (!el) return
      const { dx, dy } = correccionDentroDePantalla(el.getBoundingClientRect())
      if (dx || dy) {
        setPos((p) => {
          const next = { x: p.x + dx, y: p.y + dy }
          savePosition(next)
          return next
        })
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse') {
      dragControls.start(e)
      return
    }
    cancelPress()
    const p = pressRef.current
    p.x = e.clientX
    p.y = e.clientY
    p.timer = setTimeout(() => {
      p.timer = null
      p.armed = true
      // Un long-press es para mover el botón, no para abrir WhatsApp.
      draggedRef.current = true
      navigator.vibrate?.(15)
      dragControls.start(e)
    }, LONG_PRESS_MS)
  }

  const onPointerMove = (e) => {
    const p = pressRef.current
    // El dedo se movió antes del long-press: es un scroll, no un arrastre.
    if (
      p.timer &&
      (Math.abs(e.clientX - p.x) > DRAG_THRESHOLD ||
        Math.abs(e.clientY - p.y) > DRAG_THRESHOLD)
    ) {
      cancelPress()
    }
  }

  const onPointerEnd = () => {
    const wasArmed = pressRef.current.armed
    cancelPress()
    if (wasArmed) {
      // El click sintético que sigue al soltar ya fue frenado por el check de
      // onClick; libera el flag para el próximo toque normal.
      setTimeout(() => {
        draggedRef.current = false
      }, 0)
    }
  }

  return (
    <motion.a
      ref={fabRef}
      href={href}
      target="_blank"
      rel="noreferrer"
      draggable={false}
      onClick={(e) => {
        if (draggedRef.current) {
          e.preventDefault()
          return
        }
        trackEvent(null, 'consulta', detectSource())
      }}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Contactar por WhatsApp — mantené presionado para moverlo"
      drag
      dragListener={false}
      dragControls={dragControls}
      dragMomentum={false}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDrag={(_e, info) => {
        if (
          Math.abs(info.offset.x) > DRAG_THRESHOLD ||
          Math.abs(info.offset.y) > DRAG_THRESHOLD
        ) {
          draggedRef.current = true
        }
      }}
      onDragEnd={(_e, info) => {
        // Si lo soltaron fuera de la pantalla, vuelve hacia adentro.
        const { dx, dy } = fabRef.current
          ? correccionDentroDePantalla(fabRef.current.getBoundingClientRect())
          : { dx: 0, dy: 0 }
        const next = { x: pos.x + info.offset.x + dx, y: pos.y + info.offset.y + dy }
        setPos(next)
        savePosition(next)
        cancelPress()
        setTimeout(() => {
          draggedRef.current = false
        }, 0)
      }}
      initial={{ scale: 0, opacity: 0, x: pos.x, y: pos.y }}
      animate={{ scale: 1, opacity: 1, x: pos.x, y: pos.y }}
      transition={{
        // La entrada (escala/opacidad) espera 0.6 s; el reacomodo de
        // posición tras soltarlo o rotar la pantalla es inmediato.
        default: { delay: 0.6, type: 'spring', stiffness: 260, damping: 18 },
        x: { type: 'spring', stiffness: 400, damping: 35 },
        y: { type: 'spring', stiffness: 400, damping: 35 },
      }}
      whileHover={{ scale: 1.1, rotate: -6 }}
      whileTap={{ scale: 0.95 }}
      className="bg-whatsapp fixed right-5 bottom-24 z-40 grid h-14 w-14 cursor-grab place-items-center rounded-full text-white select-none [-webkit-touch-callout:none] active:cursor-grabbing md:right-8 md:bottom-8"
      style={{
        boxShadow: '0 14px 32px -8px rgba(37,211,102,0.6)',
        touchAction: 'manipulation',
      }}
    >
      <WhatsAppIcon size={26} />
    </motion.a>
  )
}
