import { timingSafeEqual } from 'node:crypto'
import { enviarPush as enviarPushReal } from './webPush.js'

/**
 * Notificaciones del WhatsApp en el celular (van en /api/crm/usuarios por el tope de 12
 * funciones del plan Hobby).
 *
 * - `push_whatsapp` (usuario logueado): este dispositivo quiere (o ya no) los avisos de
 *   mensajes nuevos del WhatsApp. Marca su suscripción push (crm.push_subscriptions.whatsapp).
 * - `wa_notificar` (servidor de WhatsApp de la PC): llegó un mensaje; se manda a todas las
 *   suscripciones marcadas, menos a quien ya tiene ese chat abierto. Se autentica con la
 *   clave de servicio de Supabase, que el servidor de WhatsApp ya tiene para hablar con el CRM.
 */

const mismoSecreto = (a, b) => {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}

const corto = (texto, max) => {
  const t = String(texto ?? '').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** El servidor de WhatsApp avisa un mensaje nuevo. Devuelve la respuesta HTTP o null si no es esta acción. */
export async function avisoDelServidor({ body, token, serviceKey, admin, deps = {} }) {
  if (body.accion !== 'wa_notificar') return null
  if (!mismoSecreto(token, serviceKey)) return { status: 401, json: { ok: false, error: 'No autorizado' } }
  const chatId = String(body.chatId || '')
  if (!chatId) return { status: 400, json: { ok: false, error: 'Falta el chat.' } }

  let consulta = admin.schema('crm').from('push_subscriptions').select('*').eq('whatsapp', true)
  if (body.excluirUsuario) consulta = consulta.neq('usuario_id', String(body.excluirUsuario))
  const { data: subs, error } = await consulta
  if (error) return { status: 500, json: { ok: false, error: error.message } }
  if (!subs?.length) return { status: 200, json: { ok: true, enviadas: 0 } }

  const payload = {
    title: corto(body.titulo, 80) || 'WhatsApp',
    body: corto(body.texto, 180) || 'Mensaje nuevo',
    // Un aviso por chat: el nuevo reemplaza al anterior del mismo chat, como en WhatsApp.
    tag: `wa:${chatId}`,
    url: `/crm/whatsapp?chat=${encodeURIComponent(chatId)}`,
    icon: '/wa-icono-192.png',
    fija: false,
  }
  const { vencidas } = await (deps.enviarPush || enviarPushReal)({ subscriptions: subs, payload })
  if (vencidas.length) await admin.schema('crm').from('push_subscriptions').delete().in('endpoint', vencidas)
  return { status: 200, json: { ok: true, enviadas: subs.length - vencidas.length } }
}

/** El usuario prende o apaga los avisos del WhatsApp en este dispositivo. */
export async function marcarDispositivo({ body, uid, admin }) {
  if (body.accion !== 'push_whatsapp') return null
  const endpoint = String(body.endpoint || '')
  if (!endpoint) return { status: 400, json: { ok: false, error: 'Falta el endpoint.' } }
  const { data, error } = await admin
    .schema('crm')
    .from('push_subscriptions')
    .update({ whatsapp: !!body.activo })
    .eq('usuario_id', uid)
    .eq('endpoint', endpoint)
    .select('id')
  if (error) return { status: 500, json: { ok: false, error: error.message } }
  if (!data?.length) return { status: 404, json: { ok: false, error: 'Este dispositivo no tiene las notificaciones activadas.' } }
  return { status: 200, json: { ok: true } }
}
