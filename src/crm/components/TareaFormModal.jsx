import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useLenis } from 'lenis/react'
import { X } from 'lucide-react'
import { useForm, Controller } from 'react-hook-form'
import DateField from '@/components/common/DateField'
import TimeField from '@/components/common/TimeField'
import { zodResolver } from '@hookform/resolvers/zod'
import Button from '@/components/common/Button'
import Input from '@/components/common/Input'
import Select from '@/components/common/Select'
import SelectBuscable from '@/crm/components/SelectBuscable'
import { opcionesAsignado } from '@/crm/lib/destinatarios'
import { opcionesClientes, opcionesVehiculos } from '@/crm/lib/opcionesSelect'
import { tareaSchema } from '@/crm/lib/tareaSchema'
import { useTareaMutations } from '@/crm/hooks/useTareas'
import { useCrmUsuarios } from '@/crm/hooks/useCrmUsuarios'
import { useCrmPerfil } from '@/crm/hooks/useCrmPerfil'
import { useClientes } from '@/crm/hooks/useClientes'
import { useVehiculos } from '@/crm/hooks/useVehiculos'
import DestinatariosField from '@/crm/components/DestinatariosField'

const PRIORIDADES = [
  { id: 'baja', label: 'Baja' },
  { id: 'normal', label: 'Normal' },
  { id: 'alta', label: 'Alta' },
]
const hoy = () => new Date().toISOString().slice(0, 10)

