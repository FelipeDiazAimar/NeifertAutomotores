import { supabase } from '@/services/supabaseClient'
import { registrar } from './eventos.service.js'
import { clienteQueCoincide, canalDeOrigen, itemAFila, normTel } from '@/crm/lib/leadCliente'
import { terminoBusqueda } from '@/crm/lib/busqueda'

const db = () => supabase.schema('crm')
const hoy = () => new Date().toISOString().slice(0, 10)

const BUSQUEDA_CAMPOS = ['nombre', 'telefono', 'localidad']

export async function listar({
  busqueda = '',
  filtros = {},
  orden = { campo: 'creado_en', dir: 'desc' },
  pagina = 1,
  pageSize = 20,
  incluirArchivados = false,
} = {}) {
  let q = db().from('clientes').select('*, intereses:cliente_intereses(*)', { count: 'exact' })

  if (!incluirArchivados) q = q.is('archivado_en', null)

  const b = terminoBusqueda(busqueda)
  if (b) q = q.or(BUSQUEDA_CAMPOS.map((c) => `${c}.ilike.%${b}%`).join(','))

  if (filtros.status?.length) q = q.in('status', filtros.status)
  if (filtros.canal?.length) q = q.in('canal', filtros.canal)
  if (filtros.conAutoEntrega) q = q.eq('tiene_auto_entrega', true)
  if (filtros.interesCeroKm) q = q.eq('interes_cero_km', true)
  // Rango por fecha de alta; "hasta" es inclusivo (hasta el fin de ese día, hora local).
  if (filtros.desde) q = q.gte('creado_en', new Date(`${filtros.desde}T00:00:00`).toISOString())
  if (filtros.hasta) q = q.lte('creado_en', new Date(`${filtros.hasta}T23:59:59.999`).toISOString())

  q = q.order(orden.campo, { ascending: orden.dir === 'asc' })
  const from = (pagina - 1) * pageSize
  q = q.range(from, from + pageSize - 1)

  const { data, error, count } = await q
  if (error) throw error
  return { filas: data ?? [], total: count ?? 0 }
}

/** Clientes (incluye archivados) cuyo teléfono coincide con `tel`. En la base
 *  el número puede estar con espacios/guiones, así que se busca con los
 *  últimos 10 dígitos separados por comodines y se confirma con normTel. */
export async function buscarPorTelefono(tel) {
  const clave = normTel(tel)
  if (!clave) return []
  const patron = `%${clave.split('').join('%')}%`
  const { data, error } = await db()
    .from('clientes')
    .select('id, nombre, telefono, status, creado_en, archivado_en')
    .ilike('telefono', patron)
    .limit(20)
  if (error) throw error
  return (data ?? []).filter((c) => normTel(c.telefono) === clave)
}

/** Todos los clientes (con cuántos intereses/autos en entrega tiene cada uno)
 *  para detectar teléfonos repetidos. Pagina de a 1000: PostgREST corta ahí. */
export async function listarParaDuplicados() {
  const PAGE = 1000
  const filas = []
  for (let desde = 0; ; desde += PAGE) {
    const { data, error } = await db()
      .from('clientes')
      .select('*, intereses:cliente_intereses(id), autos_entrega:cliente_autos_entrega(id)')
      .order('creado_en', { ascending: true })
      .order('id', { ascending: true })
      .range(desde, desde + PAGE - 1)
    if (error) throw error
    filas.push(...data)
    if (data.length < PAGE) break
  }
  return filas
}

export async function obtener(id) {
  const { data, error } = await db()
    .from('clientes')
    .select('*, intereses:cliente_intereses(*), autos_entrega:cliente_autos_entrega(*)')
    .eq('id', id)
    .single()
  if (error) throw error
  return data
}

export async function crear(data, autorId) {
  const { data: filas, error } = await db()
    .from('clientes')
    .insert({ ...data, creado_por: autorId, editado_por: autorId })
    .select()
  if (error) throw error
  const fila = filas[0]
  await registrar({ entidad: 'cliente', entidadId: fila.id, tipo: 'alta', usuarioId: autorId })
  return fila
}

