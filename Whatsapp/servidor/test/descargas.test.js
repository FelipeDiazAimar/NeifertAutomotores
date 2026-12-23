import './entorno.js'
import { PassThrough } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearCifrador, crearDescifrador } from '../src/cifradoFlujo.js'
import { LATIDO_MS, TRABADA_MS, abrirDescarga, esperarTurno, estadoRespaldo, pausarDescargas, seEstaBajando, seguirDescargas } from '../src/descargas.js'
import { zipEnVivo } from '../src/exportar.js'

const abiertas = []
const abrir = (datos) => {
  const d = abrirDescarga({ avisar: () => {}, cortar: () => d.cerrar(), ...datos })
  abiertas.push(d)
  return d
}
let respaldo
beforeEach(() => {
  respaldo = { id: 'abc', pc: 'pc1', total: 100, hechas: [0], partes: [{ bytes: 30 }, { bytes: 30 }, { bytes: 40 }] }
})
afterEach(() => {
  vi.useRealTimers()
  for (const d of abiertas.splice(0)) d.cerrar()
})

describe('partes del respaldo que se están bajando', () => {
  it('el avance suma lo que ya terminó; sin ninguna parte bajando, está en pausa', () => {
    expect(estadoRespaldo(respaldo)).toEqual({ estado: 'pausada', hechos: 30, total: 100, parte: 2, partes: 3, pc: 'pc1' })
    const d = abrir({ respaldo, parte: 1 })
    d.hechos = 10
    expect(estadoRespaldo(respaldo)).toMatchObject({ estado: 'bajando', hechos: 40 })
    expect(pausarDescargas('otro')).toBe(0)
    expect(pausarDescargas('abc')).toBe(1)
    expect(estadoRespaldo(respaldo).estado).toBe('pausada')
    expect(seguirDescargas('abc')).toBe(1)
    d.cerrar() // se apagó esa PC
    expect(estadoRespaldo(respaldo)).toMatchObject({ estado: 'pausada', hechos: 30 })
  })

  it('salen de a una y en orden; si se cancela la anterior, sigue la próxima', async () => {
    const [uno, dos] = [abrir({ respaldo, parte: 1 }), abrir({ respaldo, parte: 2 })]
    const latido = vi.fn()
    let paso = false
    const espera = esperarTurno(dos, { latido, cortada: () => false, cadaMs: 5 }).then(() => (paso = true))
    await new Promise((r) => setTimeout(r, 30))
    expect(paso).toBe(false)
    expect(latido).toHaveBeenCalledTimes(1) // el primero va enseguida, para que el navegador la muestre
    uno.cerrar()
    await espera
  })

  it('pedir de nuevo la misma parte reemplaza a la anterior', () => {
    const cortar = vi.fn()
    abrir({ respaldo, parte: 1, cortar })
    abrir({ respaldo, parte: 1 })
    expect(cortar).toHaveBeenCalled()
  })

  it('en pausa no manda archivos, solo latidos, y sale entero al seguir', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const cifrador = crearCifrador('clave')
    const claro = buffer(cifrador.pipe(new PassThrough()).pipe(crearDescifrador('clave')))
    const d = abrir({ respaldo, parte: 1 })
    const latido = vi.fn(() => cifrador.latido())
    const zip = zipEnVivo(cifrador, { turno: () => esperarTurno(d, { latido, cortada: () => false }) })
    pausarDescargas('abc')
    let agregado = false
    const agregando = zip.agregar('foto.jpg', Buffer.from('FOTO'), { comprimir: false }).then(() => (agregado = true))
    await vi.advanceTimersByTimeAsync(LATIDO_MS * 2 + 2000)
    expect(latido).toHaveBeenCalledTimes(3)
    expect(agregado).toBe(false)
    seguirDescargas('abc')
    await vi.advanceTimersByTimeAsync(1000)
    await agregando
    await zip.terminar()
    expect((await claro).includes(Buffer.from('FOTO'))).toBe(true)
  })

  it('si no sale un byte por 2 minutos (se cortó la luz en esa PC) las corta todas; en pausa, no', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    abrir({ respaldo, parte: 1, salida: () => 5000 })
    abrir({ respaldo, parte: 2 })
    pausarDescargas('abc')
    vi.advanceTimersByTime(TRABADA_MS * 3)
    expect(seEstaBajando('abc')).toBe(true)
    seguirDescargas('abc')
    vi.advanceTimersByTime(TRABADA_MS - LATIDO_MS)
    expect(seEstaBajando('abc')).toBe(true)
    vi.advanceTimersByTime(LATIDO_MS * 3)
    expect(seEstaBajando('abc')).toBe(false)
  })
})
