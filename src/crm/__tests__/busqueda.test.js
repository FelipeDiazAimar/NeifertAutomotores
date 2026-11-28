import { describe, it, expect } from 'vitest'
import { terminoBusqueda } from '../lib/busqueda'

describe('terminoBusqueda', () => {
  it('saca lo que rompe el filtro or() de PostgREST', () => {
    expect(terminoBusqueda('Pérez, Juan')).toBe('Pérez Juan')
    expect(terminoBusqueda('a(b)c*d%e')).toBe('a b c d e')
    expect(terminoBusqueda('  x,,y  ')).toBe('x y')
    expect(terminoBusqueda('com"illa\\barra')).toBe('com illa barra')
  })
  it('deja pasar lo normal', () => {
    expect(terminoBusqueda('Hilux SRX 2019')).toBe('Hilux SRX 2019')
    expect(terminoBusqueda('3564-56 24')).toBe('3564-56 24')
  })
  it('vacío o nulo da vacío', () => {
    expect(terminoBusqueda('')).toBe('')
    expect(terminoBusqueda(null)).toBe('')
    expect(terminoBusqueda(undefined)).toBe('')
  })
})
