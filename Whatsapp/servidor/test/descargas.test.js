import './entorno.js'
import { PassThrough } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { crearCifrador, crearDescifrador } from '../src/cifradoFlujo.js'
import { LATIDO_MS, TRABADA_MS, abrirDescarga, esperarSiPausada, estadoDescarga, pausarDescarga, seguirDescarga } from '../src/descargas.js'
import { zipEnVivo } from '../src/exportar.js'

const abiertas = []
const abrir = (datos) => {
  const d = abrirDescarga({ id: 'abc', pc: 'pc1', total: 100, avisar: () => {}, cortar: () => d.cerrar(), ...datos })
  abiertas.push(d)
  return d
}
afterEach(() => {
  vi.useRealTimers()
  for (const d of abiertas.splice(0)) d.cerrar()
})

describe('respaldos que se están bajando', () => {
  it('cada PC ve el suyo; se pausa con su id y se sigue desde esa PC', () => {
    const avisar = vi.fn()
    const d = abrir({ avisar })
    abrir({ id: 'def', pc: 'pc2' })
    d.hechos = 40
    expect(estadoDescarga('pc1')).toEqual({ estado: 'bajando', hechos: 40, total: 100 })
    expect([pausarDescarga('otro'), pausarDescarga(''), pausarDescarga('abc')]).toEqual([false, false, true])
    expect([estadoDescarga('pc1').estado, estadoDescarga('pc2').estado]).toEqual(['pausada', 'bajando'])
    expect([seguirDescarga('pc3'), seguirDescarga('pc1')]).toEqual([false, true])
    expect(avisar).toHaveBeenCalledTimes(2)
    d.cerrar()
    expect(estadoDescarga('pc1')).toBeUndefined()
  })

  it('empezar otra en la misma PC reemplaza a la anterior, que al cerrarse no la borra', () => {
    const cortar = vi.fn()
    const vieja = abrir({ cortar })
    abrir({ id: 'nueva' })
    expect(cortar).toHaveBeenCalled()
    vieja.cerrar()
    expect(estadoDescarga('pc1')).toBeDefined()
  })

  it('en pausa no manda archivos, solo latidos, y sale entero al seguir', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const cifrador = crearCifrador('clave')
    const claro = buffer(cifrador.pipe(new PassThrough()).pipe(crearDescifrador('clave')))
    const d = abrir()
    const latido = vi.fn(() => cifrador.latido())
    const zip = zipEnVivo(cifrador, { turno: () => esperarSiPausada(d, { latido, cortada: () => false }) })
    pausarDescarga('abc')
    let agregado = false
    const agregando = zip.agregar('foto.jpg', Buffer.from('FOTO'), { comprimir: false }).then(() => (agregado = true))
    await vi.advanceTimersByTimeAsync(LATIDO_MS * 2 + 2000)
    expect(latido).toHaveBeenCalledTimes(2)
    expect(agregado).toBe(false)
    seguirDescarga('pc1')
    await vi.advanceTimersByTimeAsync(1000)
    await agregando
    await zip.terminar()
    expect((await claro).includes(Buffer.from('FOTO'))).toBe(true)
  })

  it('si no sale un byte por 2 minutos (se cortó la luz en esa PC) la corta; en pausa, no', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    abrir({ salida: () => 5000 })
    pausarDescarga('abc')
    vi.advanceTimersByTime(TRABADA_MS * 3)
    expect(estadoDescarga('pc1')).toBeDefined()
    seguirDescarga('pc1')
    vi.advanceTimersByTime(TRABADA_MS)
    expect(estadoDescarga('pc1')).toBeDefined()
    vi.advanceTimersByTime(LATIDO_MS * 2)
    expect(estadoDescarga('pc1')).toBeUndefined()
  })
})
