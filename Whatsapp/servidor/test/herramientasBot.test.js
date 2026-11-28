import './entorno.js'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { rutasBot } from '../src/bot.js'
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
  it('las 5 herramientas, con criterio, dia e id como únicos requeridos', () => {
    expect(HERRAMIENTAS.map((h) => h.nombre)).toEqual(['buscar_vehiculos', 'ranking_vehiculos', 'consultar_negocio', 'verificar_horario', 'enviar_fotos_vehiculo'])
    expect(HERRAMIENTAS.map((h) => h.parametros.requeridos)).toEqual([[], ['criterio'], [], ['dia'], ['id']])
  })
  it('hasta 10 reglas de hasta 300 letras, sin repetir', () => {
    expect(REGLAS.length).toBeGreaterThan(0)
    expect(REGLAS.length).toBeLessThanOrEqual(10)
    for (const r of REGLAS) expect(r.length).toBeLessThanOrEqual(300)
    expect(new Set(REGLAS).size).toBe(REGLAS.length)
  })
})

describe('ejecutarHerramienta (con dependencias de prueba)', () => {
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
  it('ranking: el más caro y el más barato comparan pesos y dólares; la cantidad se acota a 1..5', async () => {
    expect((await ej('ranking_vehiculos', { criterio: 'mas_caro', cantidad: 1 })).vehiculos[0].id).toBe('a2')
    expect((await ej('ranking_vehiculos', { criterio: 'mas_barato', cantidad: 1 })).vehiculos[0].id).toBe('a3')
    expect((await ej('ranking_vehiculos', { criterio: 'mas_caro', cantidad: 99 })).vehiculos.length).toBe(3)
    expect((await ej('ranking_vehiculos', { criterio: 'mas_nuevo', cantidad: -3 })).vehiculos).toHaveLength(1)
  })
  it('ranking con criterio inválido o sin criterio: error con nota (no tira)', async () => {
    expect(await ej('ranking_vehiculos', { criterio: 'el mejor' })).toMatchObject({ error: 'criterio_invalido', nota: expect.stringContaining('mas_barato') })
    expect((await ej('ranking_vehiculos', {})).error).toBe('criterio_invalido')
  })
  it('negocio y horario', async () => {
    expect((await ej('consultar_negocio', {})).direccion).toBe('Av. Urquiza 895')
    const r = await ej('verificar_horario', { dia: 'domingo', hora: '11' })
    expect(r).toMatchObject({ abierto: false, dia: 'domingo' })
  })
  it('fotos: hasta 10 rutas del propio API, total y leyenda con nombre y precio', async () => {
    const r = await ej('enviar_fotos_vehiculo', { id: 'a1' })
    expect(r).toMatchObject({ id: 'a1', nombre: 'Audi A1', total_fotos: 10 })
    expect(r.imagenes.rutas).toHaveLength(10)
    expect(r.imagenes.rutas[0]).toBe('/vehiculos/a1/foto/0')
    expect(r.imagenes.leyenda).toBe('Audi A1 - U$S 14.100')
    expect(await ej('enviar_fotos_vehiculo', { id: 'sin' })).toMatchObject({ total_fotos: 0, nota: expect.stringMatching(/no tiene fotos/) })
  })
  it('fotos: sin precio la leyenda usa la descripción; el id va codificado en la ruta', async () => {
    const solo = { ...deps, vehiculos: async () => [], fotos: async () => ({ nombre: 'Audi A1', descripcion: 'Audi A1 · 2012', fotos: [1] }) }
    expect((await ejecutarHerramienta('enviar_fotos_vehiculo', { id: 'a 1/x' }, solo)).imagenes).toEqual({ rutas: ['/vehiculos/a%201%2Fx/foto/0'], leyenda: 'Audi A1 · 2012' })
    const sinCatalogo = { ...solo, vehiculos: async () => { throw new Error('caído') } }
    expect((await ejecutarHerramienta('enviar_fotos_vehiculo', { id: 'a1' }, sinCatalogo)).imagenes.leyenda).toBe('Audi A1 · 2012')
  })
  it('fotos: errores con nota para id inventado, sin id o que no es texto', async () => {
    expect(await ej('enviar_fotos_vehiculo', { id: '../../etc/passwd' })).toMatchObject({ error: 'id_inexistente', nota: expect.stringContaining('buscalo de nuevo') })
    expect(await ej('enviar_fotos_vehiculo', {})).toMatchObject({ error: 'falta_id', nota: expect.any(String) })
    expect((await ej('enviar_fotos_vehiculo', { id: { a: 1 } })).error).toBe('falta_id')
    expect((await ej('enviar_fotos_vehiculo', { id: '  ' })).error).toBe('falta_id')
  })
  it('herramienta inexistente: la única que tira (404)', async () => {
    await expect(ej('borrar_todo', {})).rejects.toMatchObject({ status: 404, message: expect.stringContaining('borrar_todo') })
    await expect(ej('toString', {})).rejects.toMatchObject({ status: 404 })
  })
  it('si falla leer el catálogo, el negocio o las fotos: sin_acceso, y el detalle va al log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const roto = { vehiculos: async () => { throw new Error('supabase caído') }, negocio: async () => { throw new Error('sin red') }, fotos: async () => { throw new Error('r2 caído') } }
    const casos = [['buscar_vehiculos', {}, 'catálogo'], ['ranking_vehiculos', { criterio: 'mas_caro' }, 'catálogo'], ['consultar_negocio', {}, 'horarios'], ['verificar_horario', { dia: 'hoy' }, 'horarios'], ['enviar_fotos_vehiculo', { id: 'a1' }, 'fotos']]
    for (const [nombre, args, dato] of casos) expect(await ejecutarHerramienta(nombre, args, roto)).toMatchObject({ error: 'sin_acceso', sin_acceso_a: expect.stringContaining(dato) })
    expect(log).toHaveBeenCalledWith(expect.stringContaining('buscar_vehiculos'), 'supabase caído')
    log.mockRestore()
  })
  it('argumentos raros no rompen nada', async () => {
    for (const raro of [null, undefined, 'hola', 7, [1, 2]]) expect((await ej('buscar_vehiculos', raro)).total).toBe(3)
    expect((await ej('buscar_vehiculos', { marca: { a: 1 }, q: 'x'.repeat(5000) })).total).toBe(0)
    expect((await ej('verificar_horario', { dia: 'x'.repeat(500), hora: { a: 1 } })).error).toBe('dia_invalido')
    expect((await ej('verificar_horario', 'hola')).abierto).toBeDefined()
  })
})

