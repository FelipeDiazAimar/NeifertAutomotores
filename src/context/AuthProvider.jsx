import { useCallback, useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '@/services/supabaseClient'
import { obtenerMiPerfil } from '@/crm/services/crmUsuarios.service'
import { AuthContext } from './authContext'
import { borrarChatsGuardados } from '@/crm/lib/whatsappLectura'
import { pausarDescargaRespaldo } from '@/crm/lib/descargaRespaldo'
import { limpiarCacheCrm } from '@/lib/queryClient'

const DEMO_KEY = 'nf-demo-session'

function readDemoSession() {
  const raw = localStorage.getItem(DEMO_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function AuthProvider({ children }) {
  // Estado inicial: en modo demo se resuelve de entrada desde localStorage,
  // así no hacemos setState sincrónico dentro del efecto.
  const demoInit = !isSupabaseConfigured ? readDemoSession() : null
  const [session, setSession] = useState(() =>
    demoInit ? { user: { email: demoInit.user } } : null
  )
  const [profile, setProfile] = useState(() =>
    demoInit ? { full_name: demoInit.nombre, role: demoInit.role } : null
  )
  const [loading, setLoading] = useState(() => isSupabaseConfigured)

  // Perfil del CRM nuevo (crm.usuarios) — gate único de todo el panel
  // (/admin/* y /crm/*), se carga para cualquier ruta protegida.
  const enRutaCrm = true
  // undefined = todavía no se cargó; null = cargado, sin fila en crm.usuarios.
  const [crmPerfil, setCrmPerfil] = useState(undefined)

  // Inicialización (solo backend real)
  useEffect(() => {
    if (!isSupabaseConfigured) return

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession)
      // Al salir no quedan en la PC los chats del WhatsApp guardados por la vista sin conexión.
      if (event === 'SIGNED_OUT') {
        pausarDescargaRespaldo() // si se estaba bajando el respaldo del WhatsApp, espera a que vuelva a entrar
        borrarChatsGuardados()
        limpiarCacheCrm() // y los datos del CRM guardados para entrar más rápido
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Carga del perfil (modo real) — tabla `perfiles` en español; se traduce al
  // shape en inglés que ya usa el resto de la app (full_name/role/avatar_url).
  useEffect(() => {
    if (!isSupabaseConfigured || !session?.user) return
    supabase
      .from('perfiles')
      .select('*')
      .eq('id', session.user.id)
      .single()
      .then(({ data }) => {
        if (!data) return
        setProfile({
          full_name: data.nombre_completo,
          role: data.rol,
          avatar_url: data.foto_url,
        })
      })
  }, [session])

  // Perfil del CRM nuevo — solo en /crm/*. Si no hay fila en crm.usuarios,
  // queda null (CrmProtectedRoute muestra "sin acceso").
  useEffect(() => {
    if (!isSupabaseConfigured || !enRutaCrm || !session?.user) return
    let vivo = true
    obtenerMiPerfil(session.user.id)
      .then((data) => {
        if (vivo) setCrmPerfil(data ?? null)
      })
      .catch(() => {
        if (vivo) setCrmPerfil(null)
      })
    return () => {
      vivo = false
    }
  }, [session, enRutaCrm])

  const signOut = useCallback(async () => {
    if (!isSupabaseConfigured) {
      localStorage.removeItem(DEMO_KEY)
      limpiarCacheCrm()
      setSession(null)
      setProfile(null)
      return
    }
    await supabase.auth.signOut({ scope: 'local' }) // solo este dispositivo: la web y la app instalada siguen cada una con su sesión
  }, [])

  const value = {
    session,
    profile,
    loading,
    crmPerfil: session?.user ? (crmPerfil ?? null) : null,
    crmPerfilCargando:
      isSupabaseConfigured && enRutaCrm && Boolean(session?.user) && crmPerfil === undefined,
    isAuthenticated: Boolean(session),
    isDemo: !isSupabaseConfigured,
    signOut,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
