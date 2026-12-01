// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const crear = vi.fn().mockResolvedValue({ id: 1 })
const actualizar = vi.fn().mockResolvedValue({ id: 1 })
vi.mock('@/crm/services/alertas.service', () => ({
  crear: (...a) => crear(...a),
  actualizar: (...a) => actualizar(...a),
  listar: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/crm/hooks/useCrmUsuarios', () => ({
  useCrmUsuarios: () => ({
    data: [
      { id: 'u1', nombre: 'Bruno' },
      { id: 'u2', nombre: 'Otro' },
    ],
  }),
}))
vi.mock('@/crm/hooks/useCrmPerfil', () => ({ useCrmPerfil: () => ({ id: 'u1' }) }))
vi.mock('@/crm/hooks/useClientes', () => ({
  useClientes: () => ({ data: { filas: [{ id: 'c1', nombre: 'Juan Pérez', telefono: '3564000000' }] } }),
}))
vi.mock('@/crm/hooks/useVehiculos', () => ({
  useVehiculos: () => ({ data: { filas: [{ id: 'v1', marca: 'Fiat', modelo: 'Cronos' }] } }),
}))
const activarMock = vi.fn()
vi.mock('@/crm/hooks/usePushNotifications', () => ({
  usePushNotifications: () => ({
    activar: activarMock,
    activando: false,
    soportado: true,
  }),
}))
const obtenerMiPerfilMock = vi.fn()
vi.mock('@/crm/services/crmUsuarios.service', () => ({
  obtenerMiPerfil: (...args) => obtenerMiPerfilMock(...args),
}))
const guardarMiEmailMock = vi.fn()
vi.mock('@/crm/services/usuarios.service', () => ({
  guardarMiEmail: (...args) => guardarMiEmailMock(...args),
}))

import AlertaFormModal from '../components/AlertaFormModal'

function renderModal(props = {}) {
  const qc = new QueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <AlertaFormModal open onClose={vi.fn()} alerta={null} {...props} />
    </QueryClientProvider>
  )
}

/** Elige 'HH:mm' en el TimePicker: abre el selector y toca la hora y el minuto. */
async function elegirHora(boton, valor) {
  const [h, m] = valor.split(':')
  await userEvent.click(boton)
  const col = (n) => document.querySelector(`[data-col="${n}"]`)
  await userEvent.click(within(col('Hora')).getByText(h))
  await userEvent.click(within(col('Min')).getByText(m))
}

