import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Check, Search, X } from 'lucide-react'
import { cn } from '@/lib/cn'

const sinTildes = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')

/**
 * Select con buscador, para listas largas (clientes, vehículos). Cerrado se ve como un <Select>; abierto muestra un
 * campo para escribir que filtra al instante por nombre o dato extra (`sub`: teléfono, año…).
 *
 * `options`: [{ id, label, sub? }]. `onBuscar(texto)` (opcional, se llama 250 ms después de dejar de escribir) permite buscar
 * en el servidor cuando la lista es más grande que lo cargado. El nombre de lo elegido se recuerda aunque después deje de estar
 * en los resultados; `etiquetaInicial` es el nombre de un valor que todavía no apareció en la lista (al editar).
 * `vacio`: texto de la opción que deja el campo sin elegir (por ejemplo "— Sin cliente —").
 */
export default function SelectBuscable({
  label,
  value = '',
  onChange,
  options = [],
  onBuscar,
  cargando = false,
  vacio,
  etiquetaInicial = '',
  placeholder = 'Buscar…',
  error,
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [activo, setActivo] = useState(0)
  const ref = useRef(null)
  const inputRef = useRef(null)
  // Lo que se eligió acá se sigue mostrando aunque una búsqueda posterior ya no lo traiga.
  const [elegida, setElegida] = useState({ id: '', label: '' })
  const idCampo = useId()

  const actual = value ? (options.find((o) => o.id === value)?.label ?? (elegida.id === value ? elegida.label : etiquetaInicial)) : ''

  useEffect(() => {
    const fuera = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [])

  // La búsqueda en el servidor espera a que se deje de escribir.
  useEffect(() => {
    if (!onBuscar) return
    const t = setTimeout(() => onBuscar(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q, onBuscar])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const filtradas = useMemo(() => {
    const t = sinTildes(q).trim()
    const lista = options.filter((o) => o.id !== '' && o.id != null)
    return t ? lista.filter((o) => sinTildes(`${o.label} ${o.sub ?? ''}`).includes(t)) : lista
  }, [options, q])
  const conVacio = !!vacio && !q.trim()
  const limpiable = !!vacio // con "— Sin …" disponible, lo elegido se puede quitar (con la X o volviendo a tocarlo)

  function elegir(id) {
    setElegida({ id, label: options.find((o) => o.id === id)?.label ?? '' })
    onChange(id)
    setOpen(false)
    setQ('')
  }

  function teclas(e) {
    const total = filtradas.length + (conVacio ? 1 : 0)
    if (e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActivo((a) => Math.min(a + 1, Math.max(total - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActivo((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (conVacio && activo === 0) elegir('')
      else {
        const o = filtradas[activo - (conVacio ? 1 : 0)]
        if (o) elegir(o.id)
      }
    }
  }

  return (
    <div ref={ref} className="relative block">
      {label && (
        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-3">{label}</span>
      )}
      <div className="relative">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={label}
          onClick={() => {
            setOpen((o) => !o)
            setActivo(0)
          }}
          className={cn(
            'glass field-glass flex h-12 w-full items-center gap-2.5 rounded-2xl px-3.5 text-left text-sm transition-colors',
            limpiable && value && 'pr-14',
            (open || error) && 'border-neifert',
          )}
        >
          <span className={cn('flex-1 truncate', actual ? 'text-ink' : 'text-ink-3')}>{actual || vacio || placeholder}</span>
          <ChevronDown size={16} className={cn('shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
        </button>
        {limpiable && value && (
          <button
            type="button"
            aria-label={`Quitar ${label ?? 'selección'}`}
            title="Quitar"
            onClick={() => elegir('')}
            className="absolute right-9 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface hover:text-ink"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="glass glass-popover absolute z-30 mt-2 w-full min-w-[14rem] overflow-hidden rounded-2xl p-1 shadow-glass"
          >
            <label htmlFor={idCampo} className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Search size={15} className="shrink-0 text-ink-3" />
              <input
                id={idCampo}
                ref={inputRef}
                type="text"
                value={q}
                aria-label={`Buscar ${label ?? ''}`.trim()}
                placeholder={placeholder}
                autoComplete="off"
                onChange={(e) => {
                  setQ(e.target.value)
                  setActivo(0)
                }}
                onKeyDown={teclas}
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
              />
            </label>
            <ul role="listbox" data-lenis-prevent className="max-h-56 overflow-auto pt-1">
              {conVacio && (
                <li>
                  <button
                    type="button"
                    role="option"
                    aria-selected={!value}
                    onClick={() => elegir('')}
                    className={cn('flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-ink-3 hover:bg-surface', activo === 0 && 'bg-surface')}
                  >
                    {vacio}
                    {!value && <Check size={14} />}
                  </button>
                </li>
              )}
              {filtradas.map((o, i) => (
                <li key={o.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={o.id === value}
                    onClick={() => elegir(limpiable && o.id === value ? '' : o.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-surface',
                      o.id === value ? 'text-neifert' : 'text-ink',
                      activo === i + (conVacio ? 1 : 0) && 'bg-surface',
                    )}
                  >
                    <span className="truncate">{o.label}</span>
                    {o.sub && <span className="shrink-0 text-xs text-ink-3">{o.sub}</span>}
                    {o.id === value && <Check size={14} className="shrink-0" />}
                  </button>
                </li>
              ))}
              {!filtradas.length && (
                <li className="px-3 py-3 text-xs text-ink-3">{cargando ? 'Buscando…' : 'Sin coincidencias.'}</li>
              )}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
      {error && <span className="mt-1 block text-xs text-neifert">{error}</span>}
    </div>
  )
}
