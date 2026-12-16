import { describe, expect, it, vi } from 'vitest'
import { avisoDelServidor, marcarDispositivo } from '../avisosWhatsapp.js'

/** Imita el cliente de Supabase: anota los filtros y devuelve `resultado` al final de la cadena. */
function adminFalso(resultado) {
  const llamadas = []
  const cadena = {
    then: (ok, mal) => Promise.resolve(resultado).then(ok, mal),
  }
  for (const m of ['schema', 'from', 'select', 'eq', 'neq', 'update', 'delete', 'in']) {
    cadena[m] = (...args) => {
      llamadas.push([m, ...args])
      return cadena
    }
  }
  return { admin: cadena, llamadas }
}

const SUBS = [
  { endpoint: 'https://push/a', p256dh: 'k', auth: 'a', usuario_id: 'u1' },
  { endpoint: 'https://push/b', p256dh: 'k', auth: 'a', usuario_id: 'u2' },
]

describe('wa_notificar (lo llama el servidor de WhatsApp)', () => {
  it('sin la clave de servicio no manda nada', async () => {
    const { admin } = adminFalso({ data: SUBS })
    const enviarPush = vi.fn()
    const r = await avisoDelServidor({ body: { accion: 'wa_notificar', chatId: 'x' }, token: 'token-de-usuario', serviceKey: 'secreta', admin, deps: { enviarPush } })
    expect(r.status).toBe(401)
    expect(enviarPush).not.toHaveBeenCalled()
  })

  it('manda a los dispositivos con el WhatsApp activado, menos a quien tiene el chat abierto', async () => {
    const { admin, llamadas } = adminFalso({ data: SUBS, error: null })
    const enviarPush = vi.fn().mockResolvedValue({ vencidas: ['https://push/b'] })
    const r = await avisoDelServidor({
      body: { accion: 'wa_notificar', chatId: '549111@s.whatsapp.net', titulo: 'Juan', texto: 'Hola', excluirUsuario: 'u3' },
      token: 'secreta',
      serviceKey: 'secreta',
      admin,
      deps: { enviarPush },
    })
    expect(r).toEqual({ status: 200, json: { ok: true, enviadas: 1 } })
    expect(llamadas).toContainEqual(['eq', 'whatsapp', true])
    expect(llamadas).toContainEqual(['neq', 'usuario_id', 'u3'])
    const { payload } = enviarPush.mock.calls[0][0]
    expect(payload).toMatchObject({ title: 'Juan', body: 'Hola', tag: 'wa:549111@s.whatsapp.net', url: '/crm/whatsapp?chat=549111%40s.whatsapp.net' })
    // La suscripción vencida se borra.
    expect(llamadas).toContainEqual(['in', 'endpoint', ['https://push/b']])
  })

  it('otras acciones siguen de largo', async () => {
    const { admin } = adminFalso({})
    expect(await avisoDelServidor({ body: { accion: 'push_subscribe' }, token: 't', serviceKey: 's', admin })).toBeNull()
  })
})

describe('push_whatsapp (el usuario prende o apaga este dispositivo)', () => {
  it('solo cambia la suscripción propia', async () => {
    const { admin, llamadas } = adminFalso({ data: [{ id: 1 }], error: null })
    const r = await marcarDispositivo({ body: { accion: 'push_whatsapp', endpoint: 'https://push/a', activo: true }, uid: 'u1', admin })
    expect(r.status).toBe(200)
    expect(llamadas).toContainEqual(['update', { whatsapp: true }])
    expect(llamadas).toContainEqual(['eq', 'usuario_id', 'u1'])
  })

  it('si el dispositivo no estaba suscripto, avisa', async () => {
    const { admin } = adminFalso({ data: [], error: null })
    const r = await marcarDispositivo({ body: { accion: 'push_whatsapp', endpoint: 'https://push/z', activo: true }, uid: 'u1', admin })
    expect(r.status).toBe(404)
  })
})
