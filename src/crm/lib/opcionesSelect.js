/*
 * Opciones de los selects de cliente y vehículo. Dos clientes con el mismo nombre y teléfono (duplicados cargados dos veces) se veían
 * idénticos: a esos se les agrega cuándo se cargaron, para poder distinguirlos.
 */
const cuando = (iso) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

/** items: [{ id, label, sub?, creado_en? }]. Los que repiten label + sub llevan "· alta dd/mm hh:mm" (si se sabe cuándo se cargaron). */
export function distinguirRepetidos(items) {
  const clave = (o) => `${String(o.label).trim().toLowerCase()}|${String(o.sub ?? '').replace(/\s+/g, '').toLowerCase()}`
  const cuenta = new Map()
  for (const o of items) cuenta.set(clave(o), (cuenta.get(clave(o)) || 0) + 1)
  return items.map(({ creado_en: alta, ...o }) => {
    if (cuenta.get(clave(o)) < 2 || !alta) return o
    const c = cuando(alta)
    return c ? { ...o, sub: [o.sub, `alta ${c}`].filter(Boolean).join(' · ') } : o
  })
}

export const opcionesClientes = (filas = []) =>
  distinguirRepetidos(filas.map((c) => ({ id: c.id, label: c.nombre, sub: c.telefono ? String(c.telefono).trim() : undefined, creado_en: c.creado_en })))

export const opcionesVehiculos = (filas = []) =>
  distinguirRepetidos(
    filas.map((v) => ({
      id: v.id,
      label: [v.marca, v.modelo, v.version].filter(Boolean).join(' ').trim(),
      sub: [v.anio, v.patente].filter(Boolean).join(' · ') || undefined,
      creado_en: v.creado_en,
    })),
  )
