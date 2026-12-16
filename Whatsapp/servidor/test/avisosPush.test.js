import { describe, expect, it } from 'vitest'
import { armarAviso } from '../src/avisosPush.js'

const AHORA = 1_800_000_000

describe('armarAviso: qué notificación le llega al celular', () => {
  it('mensaje de un cliente: su nombre y lo que escribió', () => {
    expect(armarAviso({ mensaje: { ts: AHORA, tipo: 'texto', texto: 'Hola, sigue el Polo?' }, nombreChat: 'Juan Pérez', ahoraSeg: AHORA }))
      .toEqual({ titulo: 'Juan Pérez', texto: 'Hola, sigue el Polo?' })
  })

  it('archivos: qué es, y el texto si vino con uno', () => {
    expect(armarAviso({ mensaje: { ts: AHORA, tipo: 'nota_voz' }, nombreChat: 'Juan', ahoraSeg: AHORA }).texto).toBe('🎤 Nota de voz')
    expect(armarAviso({ mensaje: { ts: AHORA, tipo: 'imagen', texto: 'este' }, nombreChat: 'Juan', ahoraSeg: AHORA }).texto).toBe('📷 Foto: este')
  })

  it('grupo: quién lo escribió adelante', () => {
    expect(armarAviso({ mensaje: { ts: AHORA, tipo: 'texto', texto: 'listo', autorNombre: 'Seba' }, nombreChat: 'Ventas', grupo: true, ahoraSeg: AHORA }))
      .toEqual({ titulo: 'Ventas', texto: 'Seba: listo' })
  })

  it('no avisa lo propio, lo silenciado ni lo que llega atrasado', () => {
    expect(armarAviso({ mensaje: { ts: AHORA, deMi: true, texto: 'x' }, ahoraSeg: AHORA })).toBeNull()
    expect(armarAviso({ mensaje: { ts: AHORA, texto: 'x' }, silenciado: true, ahoraSeg: AHORA })).toBeNull()
    expect(armarAviso({ mensaje: { ts: AHORA - 3600, texto: 'x' }, ahoraSeg: AHORA })).toBeNull()
  })
})
