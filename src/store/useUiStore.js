import { create } from 'zustand'

const STORAGE_KEY = 'nf-theme'

function getInitialTheme() {
  if (typeof window === 'undefined') return 'light'
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(theme) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

// Sin una elección guardada (botón de tema) se sigue al dispositivo, también cuando cambia solo
// (modo oscuro automático de noche en el celular). El WhatsApp lo recibe del CRM (nf-wa:tema).
if (typeof window !== 'undefined') {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', (e) => {
    if (localStorage.getItem(STORAGE_KEY)) return
    const theme = e.matches ? 'dark' : 'light'
    applyTheme(theme)
    useUiStore.setState({ theme })
  })
}

export const useUiStore = create((set, get) => ({
  theme: getInitialTheme(),
  mobileNavOpen: false,
  aiSearchOpen: false,
  // El WhatsApp se monta la primera vez que se entra y queda vivo (oculto) al navegar a otra
  // pantalla: así no se recarga y los chats y mensajes siguen llegando en tiempo real.
  whatsappMontado: false,
  montarWhatsapp: () => set({ whatsappMontado: true }),
  // "Modo teléfono": en el celular, WhatsApp solo y a pantalla completa (sin el menú del CRM).
  // Arranca prendido; se guarda si la persona lo apaga.
  modoTelefono: typeof window === 'undefined' || localStorage.getItem('nf-wa-modo-tel') !== 'off',
  setModoTelefono: (activo) => {
    localStorage.setItem('nf-wa-modo-tel', activo ? 'on' : 'off')
    set({ modoTelefono: activo })
  },

  setTheme: (theme) => {
    localStorage.setItem(STORAGE_KEY, theme)
    applyTheme(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark'
    get().setTheme(next)
  },

  setMobileNav: (open) => set({ mobileNavOpen: open }),
  setAiSearch: (open) => set({ aiSearchOpen: open }),
  toggleAiSearch: () => set((s) => ({ aiSearchOpen: !s.aiSearchOpen })),
}))
