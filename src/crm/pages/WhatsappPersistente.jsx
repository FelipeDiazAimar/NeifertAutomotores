import { lazy, Suspense, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useUiStore } from '@/store/useUiStore'
import Spinner from '@/components/common/Spinner'

const WhatsappPage = lazy(() => import('@/crm/pages/WhatsappPage'))

/** WhatsApp siempre montado desde la primera visita (oculto fuera de /crm/whatsapp). Así el
 *  panel no se recarga al volver y sigue recibiendo chats y mensajes en tiempo real. */
export default function WhatsappPersistente() {
  const montado = useUiStore((s) => s.whatsappMontado)
  const { pathname } = useLocation()
  const enWhatsapp = pathname === '/crm/whatsapp'

  // Solo esta pantalla se puede instalar como app (PWA): el manifest se agrega al entrar y se
  // saca al salir, así el sitio público y el resto del CRM no ofrecen "Instalar".
  useEffect(() => {
    if (!enWhatsapp) return
    const etiquetas = [
      ['link', { rel: 'manifest', href: '/whatsapp.webmanifest' }],
      ['link', { rel: 'apple-touch-icon', href: '/wa-icono-192.png' }],
      ['meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }],
      ['meta', { name: 'mobile-web-app-capable', content: 'yes' }],
      ['meta', { name: 'apple-mobile-web-app-title', content: 'WA Neifert' }],
      ['meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' }],
    ].map(([tag, attrs]) => document.head.appendChild(Object.assign(document.createElement(tag), attrs)))
    return () => etiquetas.forEach((el) => el.remove())
  }, [enWhatsapp])

  if (!montado) return null
  return (
    <div hidden={!enWhatsapp}>
      <Suspense
        fallback={
          <div className="grid min-h-[50vh] place-items-center">
            <Spinner size={28} />
          </div>
        }
      >
        <WhatsappPage />
      </Suspense>
    </div>
  )
}
