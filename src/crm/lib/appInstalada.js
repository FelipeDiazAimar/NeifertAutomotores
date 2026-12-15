import { useLocation } from 'react-router-dom'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useUiStore } from '@/store/useUiStore'

/** true si el CRM se abrió como app instalada (PWA de WhatsApp en el celular), no en el navegador. */
export const APP_INSTALADA =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)

// Android (Chrome) avisa cuando la página se puede instalar: se guarda para el botón
// "Agregar a la pantalla de inicio" del panel. En iPhone no existe: se muestran los pasos.
let pedidoInstalar = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    pedidoInstalar = e
  })
}

/** Abre la ventana del sistema para instalar. false si el navegador no lo permite (iPhone). */
export async function instalarApp() {
  if (!pedidoInstalar) return false
  const pedido = pedidoInstalar
  pedidoInstalar = null
  await pedido.prompt()
  return true
}

/** ¿Se muestra solo el WhatsApp, a pantalla completa? App instalada, o celular con el modo teléfono. */
export function useSoloWhatsapp() {
  const { pathname } = useLocation()
  const esCelular = useMediaQuery('(max-width: 767px)')
  const modoTelefono = useUiStore((s) => s.modoTelefono)
  return pathname === '/crm/whatsapp' && (APP_INSTALADA || (esCelular && modoTelefono))
}
