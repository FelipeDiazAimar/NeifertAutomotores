import { Check, Users } from 'lucide-react'
import { cn } from '@/lib/cn'
import { alternar, alternarTodos, estanTodos, idsUnicos, resumenDestinatarios, usuariosAsignables } from '@/crm/lib/destinatarios'

/** Casilla con el mismo lenguaje visual que el resto del formulario. */
function Casilla({ marcada, onClick, children, fuerte = false }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcada}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-surface',
        fuerte && 'font-semibold',
      )}
    >
      <span
        className={cn(
          'grid h-4.5 w-4.5 shrink-0 place-items-center rounded-md border transition-colors',
          marcada ? 'border-neifert bg-neifert text-white' : 'border-line',
        )}
        style={{ width: 18, height: 18 }}
      >
        {marcada && <Check size={13} strokeWidth={3} />}
      </span>
      <span className="truncate text-ink">{children}</span>
    </button>
  )
}

/**
 * Para quién es la tarea o alerta: "Todos" o una o más personas. `value` es la lista de ids; `onChange` recibe la nueva.
 * Solo se ofrecen los usuarios activos.
 */
export default function DestinatariosField({ label = 'Para', value, onChange, usuarios, error }) {
  const asignables = usuariosAsignables(usuarios)
  const ids = idsUnicos(value)
  const resumen = resumenDestinatarios(ids, usuarios)

  return (
    <div>
      <span className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-ink-3">
        <span>{label}</span>
        <span className="normal-case tracking-normal text-ink-2" aria-live="polite">
          {resumen || 'Nadie elegido'}
        </span>
      </span>
      <div
        data-lenis-prevent
        className={cn('glass field-glass max-h-44 space-y-0.5 overflow-y-auto rounded-2xl p-1.5', error && 'border-neifert')}
      >
        <Casilla marcada={estanTodos(ids, usuarios)} onClick={() => onChange(alternarTodos(ids, usuarios))} fuerte>
          <span className="inline-flex items-center gap-1.5">
            <Users size={14} className="text-ink-3" /> Todos
          </span>
        </Casilla>
        <div className="my-1 h-px bg-line" />
        {asignables.map((u) => (
          <Casilla key={u.id} marcada={ids.includes(u.id)} onClick={() => onChange(alternar(ids, u.id))}>
            {u.nombre}
          </Casilla>
        ))}
        {!asignables.length && <p className="px-2.5 py-2 text-xs text-ink-3">No hay usuarios activos.</p>}
      </div>
      {error && <p className="mt-1 text-xs text-neifert">{error}</p>}
    </div>
  )
}
