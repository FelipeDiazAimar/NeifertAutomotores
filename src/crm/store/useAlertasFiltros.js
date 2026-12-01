import { create } from 'zustand'

// Por defecto cada uno ve las suyas; "Todos" queda en el filtro.
export const FILTROS_VACIOS = { asignadoA: 'mias' }

// Las leídas no son un filtro: siempre se traen y viven en la sección
// Historial al pie de la página.
export const useAlertasFiltros = create((set) => ({
  filtros: { ...FILTROS_VACIOS },
  setFiltro: (clave, valor) => set((s) => ({ filtros: { ...s.filtros, [clave]: valor } })),
  resetFiltros: () => set({ filtros: { ...FILTROS_VACIOS } }),
  contarFiltrosActivos: () => {
    const { filtros } = useAlertasFiltros.getState()
    let n = 0
    if (filtros.asignadoA !== FILTROS_VACIOS.asignadoA) n++
    return n
  },
}))
