import './entorno.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { completarRespaldoLocal, desdeRespaldoLocal, registrarRespaldoLocal, respaldoCortado, revisarRespaldoLocal, vistaRespaldoLocal } from '../src/respaldoLocal.js'

// La base se simula con un objeto en memoria.
let guardado
let almacen
const USUARIOS = [
  { id: 'u-admin', rol: 'admin' },
  { id: 'u-dueno', rol: 'dueno' },
  { id: 'u-bruno', rol: 'vendedor' },
  { id: 'u-nico', rol: 'vendedor' },
]
let alertas
const rest = async (ruta, opciones = {}) => {
  if (opciones.metodo === 'POST') {
    alertas.push(opciones.cuerpo)
    return [{ id: alertas.length }]
  }
  return USUARIOS
}
const dia = (n, h = 12) => new Date(Date.UTC(2027, 0, 1 + n, h))
const revisar = (ahora, extra = {}) => revisarRespaldoLocal({ almacen, ahora, rest, configurado: true, ...extra })

beforeEach(() => {
  guardado = null
  alertas = []
  almacen = { leer: async () => guardado, guardar: async (v) => { guardado = structuredClone(v) } }
})

describe('respaldo local (el que se baja a mano)', () => {
  it('cada respaldo queda anotado en la base con quién, cuántos chats y mensajes', async () => {
    await registrarRespaldoLocal({ usuario: 'Feli', chats: 40, mensajes: 9000, conArchivos: true, hasta: 1800000000 }, { almacen, rest, ahora: dia(0) })
    await registrarRespaldoLocal({ usuario: 'Bruno', chats: 41, mensajes: 9100, conArchivos: false }, { almacen, rest, ahora: dia(2) })
    expect(guardado.ultimo).toBe(dia(2).toISOString())
    expect(guardado.historial).toHaveLength(2)
    expect(guardado.historial[0]).toMatchObject({ usuario: 'Bruno', chats: 41, mensajes: 9100, conArchivos: false })
    expect(guardado.historial[1]).toMatchObject({ usuario: 'Feli', conArchivos: true, hasta: 1800000000 })
  })

  it('es completo hasta que uno termina; después sale desde 2 días antes del último terminado', async () => {
    expect(await desdeRespaldoLocal('pc1', { almacen })).toBe(0)
    const primero = await registrarRespaldoLocal({ pc: 'pc1', chats: 1, mensajes: 1, hasta: 1800000000 }, { almacen, rest, ahora: dia(0) })
    expect(await desdeRespaldoLocal('pc1', { almacen })).toBe(0) // todavía bajando, o se cortó
    await completarRespaldoLocal(primero.ts, { archivos: 7 }, { almacen })
    expect(guardado.historial[0]).toMatchObject({ completo: true, archivos: 7 })
    await registrarRespaldoLocal({ pc: 'pc1', chats: 1, mensajes: 1, hasta: 1800900000 }, { almacen, rest, ahora: dia(7) })
    expect(await desdeRespaldoLocal('pc1', { almacen })).toBe(1800000000 - 2 * 86400)
    expect(await desdeRespaldoLocal('pc2', { almacen })).toBe(0) // otra PC no tiene esos archivos: le toca entero
  })

  it('guarda solo los últimos 120', async () => {
    for (let i = 0; i < 125; i++) await registrarRespaldoLocal({ chats: 1, mensajes: i }, { almacen, rest, ahora: dia(i) })
    expect(guardado.historial).toHaveLength(120)
    expect(guardado.historial[0].mensajes).toBe(124)
  })

  it('si la base falla al anotar, no tira (el respaldo ya se hizo)', async () => {
    const rota = { leer: async () => null, guardar: async () => { throw new Error('base caída') } }
    await expect(registrarRespaldoLocal({ chats: 1, mensajes: 1 }, { almacen: rota, rest })).resolves.toBeNull()
  })
})

