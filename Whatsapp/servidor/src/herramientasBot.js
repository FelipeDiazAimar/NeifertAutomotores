/*
 * Herramientas que Neifert le declara a la IA del bot (GET /api/bot/herramientas) y que ejecuta cuando la IA las pide
 * (POST /api/bot/herramientas/:nombre). La app del bot es genérica: no sabe de autos, todo lo propio del rubro vive acá.
 * Contrato: { herramientas: [{ nombre, descripcion (400), parametros: { propiedades, requeridos } }] (hasta 8),
 * reglas: [texto (300)] (hasta 10) }. Si un resultado trae `imagenes: { rutas, leyenda }`, la app manda esas fotos por WhatsApp.
 * Las dependencias (catálogo, negocio, fotos) se pasan por parámetro: se prueba sola.
 */
import { filtrarVehiculos } from './vehiculosFiltro.js'
import { estaAbierto } from './negocioBot.js'

const error = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status })

const FILTROS = {
  q: { tipo: 'string', descripcion: 'Palabras del nombre del auto (todas tienen que estar), por ejemplo "hilux srx"' },
  marca: { tipo: 'string', descripcion: 'Marca, por ejemplo Toyota o Volkswagen' },
  modelo: { tipo: 'string', descripcion: 'Modelo, por ejemplo Corolla o Gol Trend' },
  categoria: { tipo: 'string', descripcion: 'Tipo de vehículo: pickup, SUV, sedán, coupé, sport, eléctrico, moto, etc.' },
  condicion: { tipo: 'string', descripcion: 'Usado o 0 km', opciones: ['usado', '0km'] },
  anioDesde: { tipo: 'integer', descripcion: 'Año mínimo' },
  anioHasta: { tipo: 'integer', descripcion: 'Año máximo' },
  kmMax: { tipo: 'integer', descripcion: 'Kilómetros máximos' },
  precioMax: { tipo: 'number', descripcion: 'Precio máximo. Por defecto en dólares (los autos en pesos se comparan con su equivalente); con moneda ARS, en pesos y solo los publicados en pesos' },
  moneda: { tipo: 'string', descripcion: 'Moneda del precio máximo: USD (por defecto) o ARS (pesos)', opciones: ['USD', 'ARS'] },
  combustible: { tipo: 'string', descripcion: 'Nafta, Diésel, GNC, etc.' },
  transmision: { tipo: 'string', descripcion: 'Manual o Automática' },
  disponibles: { tipo: 'boolean', descripcion: 'true para dejar afuera los reservados' },
  ordenar: { tipo: 'string', descripcion: 'Orden: precio_asc (más barato), precio_desc (más caro), anio_desc (más nuevo), anio_asc, km_asc (menos km). Compara pesos y dólares juntos', opciones: ['precio_asc', 'precio_desc', 'anio_desc', 'anio_asc', 'km_asc'] },
  limite: { tipo: 'integer', descripcion: 'Cuántos autos devolver (1 a 25, por defecto 10)' },
}

export const HERRAMIENTAS = [
  {
    nombre: 'buscar_vehiculos',
    descripcion: 'Busca autos del catálogo actual, usados y 0 km (precio, año, km, tipo, si está reservado, enlace). Usala cuando pregunten qué autos hay, por marca, modelo, tipo, precio o un auto puntual. Devuelve el total y hasta `limite` autos: pedí con filtros para traer pocos.',
    parametros: { propiedades: FILTROS, requeridos: [] },
  },
  {
    nombre: 'ranking_vehiculos',
    descripcion: 'Autos ordenados para "el más barato", "el más caro", "el más nuevo" o "el de menos kilómetros" (compara pesos y dólares). Usala SIEMPRE para esas preguntas, no buscar_vehiculos. Se puede acotar por tipo, marca o usado/0 km.',
    parametros: {
      propiedades: {
        criterio: { tipo: 'string', descripcion: 'Qué ranking', opciones: ['mas_barato', 'mas_caro', 'mas_nuevo', 'menos_km'] },
        categoria: FILTROS.categoria,
        marca: FILTROS.marca,
        condicion: FILTROS.condicion,
        cantidad: { tipo: 'integer', descripcion: 'Cuántos autos devolver (1 a 5, por defecto 3)' },
      },
      requeridos: ['criterio'],
    },
  },
  {
    nombre: 'consultar_negocio',
    descripcion: 'Datos del negocio: dirección y mapa, horarios, teléfono, WhatsApp, email, redes, web, categorías de vehículos y condiciones de financiación y de toma de usados (permuta). Usala para dónde están, horarios, contacto, si financian o si toman usados. Lo que no viene, no está cargado: no lo inventes.',
    parametros: { propiedades: {}, requeridos: [] },
  },
  {
    nombre: 'verificar_horario',
    descripcion: 'Dice si el salón está abierto un día y una hora (hora de Argentina) y cuándo abre si está cerrado. Usala SIEMPRE antes de confirmar que el cliente pase un día y hora ("mañana a las 10", "el sábado a la tarde") o si preguntan si están abiertos en un momento puntual.',
    parametros: {
      propiedades: {
        dia: { tipo: 'string', descripcion: 'hoy, mañana, pasado mañana, un día de la semana (el próximo) o una fecha (2026-11-28 o 28/11)' },
        hora: { tipo: 'string', descripcion: 'Hora en 24 h, por ejemplo 10:00 o 16:30 (opcional: sin hora se dice si abre ese día)' },
      },
      requeridos: ['dia'],
    },
  },
  {
    nombre: 'enviar_fotos_vehiculo',
    descripcion: 'Manda al cliente, por este mismo WhatsApp, fotos de un auto (hasta 5 nuevas por vez; si pide "más fotos", llamala de nuevo y salen las siguientes). Usala cuando pidan ver fotos o para mostrar un auto que le interesó. El id sale de los resultados de la búsqueda.',
    parametros: { propiedades: { id: { tipo: 'string', descripcion: 'El id del auto, tal cual lo devolvió la búsqueda' } }, requeridos: ['id'] },
  },
]

