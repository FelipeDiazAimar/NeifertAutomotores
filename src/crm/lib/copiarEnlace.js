import { toast } from 'sonner'

/** Copia al portapapeles el enlace público del vehículo. */
export async function copiarEnlace(v) {
  const url = `${window.location.origin}/catalogo/${v.id}`
  try {
    await navigator.clipboard.writeText(url)
    toast.success('Link copiado al portapapeles')
  } catch {
    toast.error('No se pudo copiar el link')
  }
}