export async function actualizar(id, data, autorId) {
  const { data: filas, error } = await db()
    .from('clientes')
    .update({ ...data, editado_por: autorId })
    .eq('id', id)
    .select()
  if (error) throw error
  await registrar({
    entidad: 'cliente', entidadId: id, tipo: 'edicion',
    datos: { campos: Object.keys(data) }, usuarioId: autorId,
  })
  return filas[0]
}

export async function cambiarStatus(id, de, a, autorId) {
  const { error } = await db().from('clientes').update({ status: a, editado_por: autorId }).eq('id', id)
  if (error) throw error
  await registrar({ entidad: 'cliente', entidadId: id, tipo: 'cambio_estado', datos: { de, a }, usuarioId: autorId })
}

export async function archivar(id, autorId) {
  const { error } = await db().from('clientes').update({ archivado_en: new Date().toISOString(), editado_por: autorId }).eq('id', id)
  if (error) throw error
  await registrar({ entidad: 'cliente', entidadId: id, tipo: 'archivado', datos: { archivado: true }, usuarioId: autorId })
}

export async function desarchivar(id, autorId) {
  const { error } = await db().from('clientes').update({ archivado_en: null, editado_por: autorId }).eq('id', id)
  if (error) throw error
  await registrar({ entidad: 'cliente', entidadId: id, tipo: 'archivado', datos: { archivado: false }, usuarioId: autorId })
}

export async function eliminar(id) {
  const { error } = await db().from('clientes').delete().eq('id', id)
  if (error) throw error
}

export async function registrarVenta(clienteId, vehiculoId, estadoVehiculoAnterior, autorId) {
  const f = hoy()
  const c = await db()
    .from('clientes')
    .update({ status: 'vendido', venta_vehiculo_id: vehiculoId, fecha_venta: f, editado_por: autorId })
    .eq('id', clienteId)
  if (c.error) throw c.error

  const v = await db()
    .from('vehiculos')
    .update({ estado: 'vendido', venta_cliente_id: clienteId, fecha_venta: f, editado_por: autorId })
    .eq('id', vehiculoId)
  if (v.error) throw v.error

  await registrar({ entidad: 'cliente', entidadId: clienteId, tipo: 'venta', datos: { vehiculo_id: vehiculoId }, usuarioId: autorId })
  await registrar({
    entidad: 'vehiculo', entidadId: vehiculoId, tipo: 'cambio_estado',
    datos: { de: estadoVehiculoAnterior ?? null, a: 'vendido', cliente_id: clienteId }, usuarioId: autorId,
  })
}

// --- intereses (ver supabase/crm_clientes_vehiculos.sql para las columnas) ---
export async function agregarInteres(clienteId, data) {
  const { data: filas, error } = await db().from('cliente_intereses').insert({ cliente_id: clienteId, ...data }).select()
  if (error) throw error
  return filas[0]
}
export async function quitarInteres(id) {
  const { error } = await db().from('cliente_intereses').delete().eq('id', id)
  if (error) throw error
}

// --- autos en entrega ---
export async function agregarAutoEntrega(clienteId, data) {
  const { data: filas, error } = await db().from('cliente_autos_entrega').insert({ cliente_id: clienteId, ...data }).select()
  if (error) throw error
  return filas[0]
}
export async function quitarAutoEntrega(id) {
  const { error } = await db().from('cliente_autos_entrega').delete().eq('id', id)
  if (error) throw error
}

// --- seguimiento ---
export async function agregarContacto(clienteId, texto, autorId) {
  await registrar({ entidad: 'cliente', entidadId: clienteId, tipo: 'contacto', datos: { texto }, usuarioId: autorId })
}

/** Alta de un cliente con sus vehículos de interés y autos en entrega (el
 *  alta de "Carga Leads"). Si fallan los vehículos, el cliente ya quedó
 *  creado: se avisa con un error claro. */
