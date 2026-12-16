import { tokenActual } from '@/crm/services/usuarios.service'

/**
 * Notificaciones del WhatsApp en este dispositivo (el interruptor del menú "•••" del
 * WhatsApp en el celular). Usa la misma suscripción push que las alertas del CRM y la
 * marca para que también reciba los mensajes nuevos del WhatsApp.
 */
const CLAVE = 'nf-wa-avisos'
const SOPORTADO = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const ES_IOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)

export const avisosActivos = () => SOPORTADO && Notification.permission === 'granted' && localStorage.getItem(CLAVE) === '1'

function claveVapid(base64) {
  const relleno = '='.repeat((4 - (base64.length % 4)) % 4)
  const crudo = atob((base64 + relleno).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...crudo].map((c) => c.charCodeAt(0)))
}

async function llamar(body) {
  const res = await fetch('/api/crm/usuarios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tokenActual()}` },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) throw new Error(data.error || 'No se pudo guardar en el servidor.')
}

/** Prende o apaga los avisos. Devuelve { activo, error? }. */
export async function cambiarAvisos(activar) {
  if (!SOPORTADO) {
    return {
      activo: false,
      error: ES_IOS
        ? 'En iPhone las notificaciones andan solo con el WhatsApp en la pantalla de inicio: agregalo desde "•••" y abrilo desde ese ícono.'
        : 'Este navegador no permite notificaciones.',
    }
  }
  try {
    if (!activar) {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
      localStorage.removeItem(CLAVE)
      // La suscripción queda (puede usarla para las alertas del CRM): solo deja de recibir el WhatsApp.
      if (sub) await llamar({ accion: 'push_whatsapp', endpoint: sub.endpoint, activo: false })
      return { activo: false }
    }
    // Primero el permiso: el navegador solo lo pide si viene justo después de un toque.
    const permiso = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permiso !== 'granted') {
      return { activo: false, error: 'No están permitidas las notificaciones. Habilitalas en los ajustes del navegador para este sitio y probá de nuevo.' }
    }
    const reg = await navigator.serviceWorker.register('/sw.js')
    const sub =
      (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveVapid(import.meta.env.VITE_VAPID_PUBLIC_KEY) }))
    const { endpoint, keys } = sub.toJSON()
    await llamar({ accion: 'push_subscribe', endpoint, p256dh: keys.p256dh, auth: keys.auth })
    await llamar({ accion: 'push_whatsapp', endpoint, activo: true })
    localStorage.setItem(CLAVE, '1')
    return { activo: true }
  } catch (e) {
    return { activo: avisosActivos(), error: e.message }
  }
}
