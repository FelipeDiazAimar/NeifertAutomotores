/*
 * Destinatarios de una tarea o alerta: "Todos" o una o más personas.
 * Cada tarea/alerta del CRM tiene UNA persona asignada: al crear para varias se genera una por destinatario
 * (cada quien la completa y recibe su aviso por separado).
 */

/** La cuenta genérica del sistema ("admin"): no es una persona, así que no se le asigna nada. (Cristian u otros con rol admin sí son personas.) */
export const esCuentaDelSistema = (u) => String(u?.usuario ?? '').trim().toLowerCase() === 'admin'

/** Los usuarios a los que se les puede asignar algo: los activos y que sean personas (un usuario sin `activo` cargado cuenta como activo). */
export const usuariosAsignables = (usuarios = []) => usuarios.filter((u) => u && u.id && u.activo !== false && !esCuentaDelSistema(u))

/** Opciones del selector "Asignado a" al editar: los asignables y, si hace falta, quien la tiene hoy (aunque sea la cuenta del sistema). */
export const opcionesAsignado = (usuarios = [], actualId = '') => {
  const lista = usuariosAsignables(usuarios)
  const actual = actualId && !lista.some((u) => u.id === actualId) ? usuarios.find((u) => u?.id === actualId) : null
  return [...(actual ? [actual] : []), ...lista].map((u) => ({ id: u.id, label: u.nombre }))
}

/** Ids de la selección, sin repetidos ni vacíos. */
export const idsUnicos = (ids = []) => [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string' && x))]

/** ¿Están todos los asignables elegidos? */
export const estanTodos = (ids, usuarios) => {
  const asignables = usuariosAsignables(usuarios).map((u) => u.id)
  const elegidos = new Set(idsUnicos(ids))
  return asignables.length > 0 && asignables.every((id) => elegidos.has(id))
}

/** Alterna una persona dentro de la selección. */
export const alternar = (ids, id) => {
  const actual = idsUnicos(ids)
  return actual.includes(id) ? actual.filter((x) => x !== id) : [...actual, id]
}

/** "Todos" marcado: elige a todos; desmarcado: deja vacío. */
export const alternarTodos = (ids, usuarios) =>
  estanTodos(ids, usuarios) ? [] : usuariosAsignables(usuarios).map((u) => u.id)

/** Texto corto de la selección: "Todos", "Ana", "Ana y Luis", "Ana, Luis y 2 más". */
export function resumenDestinatarios(ids, usuarios) {
  const elegidos = idsUnicos(ids)
  if (!elegidos.length) return ''
  if (estanTodos(elegidos, usuarios) && usuariosAsignables(usuarios).length > 1) return 'Todos'
  const nombres = elegidos.map((id) => usuarios.find((u) => u.id === id)?.nombre || 'Usuario')
  if (nombres.length === 1) return nombres[0]
  if (nombres.length === 2) return `${nombres[0]} y ${nombres[1]}`
  return `${nombres[0]}, ${nombres[1]} y ${nombres.length - 2} más`
}

/**
 * Una fila por destinatario a partir de los datos del formulario. `asignados` es la lista elegida; sin lista cae en
 * `asignado_a` (una sola persona, o ninguna si es tarea sin asignar).
 */
export function filasPorDestinatario(data) {
  const { asignados, ...resto } = data
  const ids = idsUnicos(asignados)
  if (!ids.length) return [{ ...resto, asignado_a: resto.asignado_a || null }]
  return ids.map((id) => ({ ...resto, asignado_a: id }))
}