function useLockScroll(open, onClose) {
  const lenis = useLenis()
  useEffect(() => {
    if (!open) return
    lenis?.stop()
    const { documentElement: html, body } = document
    const ancho = window.innerWidth - html.clientWidth
    const previo = { h: html.style.overflow, b: body.style.overflow, p: body.style.paddingRight }
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    if (ancho > 0) body.style.paddingRight = `${ancho}px`
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => {
      lenis?.start()
      html.style.overflow = previo.h
      body.style.overflow = previo.b
      body.style.paddingRight = previo.p
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, lenis])
}

export default function TareaFormModal({ open, onClose, tarea, clienteFijo, onGuardado }) {
  useLockScroll(open, onClose)
  const { crear, actualizar } = useTareaMutations()
  // Guarda síncrona contra doble envío (isPending tarda un render en reflejarse). Se libera al abrir o ante un error.
  const enviandoRef = useRef(false)
  const { data: usuarios = [] } = useCrmUsuarios()
  const { id: miId } = useCrmPerfil()
  const [busCliente, setBusCliente] = useState('')
  const [busVeh, setBusVeh] = useState('')
  const { data: clientesData, isFetching: buscandoCli } = useClientes({ busqueda: busCliente, pageSize: 30 })
  const { data: vehData, isFetching: buscandoVeh } = useVehiculos({ busqueda: busVeh, filtros: { estado: ['disponible'] }, pageSize: 30 })

  const {
    register, handleSubmit, control, reset, setError, formState: { errors },
  } = useForm({
    resolver: zodResolver(tareaSchema),
    defaultValues: {
      titulo: '', descripcion: '', fecha: hoy(), hora: '', prioridad: 'normal',
      asignado_a: miId ?? '', asignados: miId ? [miId] : [], cliente_id: clienteFijo ?? '', vehiculo_id: '',
      ...tarea,
    },
  })

  // Reset cuando cambia la tarea o se abre para alta.
  useEffect(() => {
    if (!open) return
    enviandoRef.current = false
    reset({
      titulo: '', descripcion: '', fecha: hoy(), hora: '', prioridad: 'normal',
      asignado_a: miId ?? '', asignados: miId ? [miId] : [], cliente_id: clienteFijo ?? '', vehiculo_id: '',
      ...tarea,
    })
  }, [open, tarea, clienteFijo, miId, reset])

  // Búsqueda en el servidor: con miles de clientes no alcanza con los primeros que se cargan.
  const clienteOpts = opcionesClientes(clientesData?.filas)
  const vehOpts = opcionesVehiculos(vehData?.filas)
  const etiquetaCliente = tarea?.cliente?.nombre || ''
  const etiquetaVehiculo = tarea?.vehiculo ? `${tarea.vehiculo.marca} ${tarea.vehiculo.modelo}`.trim() : ''

  function submit(data) {
    if (enviandoRef.current) return
    const editando = !!tarea?.id
    if (!editando && !data.asignados?.length) {
      setError('asignados', { message: 'Elegí a quién se le asigna' })
      return
    }
    const limpio = {
      ...data,
      cliente_id: data.cliente_id || null,
      vehiculo_id: data.vehiculo_id || null,
      asignado_a: data.asignado_a || null,
      hora: data.hora || null,
      descripcion: data.descripcion || null,
    }
    // Al editar la tarea es de una sola persona; los destinatarios múltiples son solo para crear.
    if (editando) delete limpio.asignados
    enviandoRef.current = true
    const done = () => {
      onClose()
      onGuardado?.()
    }
    const opciones = { onSuccess: done, onError: () => { enviandoRef.current = false } }
    if (tarea?.id) actualizar.mutate({ id: tarea.id, data: limpio }, opciones)
    else crear.mutate(limpio, opciones)
  }

  const guardando = crear.isPending || actualizar.isPending

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          data-lenis-prevent
          className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="fixed inset-0 bg-black/50 backdrop-blur-md" onClick={onClose} />
          <div className="relative flex min-h-full items-start justify-center p-4 sm:p-6">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={tarea?.id ? 'Editar tarea' : 'Nueva tarea'}
              className="glass relative z-10 my-4 w-full max-w-lg rounded-[20px] p-6 shadow-glass"
              initial={{ scale: 0.96, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.97, y: 8 }}
              transition={{ type: 'spring', stiffness: 280, damping: 26 }}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-ink">
                  {tarea?.id ? 'Editar tarea' : 'Nueva tarea'}
                </h2>
                <button onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-surface hover:text-ink">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={(e) => handleSubmit(submit)(e)} className="space-y-3">
                <Input label="Título" {...register('titulo')} error={errors.titulo?.message} />
                <Input as="textarea" label="Descripción" {...register('descripcion')} />
                <div className="grid grid-cols-2 gap-3">
                  <DateField control={control} name="fecha" label="Vence" error={errors.fecha?.message} />
                  <TimeField control={control} name="hora" label="Hora" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Controller
                    control={control} name="prioridad"
                    render={({ field }) => (
                      <Select label="Prioridad" options={PRIORIDADES} value={field.value} onChange={field.onChange} />
                    )}
                  />
                  {tarea?.id && (
                    <Controller
                      control={control} name="asignado_a"
                      render={({ field }) => (
                        <Select
                          label="Asignado a"
                          options={opcionesAsignado(usuarios, tarea?.asignado_a)}
                          value={field.value ?? ''}
                          onChange={field.onChange}
                        />
                      )}
                    />
                  )}
                </div>
                {!tarea?.id && (
                  <Controller
                    control={control} name="asignados"
                    render={({ field }) => (
                      <DestinatariosField label="Para" usuarios={usuarios} value={field.value} onChange={field.onChange} error={errors.asignados?.message} />
                    )}
                  />
                )}

                {!clienteFijo && (
                  <Controller
                    control={control} name="cliente_id"
                    render={({ field }) => (
                      <SelectBuscable
                        label="Cliente"
                        vacio="— Sin cliente —"
                        placeholder="Buscar por nombre o teléfono…"
                        options={clienteOpts}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        onBuscar={setBusCliente}
                        cargando={buscandoCli}
                        etiquetaInicial={etiquetaCliente}
                      />
                    )}
                  />
                )}
                <Controller
                  control={control} name="vehiculo_id"
                  render={({ field }) => (
                    <SelectBuscable
                      label="Vehículo"
                      vacio="— Sin vehículo —"
                      placeholder="Buscar marca o modelo…"
                      options={vehOpts}
                      value={field.value ?? ''}
                      onChange={field.onChange}
                      onBuscar={setBusVeh}
                      cargando={buscandoVeh}
                      etiquetaInicial={etiquetaVehiculo}
                    />
                  )}
                />

                <div className="flex justify-end pt-1">
                  <Button type="submit" disabled={guardando}>
                    {guardando ? 'Guardando…' : 'Guardar'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
