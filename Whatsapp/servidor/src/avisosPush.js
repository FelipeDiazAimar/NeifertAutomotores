/**
 * Notificaciones en el celular de los empleados cuando escribe un cliente. El push lo manda
 * el CRM (Vercel, /api/crm/usuarios con accion wa_notificar), que tiene las claves y las
 * suscripciones: cada empleado elige en el WhatsApp del celular si las quiere.
 *
 * Se avisa todo lo que entra a esta línea (también el mensaje con que Sofía deriva un
 * cliente), salvo chats silenciados y lo viejo que llega al reconectar. Lo que Sofía
 * contesta en su propia línea no pasa por acá, así que no avisa.
 */
import { CRM_URL, SUPABASE_SERVICE_ROLE_KEY } from './config.js'

const ARCHIVO = {
  imagen: '📷 Foto', video: '🎥 Video', gif: 'GIF', nota_voz: '🎤 Nota de voz', audio: '🎵 Audio',
  documento: '📄 Documento', sticker: 'Sticker', ubicacion: '📍 Ubicación', contacto: '👤 Contacto',
  producto: '🛍️ Producto', una_vez: '📷 Para ver una vez',
}
// Lo que llega con más atraso (la PC estuvo apagada o sin conexión) ya se ve al abrir el WhatsApp.
const ATRASO_MAX_SEG = 10 * 60

/** Título y texto del aviso, o null si no corresponde avisar. */
export function armarAviso({ mensaje, nombreChat, grupo, silenciado, ahoraSeg = Math.floor(Date.now() / 1000) }) {
  if (!mensaje || mensaje.deMi || silenciado) return null
  if (ahoraSeg - (mensaje.ts || 0) > ATRASO_MAX_SEG) return null
  const archivo = ARCHIVO[mensaje.tipo]
  const texto = String(mensaje.texto || '').trim()
  let cuerpo = archivo && texto ? `${archivo}: ${texto}` : archivo || texto || 'Mensaje nuevo'
  if (grupo) cuerpo = `${mensaje.autorNombre || 'Alguien'}: ${cuerpo}`
  return { titulo: nombreChat || 'WhatsApp', texto: cuerpo }
}

/** Le pide al CRM que mande el push. No frena nada: si falla, queda en el registro. */
export async function avisarMensajeNuevo({ chatId, aviso, excluirUsuario, log }) {
  if (!aviso || !CRM_URL || !SUPABASE_SERVICE_ROLE_KEY) return
  try {
    // CRM_URL puede traer una ruta (…/crm/whatsapp): la API está en la raíz del dominio.
    const res = await fetch(`${new URL(CRM_URL).origin}/api/crm/usuarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
      body: JSON.stringify({ accion: 'wa_notificar', chatId, ...aviso, ...(excluirUsuario ? { excluirUsuario } : {}) }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) log?.('aviso', 'No se pudo mandar la notificación al celular', `HTTP ${res.status}`)
  } catch (err) {
    log?.('aviso', 'No se pudo mandar la notificación al celular', err.message)
  }
}
