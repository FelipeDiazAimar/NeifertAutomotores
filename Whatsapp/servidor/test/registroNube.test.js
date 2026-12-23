import './entorno.js'
import { describe, expect, it, vi } from 'vitest'
import { log } from '../src/eventos.js'
import { ARRANQUE, CIERRE, copiarRegistroALaNube, diagnosticoArranque, duracion } from '../src/registroNube.js'

const MIN = 60e3
const ahora = new Date('2026-12-23T15:00:00Z').getTime()
const l = (minutos, texto, detalle = '') => ({ ts: ahora - minutos * MIN, nivel: 'info', texto, detalle })

describe('qué pasó con la corrida anterior', () => {
  it('primera vez: no dice nada', () => {
    expect(diagnosticoArranque({ items: [], encendidaDesde: ahora, ahora })).toBeNull()
  })

  it('cerró bien: dice cuánto estuvo apagado y por qué, aunque haya entradas después del cierre', () => {
    const r = diagnosticoArranque({ items: [l(125, 'Vista cerrada'), l(125, CIERRE, 'lo pidió la app'), l(300, `${ARRANQUE} en x`)], encendidaDesde: ahora - 900 * MIN, ahora })
    expect(r).toMatchObject({ nivel: 'info', detalle: expect.stringContaining('2 h 5 min · se había cerrado bien: lo pidió la app') })
  })

  it('cortado de golpe: cuenta desde el último latido y mira si Windows se reinició', () => {
    const items = [l(90, 'WhatsApp conectado'), l(100, `${ARRANQUE} en x`), l(200, CIERRE)]
    const reinicio = diagnosticoArranque({ items, latido: ahora - 40 * MIN, encendidaDesde: ahora - 2 * MIN, ahora })
    expect(reinicio).toMatchObject({ nivel: 'error', texto: expect.stringMatching(/cortado de golpe/) })
    expect(reinicio.detalle).toMatch(/estuvo caído 40 min · La PC se reinició/)
    expect(diagnosticoArranque({ items, latido: ahora - 40 * MIN, encendidaDesde: ahora - 900 * MIN, ahora }).detalle).toMatch(/Windows no se reinició/)
  })

  it('duraciones', () => {
    expect([duracion(5e3), duracion(59 * MIN), duracion(61 * MIN), duracion(50 * 60 * MIN)]).toEqual(['menos de 1 minuto', '59 min', '1 h 1 min', '2 días 2 h'])
  })
})

it('copia el registro a la base en tandas, con la explicación, y reintenta si la base no responde', async () => {
  vi.useFakeTimers()
  try {
    const guardarEn = vi.fn().mockRejectedValueOnce(new Error('sin internet')).mockResolvedValue()
    copiarRegistroALaNube({ guardarEn })
    log('aviso', 'No se pudo renovar el candado de la línea', 'timeout')
    log('ok', 'Otra cosa')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(guardarEn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(guardarEn).toHaveBeenCalledTimes(2)
    const [clave, valor] = guardarEn.mock.calls[1]
    expect(clave).toBe('registro')
    expect(valor.items[1]).toMatchObject({ origen: 'Supabase', que: expect.any(String), hacer: expect.any(String) })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(guardarEn).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
