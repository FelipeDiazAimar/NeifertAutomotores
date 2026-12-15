import './entorno.js'
import { spawnSync } from 'node:child_process'
import ffmpegPath from 'ffmpeg-static'
import { describe, expect, it } from 'vitest'
import { aMp3, aNotaDeVoz, duracionOgg, enviarConRango } from '../src/audio.js'

/** Las páginas del Ogg: [{ datos }] con el contenido de cada una. */
function paginas(ogg) {
  const out = []
  for (let p = 0; p < ogg.length && ogg.toString('latin1', p, p + 4) === 'OggS'; ) {
    const segs = ogg[p + 26]
    const cuerpo = ogg.subarray(p + 27, p + 27 + segs).reduce((s, x) => s + x, 0)
    out.push({ datos: ogg.subarray(p + 27 + segs, p + 27 + segs + cuerpo) })
    p += 27 + segs + cuerpo
  }
  return out
}

describe('nota de voz con el mismo formato que la del celular (el iPhone es exigente)', () => {
  it('etiqueta "WhatsApp" sin comentarios, modo voz, paquetes de varios tramos y un archivo que se puede leer', async () => {
    const fuente = spawnSync(ffmpegPath, ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', '-c:a', 'libopus', '-f', 'webm', 'pipe:1'], { maxBuffer: 1e8 }).stdout
    const ogg = await aNotaDeVoz(fuente)
    const [cabeza, etiqueta, audio] = paginas(ogg)
    expect(cabeza.datos.toString('latin1', 0, 8)).toBe('OpusHead')
    expect(cabeza.datos[9]).toBe(1) // mono
    expect(etiqueta.datos.toString('latin1', 0, 8)).toBe('OpusTags')
    expect(etiqueta.datos.subarray(12, 20).toString()).toBe('WhatsApp')
    expect(etiqueta.datos).toHaveLength(24)
    expect(audio.datos[0] >> 3).toBeLessThan(12) // modo voz (SILK), como el del celular, no música (CELT)
    expect((audio.datos[0] >> 3) & 3).toBe(1) // tramos de 20 ms, como el celular
    expect(audio.datos[0] & 3).toBe(3) // varios tramos por paquete...
    expect(audio.datos[1] & 0x3f).toBe(6) // ...6, de 20 ms: 120 ms por paquete
    // Como el celular: la última página no lleva la marca de fin (EOS).
    expect(ogg[ogg.lastIndexOf('OggS') + 5]).toBe(0)
    // ffmpeg verifica el CRC de cada página: si la etiqueta quedó mal armada, falla.
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-i', 'pipe:0', '-f', 'null', '-'], { input: ogg })
    expect(r.status).toBe(0)
    expect(String(r.stderr).trim()).toBe('')
    // La duración real, para declararla redondeada para abajo como el celular (2 s de audio).
    expect(duracionOgg(ogg)).toBeGreaterThan(1.9)
    expect(duracionOgg(ogg)).toBeLessThan(2.1)
  })
})

describe('audio en MP3 para el iPhone que no reproduce ogg', () => {
  it('convierte una nota de voz (ogg/opus) a MP3', async () => {
    const fuente = spawnSync(ffmpegPath, ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=1', '-c:a', 'libopus', '-f', 'ogg', 'pipe:1'], { maxBuffer: 1e8 }).stdout
    const mp3 = await aMp3(fuente)
    // Encabezado ID3 o marco MP3 (0xFFE…).
    expect(mp3.toString('latin1', 0, 3) === 'ID3' || (mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0)).toBe(true)
  })

  it('respeta los pedidos por partes (Range) que hace Safari', () => {
    const datos = Buffer.from('0123456789')
    const pedir = (range) => {
      const r = { status: 200, headers: {}, cuerpo: null }
      const res = {
        set(k, v) { typeof k === 'object' ? Object.assign(r.headers, k) : (r.headers[k] = v); return res },
        status(c) { r.status = c; return res },
        send(b) { r.cuerpo = b.toString(); return res },
        end() { return res },
      }
      enviarConRango({ get: () => range }, res, datos, 'audio/mpeg')
      return r
    }
    expect(pedir(undefined)).toMatchObject({ status: 200, cuerpo: '0123456789' })
    expect(pedir('bytes=0-1')).toMatchObject({ status: 206, cuerpo: '01', headers: { 'Content-Range': 'bytes 0-1/10' } })
    expect(pedir('bytes=7-')).toMatchObject({ status: 206, cuerpo: '789' })
    expect(pedir('bytes=-3')).toMatchObject({ status: 206, cuerpo: '789' })
    expect(pedir('bytes=5-99')).toMatchObject({ status: 206, cuerpo: '56789' })
    expect(pedir('bytes=20-')).toMatchObject({ status: 416 })
  })
})
