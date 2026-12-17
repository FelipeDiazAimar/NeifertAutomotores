import { Link, Navigate, useLocation } from 'react-router-dom'
import { Menu } from 'lucide-react'
import AppSidebar from './AppSidebar'
import AppMobileSidebar from './AppMobileSidebar'
import AnimatedOutlet from './AnimatedOutlet'
import DictadoPorVoz from './DictadoPorVoz'
import WhatsappPersistente from '@/crm/pages/WhatsappPersistente'
import Logo from '@/components/common/Logo'
import { useUiStore } from '@/store/useUiStore'
import { useAvisoTareasHoy } from '@/crm/hooks/useAvisoTareasHoy'
import { APP_INSTALADA, useSoloWhatsapp } from '@/crm/lib/appInstalada'
import { cn } from '@/lib/cn'
import '@/crm/styles/tokens.css'

export default function AppLayout() {
  const setMobileNav = useUiStore((s) => s.setMobileNav)
  useAvisoTareasHoy()
  // WhatsApp solo (app instalada o modo teléfono): pantalla completa, sin menú ni encabezado del CRM.
  const soloWhatsapp = useSoloWhatsapp()
  const { pathname } = useLocation()

  // La app instalada es solo el WhatsApp: el CRM se usa desde el navegador. Si un "atrás" o un
  // enlace la lleva a otra pantalla del CRM, vuelve al WhatsApp.
  if (APP_INSTALADA && pathname !== '/crm/whatsapp') return <Navigate to="/crm/whatsapp" replace />

  return (
    <div className="crm-root mx-auto flex min-h-screen max-w-[1800px] gap-1 overflow-x-clip">
      {!soloWhatsapp && <AppSidebar />}
      <div className="min-w-0 flex-1">
        <header className={cn('sticky top-0 z-30 px-4 pt-3 md:hidden', soloWhatsapp && 'hidden')}>
          <div className="glass-nav flex h-14 items-center justify-between rounded-2xl px-4 shadow-glass">
            <Link to="/" aria-label="Inicio">
              <Logo />
            </Link>
            <button
              onClick={() => setMobileNav(true)}
              aria-label="Abrir menú"
              className="grid h-10 w-10 place-items-center rounded-full text-ink transition-colors hover:text-neifert"
            >
              <Menu size={22} />
            </button>
          </div>
        </header>
        <main className={soloWhatsapp ? '' : 'px-4 pb-8 pt-4 md:px-6 md:pb-8 md:pt-6'}>
          <AnimatedOutlet />
          <WhatsappPersistente />
        </main>
      </div>
      <AppMobileSidebar />
      <DictadoPorVoz />
    </div>
  )
}
