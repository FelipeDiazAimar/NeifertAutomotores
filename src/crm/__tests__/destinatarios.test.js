import { describe, it, expect } from 'vitest'
import { alternar, alternarTodos, estanTodos, filasPorDestinatario, idsUnicos, opcionesAsignado, resumenDestinatarios, usuariosAsignables } from '../lib/destinatarios'

const U = [{ id: 'a', nombre: 'Ana' }, { id: 'b', nombre: 'Beto' }, { id: 'c', nombre: 'Carla' }, { id: 'x', nombre: 'Baja', activo: false }]

describe('destinatarios', () => {
  it('solo los activos son asignables', () => expect(usuariosAsignables(U).map((u) => u.id)).toEqual(['a', 'b', 'c']))
  it('idsUnicos descarta repetidos y vacíos', () => expect(idsUnicos(['a', 'a', '', null, 'b', 3])).toEqual(['a', 'b']))
  it('alternar agrega y quita', () => {
    expect(alternar(['a'], 'b')).toEqual(['a', 'b'])
    expect(alternar(['a', 'b'], 'a')).toEqual(['b'])
  })
  it('Todos marca a todos los activos y al repetir los saca', () => {
    expect(alternarTodos([], U)).toEqual(['a', 'b', 'c'])
    expect(estanTodos(['a', 'b', 'c'], U)).toBe(true)
    expect(alternarTodos(['a', 'b', 'c'], U)).toEqual([])
    expect(estanTodos(['a', 'b'], U)).toBe(false)
    expect(estanTodos([], [])).toBe(false)
  })
  it('resumen legible', () => {
    expect(resumenDestinatarios([], U)).toBe('')
    expect(resumenDestinatarios(['a'], U)).toBe('Ana')
    expect(resumenDestinatarios(['a', 'b'], U)).toBe('Ana y Beto')
    expect(resumenDestinatarios(['a', 'b', 'c'], U)).toBe('Todos')
    expect(resumenDestinatarios(['a', 'b', 'c'], [...U, { id: 'd', nombre: 'Dani' }])).toBe('Ana, Beto y 1 más')
  })
  it('una fila por destinatario, sin repetir y sin el campo asignados', () => {
    const filas = filasPorDestinatario({ titulo: 'T', asignados: ['a', 'b', 'a'] })
    expect(filas).toEqual([{ titulo: 'T', asignado_a: 'a' }, { titulo: 'T', asignado_a: 'b' }])
  })
  it('sin lista usa asignado_a (o ninguno)', () => {
    expect(filasPorDestinatario({ titulo: 'T', asignado_a: 'z' })).toEqual([{ titulo: 'T', asignado_a: 'z' }])
    expect(filasPorDestinatario({ titulo: 'T', asignados: [] })).toEqual([{ titulo: 'T', asignado_a: null }])
  })

  it('la cuenta "admin" del sistema no es una persona: no se asigna (otros con rol admin sí)', () => {
    const us = [...U, { id: 's', nombre: 'Admin', usuario: 'admin', rol: 'admin' }, { id: 'k', nombre: 'Cristian', usuario: 'Cristian', rol: 'admin' }]
    expect(usuariosAsignables(us).map((u) => u.id)).toEqual(['a', 'b', 'c', 'k'])
    expect(alternarTodos([], us)).toEqual(['a', 'b', 'c', 'k'])
    expect(estanTodos(['a', 'b', 'c', 'k'], us)).toBe(true)
  })

  it('al editar, quien la tiene hoy sigue apareciendo aunque sea la cuenta del sistema', () => {
    const us = [...U, { id: 's', nombre: 'Admin', usuario: 'admin' }]
    expect(opcionesAsignado(us, 'a').map((o) => o.id)).toEqual(['a', 'b', 'c'])
    expect(opcionesAsignado(us, 's').map((o) => o.id)).toEqual(['s', 'a', 'b', 'c'])
    expect(opcionesAsignado(us, '').map((o) => o.id)).toEqual(['a', 'b', 'c'])
  })
})
