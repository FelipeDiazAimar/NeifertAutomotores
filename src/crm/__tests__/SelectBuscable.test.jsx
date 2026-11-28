// @vitest-environment jsdom
import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import SelectBuscable from '../components/SelectBuscable.jsx'

const CLIENTES = [
  { id: 'c1', label: 'María Gómez', sub: '3564111111' },
  { id: 'c2', label: 'José Álvarez', sub: '3564222222' },
  { id: 'c3', label: 'Ana Pérez', sub: '3564333333' },
]

function Wrapper({ options = CLIENTES, onBuscar, inicial = '', etiquetaInicial }) {
  const [v, setV] = useState(inicial)
  return (
    <>
      <SelectBuscable label="Cliente" vacio="— Sin cliente —" options={options} value={v} onChange={setV} onBuscar={onBuscar} etiquetaInicial={etiquetaInicial} />
      <output data-testid="valor">{v}</output>
    </>
  )
}
const abrir = () => userEvent.click(screen.getByRole('button', { name: 'Cliente' }))
const caja = () => screen.getByRole('textbox', { name: /Buscar Cliente/ })

describe('SelectBuscable', () => {
  it('abierto lista todo; elegir setea el valor y muestra el nombre', async () => {
    render(<Wrapper />)
    await abrir()
    expect(screen.getAllByRole('option')).toHaveLength(4) // "sin cliente" + 3
    await userEvent.click(screen.getByRole('option', { name: /Ana Pérez/ }))
    expect(screen.getByTestId('valor')).toHaveTextContent('c3')
    expect(screen.getByRole('button', { name: 'Cliente' })).toHaveTextContent('Ana Pérez')
  })

  it('busca por nombre sin importar tildes ni mayúsculas, y por teléfono', async () => {
    render(<Wrapper />)
    await abrir()
    await userEvent.type(caja(), 'jose alvarez')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option', { name: /José Álvarez/ })).toBeInTheDocument()
    await userEvent.clear(caja())
    await userEvent.type(caja(), '333')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option', { name: /Ana Pérez/ })).toBeInTheDocument()
  })

  it('sin coincidencias lo dice; Enter elige la primera; Escape cierra', async () => {
    render(<Wrapper />)
    await abrir()
    await userEvent.type(caja(), 'zzz')
    expect(screen.getByText('Sin coincidencias.')).toBeInTheDocument()
    await userEvent.clear(caja())
    await userEvent.type(caja(), 'maria{Enter}')
    expect(screen.getByTestId('valor')).toHaveTextContent('c1')
    await abrir()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
  })

  it('"— Sin cliente —" deja el campo vacío', async () => {
    render(<Wrapper inicial="c2" />)
    expect(screen.getByRole('button', { name: 'Cliente' })).toHaveTextContent('José Álvarez')
    await abrir()
    await userEvent.click(screen.getByRole('option', { name: '— Sin cliente —' }))
    expect(screen.getByTestId('valor')).toBeEmptyDOMElement()
    expect(screen.getByRole('button', { name: 'Cliente' })).toHaveTextContent('— Sin cliente —')
  })

  it('muestra el nombre de un valor que no está en la lista y recuerda lo elegido aunque la búsqueda cambie', async () => {
    const { rerender } = render(<Wrapper options={[]} inicial="c9" etiquetaInicial="Cliente viejo" />)
    expect(screen.getByRole('button', { name: 'Cliente' })).toHaveTextContent('Cliente viejo')
    rerender(<Wrapper options={CLIENTES} inicial="c9" etiquetaInicial="Cliente viejo" />)
    await abrir()
    await userEvent.click(screen.getByRole('option', { name: /María/ }))
    rerender(<Wrapper options={[{ id: 'c4', label: 'Otro' }]} inicial="c9" etiquetaInicial="Cliente viejo" />)
    expect(screen.getByRole('button', { name: 'Cliente' })).toHaveTextContent('María Gómez')
  })

  it('onBuscar se llama al dejar de escribir con el texto buscado', async () => {
    const onBuscar = vi.fn()
    render(<Wrapper onBuscar={onBuscar} />)
    await abrir()
    await userEvent.type(caja(), 'ana')
    await waitFor(() => expect(onBuscar).toHaveBeenLastCalledWith('ana'), { timeout: 1500 })
  })

  it('lo elegido se puede quitar con la X', async () => {
    render(<Wrapper inicial="c2" />)
    expect(screen.getByRole('button', { name: 'Quitar Cliente' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Cliente' }))
    expect(screen.getByTestId('valor')).toBeEmptyDOMElement()
    expect(screen.getByRole('button', { name: 'Cliente' })).toHaveTextContent('— Sin cliente —')
    expect(screen.queryByRole('button', { name: 'Quitar Cliente' })).not.toBeInTheDocument()
  })

  it('volver a tocar la opción ya elegida la deselecciona', async () => {
    render(<Wrapper inicial="c3" />)
    await abrir()
    await userEvent.click(screen.getByRole('option', { name: /Ana Pérez/ }))
    expect(screen.getByTestId('valor')).toBeEmptyDOMElement()
  })

  it('sin opción "vacío" no hay X ni se deselecciona (campo obligatorio)', async () => {
    render(<SelectBuscable label="Cliente" options={CLIENTES} value="c1" onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Quitar Cliente' })).not.toBeInTheDocument()
  })
})
