/**
 * El respaldo del WhatsApp que se está bajando en este navegador. Si se cierra la sesión del CRM (desde
 * cualquier pantalla, con el panel abierto o no), se le avisa al servidor de WhatsApp que lo pause.
 */
const CLAVE = 'nf-wa-descarga'
const PANEL_URL = (import.meta.env.VITE_WHATSAPP_PANEL_URL || '').replace(/\/+$/, '')

export function guardarDescargaRespaldo(id) {
  try {
    localStorage.setItem(CLAVE, id)
  } catch {
    // Sin localStorage la descarga anda igual; solo no se pausa al salir.
  }
}

export function pausarDescargaRespaldo() {
  try {
    const id = localStorage.getItem(CLAVE)
    // Si ya terminó, el servidor no encuentra el id y no hace nada.
    if (PANEL_URL && id) navigator.sendBeacon(`${PANEL_URL}/api/exportar/pausar?id=${encodeURIComponent(id)}`)
  } catch {
    // Cerrar la sesión no puede fallar por esto.
  }
}
