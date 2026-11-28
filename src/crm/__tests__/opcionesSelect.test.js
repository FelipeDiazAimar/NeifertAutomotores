import { describe, it, expect } from 'vitest'
import { distinguirRepetidos, opcionesClientes, opcionesVehiculos } from '../lib/opcionesSelect'

describe('opciones de los selects', () => {
  it('dos clientes con el mismo nombre y teléfono se distinguen por cuándo se cargaron', () => {
    const ops = opcionesClientes([
      { id: 'a', nombre: 'Eduardo lorenzatti', telefono: '3564 58-2268 ', creado_en: '2026-11-28T14:16:53Z' },
      { id: 'b', nombre: 'Eduardo lorenzatti', telefono: '3564 58-2268', creado_en: '2026-11-28T14:14:45Z' },
      { id: 'c', nombre: 'Ana Pérez', telefono: '3564000000', creado_en: '2026-11-28T10:00:00Z' },
    ])
    expect(ops[0].sub).toBe('3564 58-2268 · alta 28/11, 11:16')
    expect(ops[1].sub).toBe('3564 58-2268 · alta 28/11, 11:14')
    expect(ops[2].sub).toBe('3564000000') // el que no se repite queda como estaba
    expect(ops.every((o) => !('creado_en' in o))).toBe(true)
  })

  it('sin fecha de alta no inventa nada', () => {
    const ops = distinguirRepetidos([{ id: 'a', label: 'X', sub: '1' }, { id: 'b', label: 'x', sub: '1' }])
    expect(ops.map((o) => o.sub)).toEqual(['1', '1'])
  })

  it('vehículos: marca, modelo y versión; año y patente de dato extra', () => {
    const [v] = opcionesVehiculos([{ id: 'v', marca: 'Toyota', modelo: 'Hilux', version: 'SRX', anio: 2019, patente: 'AB123CD' }])
    expect(v).toMatchObject({ id: 'v', label: 'Toyota Hilux SRX', sub: '2019 · AB123CD' })
    expect(opcionesVehiculos([{ id: 'w', marca: 'Fiat', modelo: 'Cronos' }])[0].sub).toBeUndefined()
  })
})
