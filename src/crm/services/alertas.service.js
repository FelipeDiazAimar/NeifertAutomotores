import { supabase } from '@/services/supabaseClient'
import { tokenActual } from '@/crm/services/usuarios.service'
import { filasPorDestinatario } from '@/crm/lib/destinatarios'

const db = () => supabase.schema('crm')

const SELECT =
  '*, asignado:usuarios!alertas_asignado_a_fkey(nombre,telefono), cliente:clientes(nombre), vehiculo:vehiculos(marca,modelo)'

export async function listar({ filtros = {}, incluirHechas = false } = {}) {
  let q = db().from('alertas').select(SELECT)
  if (!incluirHechas) q = q.eq('hecha', false)
  if (filtros.asignadoA && filtros.asignadoA !== 'todos') q = q.eq('asignado_a', filtros.asignadoA)
  q = q.order('fecha', { ascending: true }).order('hora', { ascending: true })
  const { data, error } = await q
  if (error) throw error
  return data ?? []
}

/** Alertas vinculadas a un lead (public.prospectos), pendientes primero. */
export async function listarPorProspecto(prospectoId) {
  const { data, error } = await db()
    .from('alertas')
    .select('*')
    .eq('prospecto_id', prospectoId)
    .order('hecha', { ascending: true })
    .order('fecha', { ascending: true })
  if (error) throw error
  return data ?? []
}

export async function contarPendientes(usuarioId) {
  const { count, error } = await db()
    .from('alertas')
    .select('id', { count: 'exact', head: true })
    .eq('hecha', false)
    .eq('asignado_a', usuarioId)
  if (error) throw error
  return count ?? 0
}

/** Crea la alerta; con `asignados` (varias personas o todos) se crea una por destinatario. Devuelve las filas creadas. */
export async function crear(data, autorId) {
  const nuevas = filasPorDestinatario(data).map((f) => ({ ...f, creado_por: autorId }))
  const { data: filas, error } = await db().from('alertas').insert(nuevas).select()
  if (error) throw error
  return filas
}

export async function actualizar(id, data) {
  const { data: filas, error } = await db().from('alertas').update(data).eq('id', id).select()
  if (error) throw error
  return filas[0]
}

export async function toggleHecha(id, hecha) {
  const { error } = await db().from('alertas').update({ hecha }).eq('id', id)
  if (error) throw error
}

export async function eliminar(id) {
  const { error } = await db().from('alertas').delete().eq('id', id)
  if (error) throw error
}

/** Dispara la revisión de alertas a mano (solo admin/dueno — lo valida el
 *  servidor). Devuelve { ok, enviadas, errores }. */
export async function dispararAlertas() {
  const token = await tokenActual()
  const res = await fetch('/api/crm/usuarios', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ accion: 'disparar_alertas' }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || json.errores?.join(' | ') || `Error ${res.status}`)
  }
  return json
}