describe('AlertaFormModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    obtenerMiPerfilMock.mockResolvedValue({ id: 'u1', email: 'bruno@neifert.com' })
    guardarMiEmailMock.mockResolvedValue({ ok: true })
  })

  it('carga una alerta nueva con título/fecha/hora/asignado', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'ITV Cronos')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0]).toMatchObject({
      titulo: 'ITV Cronos',
      asignados: ['u1'],
      hora: '09:00',
    })
  })

  it('reprogramar la hora reactiva el aviso (resetea los flags)', async () => {
    renderModal({
      alerta: {
        id: 7,
        titulo: 'ITV',
        descripcion: '',
        fecha: '2026-10-01',
        hora: '10:00',
        asignado_a: 'u1',
        notificado_push: true,
        notificado_email: true,
        notificado_whatsapp: true,
      },
    })
    await elegirHora(screen.getByLabelText('Hora'), '11:00')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(actualizar).toHaveBeenCalled())
    expect(actualizar.mock.calls[0][0]).toBe(7)
    expect(actualizar.mock.calls[0][1]).toMatchObject({
      notificado_push: false,
      notificado_email: false,
      notificado_whatsapp: false,
    })
  })

  it('guardar sin cambiar hora/fecha/destinatario no toca los flags', async () => {
    renderModal({
      alerta: {
        id: 7,
        titulo: 'ITV',
        descripcion: '',
        fecha: '2026-10-01',
        hora: '10:00',
        asignado_a: 'u1',
        notificado_push: true,
        notificado_email: true,
        notificado_whatsapp: true,
      },
    })
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(actualizar).toHaveBeenCalled())
    expect(actualizar.mock.calls[0][1]).not.toHaveProperty('notificado_push')
    expect(actualizar.mock.calls[0][1]).not.toHaveProperty('notificado_email')
    expect(actualizar.mock.calls[0][1]).not.toHaveProperty('notificado_whatsapp')
  })

  it('al crear una alerta para mí, pide el permiso de notificaciones', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'ITV Cronos')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    await waitFor(() => expect(activarMock).toHaveBeenCalled())
  })

  it('si la alerta es para otro, no pide el permiso', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'ITV Cronos')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bruno' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Otro' }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0]).toMatchObject({ asignados: ['u2'] })
    expect(activarMock).not.toHaveBeenCalled()
    expect(obtenerMiPerfilMock).not.toHaveBeenCalled()
  })

  it('"Todos" asigna a todos los usuarios', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'Reunión')
    await userEvent.click(screen.getByRole('checkbox', { name: /Todos/ }))
    expect(screen.getByRole('checkbox', { name: 'Otro' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0].asignados.sort()).toEqual(['u1', 'u2'])
    // Yo estoy entre los destinatarios: se pide el permiso de avisos.
    await waitFor(() => expect(activarMock).toHaveBeenCalled())
  })

  it('puedo elegir varias personas; dejar a nadie bloquea el guardado', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'Reunión')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bruno' }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(await screen.findByText('Elegí a quién se le asigna')).toBeInTheDocument()
    expect(crear).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Otro' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bruno' }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0].asignados.sort()).toEqual(['u1', 'u2'])
  })

  it('cliente y vehículo son selects con buscador', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'Seguimiento')
    await userEvent.click(screen.getByRole('button', { name: 'Cliente' }))
    await userEvent.type(screen.getByRole('textbox', { name: /Buscar Cliente/ }), '3564000')
    await userEvent.click(screen.getByRole('option', { name: /Juan Pérez/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Vehículo' }))
    await userEvent.type(screen.getByRole('textbox', { name: /Buscar Vehículo/ }), 'cron')
    await userEvent.click(screen.getByRole('option', { name: /Fiat Cronos/ }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(crear.mock.calls[0][0]).toMatchObject({ cliente_id: 'c1', vehiculo_id: 'v1' })
  })

  it('si no tengo email, lo pide antes de activar', async () => {
    obtenerMiPerfilMock.mockResolvedValue({ id: 'u1', email: null })
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'ITV Cronos')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(await screen.findByText('Tu email para las alertas')).toBeInTheDocument()
    expect(activarMock).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Email'), 'bruno@neifert.com')
    await userEvent.click(screen.getByRole('button', { name: /guardar y activar/i }))
    await waitFor(() =>
      expect(guardarMiEmailMock).toHaveBeenCalledWith('bruno@neifert.com')
    )
    await waitFor(() => expect(activarMock).toHaveBeenCalled())
  })

  it('puedo omitir el email e igual se activa la notificación push', async () => {
    obtenerMiPerfilMock.mockResolvedValue({ id: 'u1', email: null })
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'ITV Cronos')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    expect(await screen.findByText('Tu email para las alertas')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Omitir' }))
    await waitFor(() => expect(activarMock).toHaveBeenCalled())
    expect(guardarMiEmailMock).not.toHaveBeenCalled()
  })

  it('con email ya cargado pide el permiso directo sin paso intermedio', async () => {
    renderModal()
    await userEvent.type(screen.getByLabelText('Título'), 'ITV Cronos')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    await waitFor(() => expect(crear).toHaveBeenCalled())
    await waitFor(() => expect(activarMock).toHaveBeenCalled())
    expect(screen.queryByText('Tu email para las alertas')).not.toBeInTheDocument()
  })
})