export async function crearConIntereses({ intereses = [], autos_entrega = [], ...cliente }, autorId) {
  const fila = await crear(
    { ...cliente, ...(autos_entrega.length ? { tiene_auto_entrega: true } : {}) },
    autorId,
  )
  try {
    if (intereses.length) {
      const { error } = await db()
        .from('cliente_intereses')
        .insert(intereses.map((i) => ({ cliente_id: fila.id, ...itemAFila(i) })))
      if (error) throw error
    }
    if (autos_entrega.length) {
      const { error } = await db()
        .from('cliente_autos_entrega')
        .insert(autos_entrega.map((a) => ({ cliente_id: fila.id, ...itemAFila(a, { conTransmision: true }) })))
      if (error) throw error
    }
  } catch (e) {
    throw new Error(`El cliente se creó, pero no se pudieron guardar sus vehículos: ${e.message}`, { cause: e })
  }
  return fila
}

/** Números del encabezado de "Carga Leads". */
export async function resumen() {
  const inicioHoy = new Date()
  inicioHoy.setHours(0, 0, 0, 0)
  const base = () => db().from('clientes').select('id', { count: 'exact', head: true }).is('archivado_en', null)
  const [total, hoyN, activos, vendidos] = await Promise.all([
    base(),
    base().gte('creado_en', inicioHoy.toISOString()),
    base().in('status', ['activo', 'en_seguimiento']),
    base().eq('status', 'vendido'),
  ])
  for (const r of [total, hoyN, activos, vendidos]) if (r.error) throw r.error
  return {
    total: total.count ?? 0,
    hoy: hoyN.count ?? 0,
    activos: activos.count ?? 0,
    vendidos: vendidos.count ?? 0,
  }
}

/** Lead viejo (public.prospectos) → id de su cliente. Busca por teléfono; si
 *  no existe lo crea con los datos del lead, y pasa sus tareas/alertas al
 *  cliente. Devuelve null si el lead no existe. */
export async function clienteDeProspecto(prospectoId, autorId) {
  const { data: p, error } = await supabase
    .from('prospectos')
    .select('*')
    .eq('id', prospectoId)
    .maybeSingle()
  if (error) throw error
  if (!p) return null

  const { data: cs, error: e2 } = await db().from('clientes').select('id, nombre, telefono')
  if (e2) throw e2
  let clienteId = clienteQueCoincide(p, cs ?? [])?.id ?? null
  if (!clienteId) {
    const fila = await crearConIntereses(
      {
        nombre: (p.nombre_completo ?? '').trim() || 'Sin nombre',
        telefono: p.telefono || null,
        email: p.email || null,
        canal: canalDeOrigen(p.origen),
        notas: p.notas || null,
        intereses: Array.isArray(p.vehiculos_interes) ? p.vehiculos_interes : [],
        autos_entrega: Array.isArray(p.autos_entrega) ? p.autos_entrega : [],
      },
      autorId,
    )
    clienteId = fila.id
  }

  // Tareas/alertas cargadas sobre el lead pasan al cliente (best-effort).
  for (const tabla of ['tareas', 'alertas']) {
    await db().from(tabla).update({ cliente_id: clienteId }).eq('prospecto_id', prospectoId).is('cliente_id', null)
  }
  return clienteId
}

/** Leads de public.prospectos (p. ej. las consultas del formulario web) cuyo
 *  teléfono todavía no corresponde a ningún cliente. Los más nuevos primero. */
export async function prospectosSinCliente() {
  const [pros, cli] = await Promise.all([
    supabase
      .from('prospectos')
      .select('id, nombre_completo, telefono, origen, creado_en')
      .order('creado_en', { ascending: false })
      .limit(500),
    db().from('clientes').select('nombre, telefono'),
  ])
  if (pros.error) throw pros.error
  if (cli.error) throw cli.error
  return (pros.data ?? []).filter((p) => !clienteQueCoincide(p, cli.data ?? []))
}
