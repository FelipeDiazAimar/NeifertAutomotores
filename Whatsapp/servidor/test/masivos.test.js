import './entorno.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { agregarMensaje, meta, setMeta, upsertChat } from '../src/almacen.js'
import { cambiarMasivo, crearMasivo, frenarMasivos, listarMasivos, RITMO, vueltaMasivos } from '../src/masivos.js'

const MIN = 60_000
const DIEZ = new Date(2026, 11, 28, 10, 0).getTime() // lunes, 10:00 de esta PC
const jid = (n) => `549340600${String(n).padStart(4, '0')}@s.whatsapp.net`
const jids = (n) => Array.from({ length: n }, (_, i) => jid(i))

let enviados
const deps = (ahora, extra = {}) => ({ conectado: () => true, enviarTexto: async (id) => { enviados.push({ id, ahora }) }, ahora, ...extra })
/** Corre el reloj de a 10 s entre dos momentos. */
async function correr(desde, hasta, extra) {
  for (let t = desde; t < hasta; t += 10_000) await vueltaMasivos(deps(t, extra))
}

beforeEach(() => {
  enviados = []
  setMeta({ masivos: [], masivosProximo: 0 })
  jids(1000).forEach((id) => upsertChat(id))
})

describe('mensaje masivo', () => {
  it('valida el texto y los destinos, y saca repetidos y desconocidos', () => {
    expect(() => crearMasivo({ texto: ' ', destinos: [jid(1)] })).toThrow('Falta el mensaje')
    expect(() => crearMasivo({ texto: 'Hola', destinos: ['nadie@s.whatsapp.net'] })).toThrow('al menos un chat')
    expect(crearMasivo({ texto: 'Hola', destinos: [jid(1), jid(1), 'nadie@s.whatsapp.net'] }).total).toBe(1)
  })

  it('respeta el inicio, manda de a uno con pausas y una sola vez a cada chat', async () => {
    crearMasivo({ texto: 'Felices fiestas', destinos: jids(RITMO.cada + 2), inicio: DIEZ + 30 * MIN }, null, DIEZ)
    await correr(DIEZ, DIEZ + 30 * MIN)
    expect(enviados).toHaveLength(0)
    await correr(DIEZ + 30 * MIN, DIEZ + 3 * 60 * MIN)
    expect(enviados.map((e) => e.id)).toEqual(jids(RITMO.cada + 2))
    const pausas = enviados.slice(1).map((e, i) => (e.ahora - enviados[i].ahora) / MIN)
    expect(Math.min(...pausas)).toBeGreaterThanOrEqual(RITMO.pausaMin[0])
    expect(pausas[RITMO.cada - 1]).toBeGreaterThanOrEqual(RITMO.descansoMin[0])
    expect(listarMasivos().lista[0]).toMatchObject({ estado: 'listo', enviados: RITMO.cada + 2, errores: 0 })
  })

  it('no manda fuera de horario, y sigue los días que hagan falta hasta terminar', async () => {
    const siete = DIEZ - 3 * 60 * MIN
    crearMasivo({ texto: 'Hola', destinos: jids(1000) }, null, siete)
    await correr(siete, siete + 24 * 60 * MIN)
    expect(enviados.length).toBeGreaterThan(350)
    expect(enviados.length).toBeLessThan(600)
    for (const e of enviados) {
      expect(new Date(e.ahora).getHours()).toBeGreaterThanOrEqual(RITMO.desde)
      expect(new Date(e.ahora).getHours()).toBeLessThan(RITMO.hasta)
    }
    await correr(siete + 24 * 60 * MIN, siete + 96 * 60 * MIN)
    expect(new Set(enviados.map((e) => e.id)).size).toBe(1000)
    expect(enviados).toHaveLength(1000)
  })

  it('120 empezados a las 16 salen todos en el día', async () => {
    crearMasivo({ texto: 'Felices fiestas', destinos: jids(120) }, null, DIEZ + 6 * 60 * MIN)
    await correr(DIEZ + 6 * 60 * MIN, DIEZ + 11 * 60 * MIN)
    expect(enviados).toHaveLength(120)
  })

  it('sin conexión espera; detenido no manda y se puede seguir', async () => {
    const { id } = crearMasivo({ texto: 'Hola', destinos: jids(2) }, null, DIEZ)
    await correr(DIEZ, DIEZ + 10 * MIN, { conectado: () => false })
    cambiarMasivo(id, 'detener')
    await correr(DIEZ, DIEZ + 10 * MIN)
    expect(enviados).toHaveLength(0)
    cambiarMasivo(id, 'seguir')
    await correr(DIEZ, DIEZ + 10 * MIN)
    expect(enviados).toHaveLength(2)
  })

  it('se frena solo tras 3 errores seguidos o si WhatsApp rechaza la línea', async () => {
    crearMasivo({ texto: 'Hola', destinos: jids(20) }, null, DIEZ)
    await correr(DIEZ, DIEZ + 60 * MIN, { enviarTexto: async () => { throw new Error('rechazado') } })
    expect(listarMasivos().lista[0]).toMatchObject({ estado: 'detenido', enviados: 0, errores: 3 })
    crearMasivo({ texto: 'Otro', destinos: jids(2) }, null, DIEZ)
    frenarMasivos('403')
    expect(listarMasivos().lista.every((c) => c.estado === 'detenido')).toBe(true)
  })

  it('si se cortó sin guardar el avance, no le repite a quien ya lo tiene', async () => {
    crearMasivo({ texto: 'Hola', destinos: jids(2) }, null, DIEZ)
    agregarMensaje(jid(0), { id: 'YA', deMi: true, ts: DIEZ / 1000 + 5, tipo: 'texto', texto: 'Hola' })
    await correr(DIEZ + MIN, DIEZ + 10 * MIN)
    expect(enviados.map((e) => e.id)).toEqual([jid(1)])
    expect(meta().masivos[0].estado).toBe('listo')
  })
})