describe('respaldo local que se cortó', () => {
  it('lo sabe la PC que lo bajaba, hasta que termina uno o pasa una semana', async () => {
    const cortado = (pc, ahora = dia(1)) => respaldoCortado(pc, { almacen, ahora })
    expect(await cortado('pc1')).toBe(false)
    await registrarRespaldoLocal({ pc: 'pc1', chats: 1, mensajes: 1 }, { almacen, rest, ahora: dia(0) })
    expect([await cortado('pc1'), await cortado('pc2'), await cortado('')]).toEqual([true, false, false])
    expect(await cortado('pc1', dia(8))).toBe(false)
    const otro = await registrarRespaldoLocal({ pc: 'pc1', chats: 1, mensajes: 1 }, { almacen, rest, ahora: dia(1) })
    await completarRespaldoLocal(otro.ts, {}, { almacen })
    expect(await cortado('pc1')).toBe(false)
  })

  it('dos PCs que anotan a la vez no se pisan', async () => {
    const [a, b] = await Promise.all(['pc1', 'pc2'].map((pc, i) => registrarRespaldoLocal({ pc, chats: 1, mensajes: 1 }, { almacen, rest, ahora: dia(i) })))
    await Promise.all([a, b].map((r) => completarRespaldoLocal(r.ts, { archivos: 3 }, { almacen })))
    expect(guardado.historial.map((h) => [h.pc, h.completo])).toEqual([['pc2', true], ['pc1', true]])
  })
})

describe('aviso si falta el respaldo local', () => {
  it('al anotar un respaldo se marcan como hechas las alertas pendientes', async () => {
    const pedidos = []
    const espia = async (ruta, opciones) => pedidos.push({ ruta, ...opciones })
    await registrarRespaldoLocal({ chats: 1, mensajes: 1 }, { almacen, ahora: dia(0), rest: espia, configurado: true })
    expect(pedidos).toHaveLength(1)
    expect(pedidos[0]).toMatchObject({ metodo: 'PATCH', cuerpo: { hecha: true, hecha_en: dia(0).toISOString() } })
    expect(decodeURIComponent(pedidos[0].ruta)).toBe('alertas?hecha=eq.false&titulo=like.*respaldo local de WhatsApp')
  })

  it('el primer día no avisa: empieza a contar desde que se vigila', async () => {
    await revisar(dia(0))
    expect(alertas).toHaveLength(0)
    expect(guardado.vigilarDesde).toBe(dia(0).toISOString())
    await revisar(dia(7))
    expect(alertas).toHaveLength(0)
  })

  it('a los 7 días sin ninguno avisa a admin, dueño y a los marcados; no a los demás', async () => {
    await revisar(dia(0))
    await revisar(dia(7, 13))
    expect(alertas.map((a) => a.asignado_a)).toEqual(['u-admin', 'u-dueno'])
    expect(alertas[0].titulo).toMatch(/respaldo local/i)
    expect(alertas[0].descripcion).toMatch(/ningún respaldo local/)
  })

  it('suma a los usuarios elegidos en el panel', async () => {
    const { config, setConfig } = await import('../src/almacen.js')
    setConfig({ avisarRespaldo: ['u-bruno'] })
    try {
      await revisar(dia(0))
      await revisar(dia(8))
      expect(alertas.map((a) => a.asignado_a)).toEqual(['u-admin', 'u-dueno', 'u-bruno'])
    } finally {
      setConfig({ avisarRespaldo: [] })
      expect(config().avisarRespaldo).toEqual([])
    }
  })

  it('avisa una vez por semana, no cada día', async () => {
    await revisar(dia(0))
    await revisar(dia(8, 0))
    await revisar(dia(9, 5))
    expect(alertas).toHaveLength(2)
    await revisar(dia(15, 13))
    expect(alertas).toHaveLength(4)
  })

  it('un respaldo reciente corta el aviso; hacer uno nuevo reinicia la cuenta', async () => {
    await revisar(dia(0))
    await registrarRespaldoLocal({ chats: 1, mensajes: 1 }, { almacen, rest, ahora: dia(2) })
    await revisar(dia(8))
    expect(alertas).toHaveLength(0)
    await revisar(dia(10))
    expect(alertas).toHaveLength(2)
    expect(alertas[0].descripcion).toMatch(/último respaldo local/)
  })

  it('sin el CRM configurado no crea alertas y no revienta', async () => {
    await revisar(dia(0), { configurado: false })
    await revisar(dia(9), { configurado: false })
    expect(alertas).toHaveLength(0)
  })

  it('la vista dice cuántos días pasaron y si está atrasado', async () => {
    await registrarRespaldoLocal({ chats: 1, mensajes: 1 }, { almacen, rest, ahora: dia(0) })
    expect(await vistaRespaldoLocal({ almacen, ahora: dia(2) })).toMatchObject({ atrasado: false, diasSinRespaldo: 2 })
    expect(await vistaRespaldoLocal({ almacen, ahora: dia(8) })).toMatchObject({ atrasado: true, diasSinRespaldo: 8, avisoDias: 7 })
  })
})
