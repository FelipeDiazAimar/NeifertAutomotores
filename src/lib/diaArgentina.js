/** Día (yyyy-MM-dd) en hora de Argentina (UTC-3 todo el año) de una fecha ISO. */
export const diaArgentina = (iso) => new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10)
