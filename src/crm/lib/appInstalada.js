import { useLocation } from 'react-router-dom'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useUiStore } from '@/store/useUiStore'

/** true si el CRM se abrió como app instalada (PWA de WhatsApp en el celular), no en el navegador. */
export const APP_INSTALADA =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)

/** ¿Se muestra solo el WhatsApp, a pantalla completa? App instalada, o celular con el modo teléfono. */
export function useSoloWhatsapp() {
  const { pathname } = useLocation()
  const esCelular = useMediaQuery('(max-width: 767px)')
  const modoTelefono = useUiStore((s) => s.modoTelefono)
  return pathname === '/crm/whatsapp' && (APP_INSTALADA || (esCelular && modoTelefono))
}
