import { describe, expect, it } from 'vitest'
import { HERRAMIENTAS, REGLAS, ejecutarHerramienta } from '../src/herramientasBot.js'

const AUTOS = [
  { id: 'a1', nombre: 'Audi A1', marca: 'Audi', anio: 2012, km: 90000, precio: 14100, moneda: 'USD', precioUsd: 14100, precioTexto: 'U$S 14.100', categoria: 'hatchback', condicion: 'usado', enlace: 'https://x/a1' },
  { id: 'a2', nombre: 'Ford Ranger', marca: 'Ford', anio: 2025, km: 0, precio: 66000000, moneda: 'ARS', precioUsd: 66000, precioTexto: '$ 66.000.000', categoria: 'pickup', condicion: '0km' },
  { id: 'a3', nombre: 'Honda Wave', marca: 'Honda', anio: 2020, km: 100, precio: 3000000, moneda: 'ARS', precioUsd: 3000, precioTexto: '$ 3.000.000', categoria: 'moto', condicion: 'usado', reservado: true },
]
const NEGOCIO = { horarios: 'Lun a Vie · 8 a 12 h y 15:30 a 19:30 h · Sáb 9 a 13 h', direccion: 'Av. Urquiza 895' }
const deps = {
  vehiculos: async () => AUTOS,
  negocio: async () => NEGOCIO,
  fotos: async (id) => (id === 'a1' ? { nombre: 'Audi A1', descripcion: 'Audi A1 · 2012', fotos: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] } : id === 'sin' ? { nombre: 'X', fotos: [] } : null),
}
const ej = (n, a) => ejecutarHerramienta(n, a, deps)

describe('declaración (contrato de la app del bot)', () => {
  it('hasta 8 herramientas, nombres válidos, descripciones de hasta 400 letras', () => {
    expect(HERRAMIENTAS.length).toBeLessThanOrEqual(8)
    for (const h of HERRAMIENTAS) {
      expect(h.nombre).toMatch(/^[a-z][a-z0-9_]{0,39}$/)
      expect(h.descripcion.length).toBeLessThanOrEqual(400)
      for (const p of Object.values(h.parametros.propiedades)) expect(['string', 'number', 'integer', 'boolean']).toContain(p.tipo)
      for (const r of h.parametros.requeridos) expect(h.parametros.propiedades).toHaveProperty(r)
    }
  })
  it('hasta 10 reglas de hasta 300 letras', () => {
    expect(REGLAS.length).toBeLessThanOrEqual(10)
    for (const r of REGLAS) expect(r.length).toBeLessThanOrEqual(300)
  })
})

describe('ejecutarHerramienta', () => {
  it('buscar: filtra, resume y trae el id', async () => {
    const r = await ej('buscar_vehiculos', { categoria: 'pickup' })
    expect(r.total).toBe(1)
    expect(r.vehiculos[0]).toMatchObject({ id: 'a2', precio: '$ 66.000.000', condicion: '0km' })
    expect(r.nota).toBeUndefined()
  })
  it('buscar parcial y sin orden avisa que no es un ranking', async () => {
    const r = await ej('buscar_vehiculos', { limite: 1 })
    expect(r.nota).toMatch(/ranking_vehiculos/)
    expect((await ej('buscar_vehiculos', { limite: 1, ordenar: 'precio_asc' })).nota).toBeUndefined()
  })
  it('ranking: el más caro y el más barato comparan pesos y dólares', async () => {
    expect((await ej('ranking_vehiculos', { criterio: 'mas_caro', cantidad: 1 })).vehiculos[0].id).toBe('a2')
    expect((await ej('ranking_vehiculos', { criterio: 'mas_barato', cantidad: 1 })).vehiculos[0].id).toBe('a3')
    expect((await ej('ranking_vehiculos', { criterio: 'mas_caro', cantidad: 99 })).vehiculos.length).toBe(3)
    await expect(ej('ranking_vehiculos', { criterio: 'el mejor' })).rejects.toMatchObject({ status: 400 })
  })
  it('negocio y horario', async () => {
    expect((await ej('consultar_negocio', {})).direccion).toBe('Av. Urquiza 895')
    const r = await ej('verificar_horario', { dia: 'domingo', hora: '11' })
    expect(r).toMatchObject({ abierto: false, dia: 'domingo' })
  })
  it('fotos: hasta 10 rutas del propio API y la leyenda', async () => {
    const r = await ej('enviar_fotos_vehiculo', { id: 'a1' })
    expect(r.imagenes.rutas).toHaveLength(10)
    expect(r.imagenes.rutas[0]).toBe('/vehiculos/a1/foto/0')
    expect(r.imagenes.leyenda).toBe('Audi A1 · 2012')
    expect((await ej('enviar_fotos_vehiculo', { id: 'sin' })).nota).toMatch(/no tiene fotos/)
  })
  it('errores claros: id inventado, sin id, herramienta inexistente', async () => {
    await expect(ej('enviar_fotos_vehiculo', { id: '../../etc/passwd' })).rejects.toMatchObject({ status: 404 })
    await expect(ej('enviar_fotos_vehiculo', {})).rejects.toMatchObject({ status: 400 })
    await expect(ej('borrar_todo', {})).rejects.toMatchObject({ status: 404 })
  })
  it('argumentos raros no rompen nada', async () => {
    expect((await ej('buscar_vehiculos', null)).total).toBe(3)
    expect((await ej('buscar_vehiculos', [1, 2])).total).toBe(3)
  })
})
