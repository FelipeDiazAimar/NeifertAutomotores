/*
 * Texto de búsqueda para los filtros `.or(campo.ilike.%texto%,...)` de PostgREST. Dentro de ese filtro la coma separa condiciones y
 * los paréntesis, el asterisco, el porcentaje y la barra invertida tienen significado propio: tipeados en un buscador ("Pérez, Juan")
 * rompían la consulta. Se cambian por espacios.
 */
export const terminoBusqueda = (texto) =>
  String(texto ?? '')
    .replace(/[,()*%"\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
