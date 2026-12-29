// Fechas contables. Convención única del sistema: una fecha sin hora
// ("YYYY-MM-DD", o la medianoche UTC en la que la convierte el navegador)
// es ESE día calendario, y los rangos se cortan por día en UTC. Un momento
// real (con hora) se traduce al día que era en Colombia.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const BUSINESS_TIME_ZONE = 'America/Bogota'

function parse(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error('Fecha inválida')
  return date
}

// Devuelve el día calendario "YYYY-MM-DD" de una fecha contable.
export function toBusinessDay(value) {
  if (typeof value === 'string' && DATE_ONLY.test(value)) {
    parse(value)
    return value
  }
  const date = value ? parse(value) : new Date()
  const iso = date.toISOString()
  if (iso.endsWith('T00:00:00.000Z')) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE }).format(date)
}

// Fecha con la que se guarda un comprobante: mediodía UTC, para que ninguna
// conversión de zona horaria lo corra de día.
export function toEntryDate(value) {
  return new Date(`${toBusinessDay(value)}T12:00:00.000Z`)
}

// Límite superior de un rango: "hasta el 31" incluye TODO el 31.
export function endOfRange(value) {
  return typeof value === 'string' && DATE_ONLY.test(value)
    ? new Date(`${value}T23:59:59.999Z`)
    : new Date(value)
}

// "31/12/2026" para PDF y Excel: el mismo día calendario que ve el usuario.
export function formatDay(value) {
  return value ? toBusinessDay(value instanceof Date ? value.toISOString() : value).split('-').reverse().join('/') : ''
}
