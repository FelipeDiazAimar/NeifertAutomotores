import { z } from 'zod'

const textoOpc = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().optional())

export const alertaSchema = z.object({
  titulo: z.string().trim().min(1, 'El título es obligatorio'),
  descripcion: textoOpc,
  fecha: z.string().min(1, 'La fecha es obligatoria'),
  hora: z.string().min(1, 'La hora es obligatoria'),
  asignado_a: textoOpc,
  // Al crear: a quién (una o más personas, o todos). Se genera una alerta por destinatario.
  asignados: z.array(z.string()).optional(),
  cliente_id: textoOpc,
  vehiculo_id: textoOpc,
}).superRefine((v, ctx) => {
  if (!v.asignado_a && !(v.asignados?.length > 0)) ctx.addIssue({ code: 'custom', path: ['asignados'], message: 'Elegí a quién se le asigna' })
})
