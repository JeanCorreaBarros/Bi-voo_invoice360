import { roundQty } from '../../lib/quantity.js'

export const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

export const MAX_MONEY = 999999999999.99

// Número escrito como lo escribe una persona en Colombia: 1.250.000,50 — y
// también 1,250,000.50. Un solo punto seguido de 3 cifras es de miles
// (1.250 = mil doscientos cincuenta). Devuelve null si no es un número.
export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  let s = String(value).replace(/[\s$\u00a0]/g, '')
  let sign = 1
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1) }
  if (s.startsWith('-')) { sign = -sign; s = s.slice(1) }
  if (!/^\d[\d.,]*$/.test(s)) return null

  const thousands = (sep) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`)
  const dot = s.lastIndexOf('.')
  const comma = s.lastIndexOf(',')

  if (dot >= 0 && comma >= 0) {
    const dec = dot > comma ? '.' : ','
    const [int, frac, extra] = s.split(dec)
    if (extra !== undefined || !thousands(dec === '.' ? ',' : '.').test(int)) return null
    s = `${int.replace(/[.,]/g, '')}.${frac}`
  } else if (dot >= 0 || comma >= 0) {
    const sep = dot >= 0 ? '.' : ','
    if (thousands(sep).test(s) && !s.startsWith('0')) s = s.replaceAll(sep, '')
    else if (s.split(sep).length === 2) s = s.replace(sep, '.')
    else return null
  }
  return s === '' || Number.isNaN(Number(s)) ? null : sign * Number(s)
}

// "YYYY-MM-DD" o DD/MM/AAAA (también con guiones). Devuelve null si no existe.
export function parseDate(value) {
  const s = String(value).trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(s)
  let y, mo, d
  if (m) [, y, mo, d] = m
  else if ((m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) [, d, mo, y] = m
  else return null
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  const date = new Date(`${iso}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso || Number(y) < 1950 || Number(y) > 2100) return null
  return iso
}

// Convierte una celda según el tipo de su columna. Lanza un mensaje para el usuario.
export function convert(column, raw) {
  if (isBlank(raw)) {
    if (column.required) throw new Error('es obligatorio')
    return null
  }
  switch (column.type) {
    case 'code': return String(raw).replace(/[\s.]/g, '')
    case 'date': {
      const iso = parseDate(raw)
      if (!iso) throw new Error(`"${raw}" no es una fecha válida (usa DD/MM/AAAA)`)
      return iso
    }
    case 'option': return String(raw).trim()
    case 'money':
    case 'quantity':
    case 'integer': {
      const n = parseNumber(raw)
      if (n === null) throw new Error(`"${raw}" no es un número`)
      if (Math.abs(n) > MAX_MONEY) throw new Error('es demasiado grande')
      if (column.type === 'integer' && (!Number.isInteger(n) || n < 0 || n > 2147483647)) throw new Error('debe ser un número entero, cero o mayor')
      if (column.type === 'quantity' && Math.abs(n - roundQty(n)) > 1e-6) throw new Error('admite máximo 2 decimales')
      return column.type === 'quantity' ? roundQty(n) : n
    }
    default: return String(raw).trim()
  }
}

// "FE-1520", "FE1520" o "1520" → prefijo y número. Sin prefijo se usa SI.
export function splitInvoiceNumber(value) {
  const m = /^(.*?)[^A-Za-z0-9]*(\d{1,9})$/.exec(String(value).trim())
  if (!m) return null
  const prefix = m[1].normalize('NFD').toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'SI'
  return { prefix: prefix.slice(0, 50), number: Number(m[2]) }
}

// NIT sin dígito de verificación: 900123456-7 y 900123456 son el mismo tercero.
export const nitBase = (nit) => String(nit ?? '').replace(/[\s.]/g, '').split('-')[0].toUpperCase()

export const formatMoney = (n) => `$${Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`
