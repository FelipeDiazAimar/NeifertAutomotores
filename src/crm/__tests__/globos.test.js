// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

beforeAll(() => import('../../../Whatsapp/web/globos.js'))
beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
afterEach(() => vi.useRealTimers())

const entrar = (el) => el.dispatchEvent(new Event('pointerover', { bubbles: true }))
const visible = () => document.querySelector('.nf-globo[data-visible]')

it('muestra el title con el estilo propio, sigue sus cambios y lo devuelve al salir', async () => {
  document.body.innerHTML = '<button title="Descargar"><i>x</i></button><p>otra cosa</p>'
  const boton = document.querySelector('button')
  entrar(boton.firstChild)
  expect(boton).not.toHaveAttribute('title') // si no, el navegador muestra también el suyo
  expect(visible()).toBeNull()
  vi.advanceTimersByTime(300)
  expect(visible()).toHaveTextContent('Descargar')

  boton.title = '40%'
  await Promise.resolve()
  expect(visible()).toHaveTextContent('40%')
  expect(boton).not.toHaveAttribute('title')

  entrar(document.querySelector('p'))
  expect(visible()).toBeNull()
  expect(boton).toHaveAttribute('title', '40%')
})

it('un botón de solo ícono no se queda sin nombre, y el title de un iframe no se toca', () => {
  document.body.innerHTML = '<button title="Quitar"></button><iframe title="Mapa"></iframe>'
  const [boton, iframe] = document.body.children
  entrar(boton)
  expect(boton).toHaveAttribute('aria-label', 'Quitar')
  entrar(iframe)
  expect(boton).not.toHaveAttribute('aria-label')
  expect(iframe).toHaveAttribute('title', 'Mapa')
})
