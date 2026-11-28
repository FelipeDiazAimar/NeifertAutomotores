// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const crear = { mutate: vi.fn(), isPending: false }
const actualizar = { mutate: vi.fn(), isPending: false }
vi.mock('../hooks/useTareas.js', () => ({ useTareaMutations: () => ({ crear, actualizar }) }))
vi.mock('../hooks/useCrmUsuarios.js', () => ({ useCrmUsuarios: () => ({ data: [{ id: 'u1', nombre: 'Bruno' }, { id: 'u2', nombre: 'Ana' }, { id: 'u3', nombre: 'Baja', activo: false }, { id: 'u0', nombre: 'Admin', usuario: 'admin' }] }) }))
vi.mock('../hooks/useCrmPerfil.js', () => ({ useCrmPerfil: () => ({ id: 'u1' }) }))
vi.mock('../hooks/useClientes.js', () => ({ useClientes: () => ({ data: { filas: [{ id: 'c9', nombre: 'Juan Pérez', telefono: '3564000000' }, { id: 'c8', nombre: 'Lucía Soto' }] } }) }))
vi.mock('../hooks/useVehiculos.js', () => ({ useVehiculos: () => ({ data: { filas: [{ id: 'v1', marca: 'Toyota', modelo: 'Hilux', anio: 2019 }] } }) }))
vi.mock('lenis/react', () => ({ useLenis: () => null }))

const { default: TareaFormModal } = await import('../components/TareaFormModal.jsx')

describe('TareaFormModal', () => {
  it('título vacío → error, no guarda', async () => {
    crear.mutate.mockReset()
    render(<TareaFormModal open onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(await screen.findByText(/título es obligatorio/i)).toBeInTheDocument()
    expect(crear.mutate).not.toHaveBeenCalled()
  })

  it('con clienteFijo el submit incluye cliente_id y no muestra el select de cliente', async () => {
    crear.mutate.mockReset()
    render(<TareaFormModal open onClose={vi.fn()} clienteFijo="c9" />)
    expect(screen.queryByLabelText('Cliente')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Título'), 'Llamar')
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(crear.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: 'Llamar', cliente_id: 'c9' }),
      expect.any(Object),
    )
  })

  it('cliente y vehículo se buscan escribiendo y se guardan por id', async () => {
    crear.mutate.mockReset()
    render(<TareaFormModal open onClose={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Título'), 'Llamar')
    await userEvent.click(screen.getByRole('button', { name: 'Cliente' }))
    await userEvent.type(screen.getByRole('textbox', { name: /Buscar Cliente/ }), 'lucia')
    await userEvent.click(screen.getByRole('option', { name: /Lucía Soto/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Vehículo' }))
    await userEvent.type(screen.getByRole('textbox', { name: /Buscar Vehículo/ }), 'hilux')
    await userEvent.click(screen.getByRole('option', { name: /Toyota Hilux/ }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(crear.mutate.mock.calls[0][0]).toMatchObject({ cliente_id: 'c8', vehiculo_id: 'v1' })
  })

  it('"Todos" asigna a los usuarios activos (no a los dados de baja)', async () => {
    crear.mutate.mockReset()
    render(<TareaFormModal open onClose={vi.fn()} />)
    expect(screen.queryByRole('checkbox', { name: 'Baja' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Título'), 'Reunión')
    await userEvent.click(screen.getByRole('checkbox', { name: /Todos/ }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(crear.mutate.mock.calls[0][0].asignados.sort()).toEqual(['u1', 'u2'])
  })

  it('varias personas a mano; sin ninguna no guarda', async () => {
    crear.mutate.mockReset()
    render(<TareaFormModal open onClose={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Título'), 'Reunión')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bruno' }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(await screen.findByText('Elegí a quién se le asigna')).toBeInTheDocument()
    expect(crear.mutate).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Ana' }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(crear.mutate.mock.calls[0][0].asignados).toEqual(['u2'])
  })

  it('al editar una tarea sigue siendo de una sola persona', () => {
    render(<TareaFormModal open onClose={vi.fn()} tarea={{ id: 't1', titulo: 'X', fecha: '2026-09-01', asignado_a: 'u1' }} />)
    expect(screen.queryByRole('checkbox', { name: /Todos/ })).not.toBeInTheDocument()
    expect(screen.getByText('Asignado a')).toBeInTheDocument()
  })

  it('la cuenta "admin" del sistema no aparece entre los destinatarios ni entra en "Todos"', async () => {
    crear.mutate.mockReset()
    render(<TareaFormModal open onClose={vi.fn()} />)
    expect(screen.queryByRole('checkbox', { name: 'Admin' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Título'), 'Reunión')
    await userEvent.click(screen.getByRole('checkbox', { name: /Todos/ }))
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
    expect(crear.mutate.mock.calls[0][0].asignados).not.toContain('u0')
  })
})