export const REGLAS = [
  'Los datos que cambian (autos, precios, año, kilómetros, usados o 0 km, horarios, dirección, teléfono, financiación, toma de usados) se consultan con las herramientas: no respondas de memoria.',
  'Para "el más barato", "el más caro", "el más nuevo" o "el de menos km" usá ranking_vehiculos; una búsqueda sin orden no sirve para eso.',
  'El id de un auto sale SOLO de los resultados de la búsqueda: nunca lo inventes; si no lo tenés, buscá el auto de nuevo.',
  'Si piden fotos, usá la herramienta de fotos (no digas que no podés). Mandá fotos de uno o dos autos por vez; después decile en una frase que se las mandaste y preguntale si quiere ver otro o coordinar una visita.',
  'Antes de confirmar que el cliente pase un día y hora, o si preguntan si están abiertos en un momento puntual, usá verificar_horario: si está abierto lo esperan (se atiende sin turno); si está cerrado, decile cuándo abre.',
  'Financiación y toma de usados salen de consultar_negocio: si no vienen, el negocio no las cargó; no inventes condiciones y ofrecé que una persona lo vea.',
]

// De cada auto solo lo que sirve para contestar.
const resumenAuto = (v) => ({
  id: v.id,
  nombre: v.nombre,
  descripcion: v.descripcion,
  precio: v.precioTexto || 'Consultar',
  condicion: v.condicion,
  categoria: v.categoria,
  reservado: !!v.reservado,
  enlace: v.enlace || undefined,
})
const ORDEN_RANKING = { mas_barato: 'precio_asc', mas_caro: 'precio_desc', mas_nuevo: 'anio_desc', menos_km: 'km_asc' }

async function buscar(args, { vehiculos }, esRanking) {
  const q = {}
  for (const clave of Object.keys(FILTROS)) {
    const v = args[clave]
    if (['string', 'number', 'boolean'].includes(typeof v)) q[clave] = typeof v === 'boolean' ? (v ? '1' : '0') : String(v).slice(0, 100)
  }
  const { total, vehiculos: lista } = filtrarVehiculos(await vehiculos(), q)
  const salida = { total, vehiculos: lista.map(resumenAuto) }
  // Una lista parcial y sin orden NO sirve para decir "el más barato": se le avisa a la IA (si no, toma el primero).
  if (!esRanking && !q.ordenar && total > salida.vehiculos.length) {
    salida.nota = `Son solo ${salida.vehiculos.length} de ${total} autos, en orden alfabético por marca: no es un ranking. Para "el más barato", "el más caro", "el más nuevo" o "el de menos km" usá ranking_vehiculos.`
  }
  return salida
}

/**
 * Ejecuta una herramienta. `deps`: { vehiculos(): lista, negocio(): datos, fotos(id): { nombre, descripcion, fotos } | null }.
 * Tira error con `status` 400 / 404 si el pedido está mal (la app se lo pasa a la IA tal cual).
 */
export async function ejecutarHerramienta(nombre, args, deps) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  switch (nombre) {
    case 'buscar_vehiculos':
      return buscar(a, deps, false)
    case 'ranking_vehiculos': {
      const ordenar = ORDEN_RANKING[String(a.criterio ?? '')]
      if (!ordenar) throw error('El criterio tiene que ser mas_barato, mas_caro, mas_nuevo o menos_km.')
      const cantidad = Math.min(Math.max(Number.parseInt(a.cantidad, 10) || 3, 1), 5)
      return buscar({ categoria: a.categoria, marca: a.marca, condicion: a.condicion, ordenar, limite: cantidad }, deps, true)
    }
    case 'consultar_negocio':
      return deps.negocio()
    case 'verificar_horario':
      return estaAbierto((await deps.negocio()).horarios, { dia: typeof a.dia === 'string' ? a.dia.slice(0, 40) : '', hora: typeof a.hora === 'string' || typeof a.hora === 'number' ? String(a.hora).slice(0, 10) : '' })
    case 'enviar_fotos_vehiculo': {
      const id = String(a.id ?? '').trim().slice(0, 80)
      if (!id) throw error('Falta el id del auto: sale de los resultados de la búsqueda.')
      const v = await deps.fotos(id)
      if (!v) throw error('Ese id no corresponde a un auto del catálogo: buscalo de nuevo.', 404)
      const rutas = v.fotos.slice(0, 10).map((_, i) => `/vehiculos/${encodeURIComponent(id)}/foto/${i}`)
      if (!rutas.length) return { nombre: v.nombre, nota: 'Ese auto todavía no tiene fotos cargadas.' }
      return { nombre: v.nombre, total_fotos: rutas.length, imagenes: { rutas, leyenda: String(v.descripcion || v.nombre || '').slice(0, 200) } }
    }
    default:
      throw error(`No existe la herramienta ${String(nombre).slice(0, 40)}.`, 404)
  }
}