// Por HTTP, con las funciones reales del CRM. Supabase es de mentira (catálogo y contenido de la página); lo que sale hacia la prueba (127.0.0.1) pasa de verdad.
const FILAS = [
  { id: 'a1', marca: 'Toyota', modelo: 'Hilux', version: 'SRX', anio: 2021, km: 60000, combustible: 'Diésel', transmision: 'Manual', moneda: 'USD', precio: 42000, precio_usd: 42000, estado: 'disponible', es_nuevo: false, categoria: 'pickup', imagen_principal: 'https://r2.test/1.png', imagenes: ['https://r2.test/1.png', 'https://r2.test/2.png'], descripcion: '' },
  { id: 'a2', marca: 'Ford', modelo: 'Ranger', version: 'XLS', anio: 2026, km: 0, combustible: 'Diésel', transmision: 'Automática', moneda: 'ARS', precio: 60000000, precio_usd: 50000, estado: 'reservado', es_nuevo: true, categoria: 'pickup', imagen_principal: null, imagenes: [], descripcion: '' },
  { id: 'a3', marca: 'Chevrolet', modelo: 'Tracker', version: 'Premier', anio: 2023, km: 25000, combustible: 'Nafta', transmision: 'Automática', moneda: 'USD', precio: 27000, precio_usd: 27000, estado: 'disponible', es_nuevo: false, categoria: 'suv', imagen_principal: null, imagenes: [], descripcion: '' },
]
const fetchReal = globalThis.fetch
let servidor
let base
const ruta = (fn) => async (req, res) => {
  try {
    res.json(await fn(req))
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
}
const llamar = async (nombre, args, telefono = null) => {
  const r = await fetch(`${base}/herramientas/${nombre}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args, telefono }) })
  return { status: r.status, cuerpo: await r.json() }
}

describe('herramientas del bot por HTTP (/api/bot/herramientas)', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url, ...resto) => {
      if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, ...resto)
      const cuerpo = String(url).includes('contenido_sitio') ? [] : FILAS
      return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    const app = express()
    app.use(express.json())
    app.use('/api/bot', rutasBot({ ruta, accion: (_n, fn) => ruta(fn) }))
    await new Promise((r) => (servidor = app.listen(0, '127.0.0.1', r)))
    base = `http://127.0.0.1:${servidor.address().port}/api/bot`
  })
  afterAll(() => {
    servidor.close()
    vi.unstubAllGlobals()
  })

  it('GET declara las herramientas y las reglas tal cual las exporta el módulo', async () => {
    const r = await (await fetch(`${base}/herramientas`)).json()
    expect(r).toEqual({ herramientas: HERRAMIENTAS, reglas: REGLAS })
  })

  it('buscar_vehiculos filtra, resume y avisa si la lista es parcial y sin orden', async () => {
    const todos = (await llamar('buscar_vehiculos', {})).cuerpo
    expect(todos.total).toBe(3)
    expect(todos.vehiculos[0]).toMatchObject({ id: 'a1', nombre: 'Toyota Hilux SRX', precio: 'U$S 42.000', condicion: 'usado' })
    expect(todos.vehiculos[0].imagen).toBeUndefined()
    const pickups = (await llamar('buscar_vehiculos', { categoria: 'pickup', disponibles: true })).cuerpo
    expect(pickups.vehiculos.map((v) => v.id)).toEqual(['a1'])
    const parcial = (await llamar('buscar_vehiculos', { limite: 1 })).cuerpo
    expect(parcial).toMatchObject({ total: 3 })
    expect(parcial.nota).toContain('ranking_vehiculos')
    expect((await llamar('buscar_vehiculos', { limite: 1, ordenar: 'precio_asc' })).cuerpo.nota).toBeUndefined()
  })

  it('buscar_vehiculos con abuso (límite 9999, precio negativo, filtros raros, args que no son objeto) no rompe', async () => {
    expect((await llamar('buscar_vehiculos', { limite: 9999 })).cuerpo.vehiculos).toHaveLength(3)
    expect((await llamar('buscar_vehiculos', { limite: -4 })).cuerpo.vehiculos).toHaveLength(1)
    expect((await llamar('buscar_vehiculos', { precioMax: -5 })).cuerpo).toMatchObject({ total: 0, vehiculos: [] })
    expect((await llamar('buscar_vehiculos', { __proto__: 1, constructor: 'x', marca: { a: 1 }, q: 'x'.repeat(5000) })).status).toBe(200)
    expect((await llamar('buscar_vehiculos', 'hola')).cuerpo.total).toBe(3)
  })

  it('ranking_vehiculos ordena (pesos y dólares juntos), acota la cantidad y rechaza criterios inválidos', async () => {
    expect((await llamar('ranking_vehiculos', { criterio: 'mas_barato', cantidad: 1 })).cuerpo.vehiculos.map((v) => v.id)).toEqual(['a3'])
    expect((await llamar('ranking_vehiculos', { criterio: 'mas_caro', cantidad: 1 })).cuerpo.vehiculos.map((v) => v.id)).toEqual(['a2']) // 50.000 USD equivalentes
    expect((await llamar('ranking_vehiculos', { criterio: 'menos_km', condicion: 'usado' })).cuerpo.vehiculos.map((v) => v.id)).toEqual(['a3', 'a1'])
    expect((await llamar('ranking_vehiculos', { criterio: 'mas_nuevo', cantidad: 999 })).cuerpo.vehiculos).toHaveLength(3)
    expect((await llamar('ranking_vehiculos', { criterio: 'el_mejor' })).cuerpo.error).toBe('criterio_invalido')
    expect((await llamar('ranking_vehiculos', {})).cuerpo.error).toBe('criterio_invalido')
  })

  it('consultar_negocio y verificar_horario', async () => {
    const n = (await llamar('consultar_negocio', {})).cuerpo
    expect(n.direccion).toBeTruthy()
    expect(n.horarios).toBeTruthy()
    const a = (await llamar('verificar_horario', { dia: 'mañana', hora: '10:00' })).cuerpo
    expect(typeof a.abierto).toBe('boolean')
    // Argumentos raros: responde igual, sin romperse.
    expect((await llamar('verificar_horario', { dia: 'x'.repeat(500), hora: { a: 1 } })).status).toBe(200)
    expect((await llamar('verificar_horario', {})).status).toBe(200)
  })

  it('enviar_fotos_vehiculo devuelve las rutas y la leyenda; los casos raros dan error claro', async () => {
    const r = (await llamar('enviar_fotos_vehiculo', { id: 'a1' })).cuerpo
    expect(r).toMatchObject({ id: 'a1', nombre: 'Toyota Hilux SRX', total_fotos: 2 })
    expect(r.imagenes.rutas).toEqual(['/vehiculos/a1/foto/0', '/vehiculos/a1/foto/1'])
    expect(r.imagenes.leyenda).toBe('Toyota Hilux SRX - U$S 42.000')
    expect((await llamar('enviar_fotos_vehiculo', { id: 'a3' })).cuerpo).toMatchObject({ total_fotos: 0, nota: 'Ese auto todavía no tiene fotos cargadas.' })
    expect((await llamar('enviar_fotos_vehiculo', { id: 'nada' })).cuerpo.error).toBe('id_inexistente')
    expect((await llamar('enviar_fotos_vehiculo', { id: '../../etc/passwd' })).cuerpo.error).toBe('id_inexistente')
    expect((await llamar('enviar_fotos_vehiculo', {})).cuerpo.error).toBe('falta_id')
  })

  it('herramienta inexistente: 404 con { error }', async () => {
    const r = await llamar('borrar_todo', {})
    expect(r.status).toBe(404)
    expect(r.cuerpo.error).toContain('borrar_todo')
  })
})
