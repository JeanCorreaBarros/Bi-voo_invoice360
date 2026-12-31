// Días de la nómina. Todo mes vale 30 días: el 31 no se cuenta y febrero se
// completa. Las fechas van como texto "AAAA-MM-DD".

const MS = 86400000
export const toDate = (day) => new Date(`${day}T00:00:00.000Z`)
export const dayOf = (date) => (date ? date.toISOString().slice(0, 10) : null)
export const addDays = (day, n) => dayOf(new Date(toDate(day).getTime() + n * MS))
export const monthOf = (day) => day.slice(0, 7)
export const lastDay = (month) => dayOf(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)))
export const maxDay = (...days) => days.filter(Boolean).sort().at(-1)
export const minDay = (...days) => days.filter(Boolean).sort()[0]
export const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / MS) + 1

export function parseDay(value, label = 'La fecha') {
  const day = String(value ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(toDate(day).getTime()) || dayOf(toDate(day)) !== day) throw new Error(`${label} no es válida`)
  if (day < '1950-01-01' || day > '2100-12-31') throw new Error(`${label} no es válida`)
  return day
}

/** Días entre dos fechas, las dos incluidas, con meses de 30. */
export function days360(from, to) {
  if (!from || !to || to < from) return 0
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  const start = Math.min(d1, 30)
  const end = d2 === 31 || to === lastDay(monthOf(to)) ? 30 : d2
  return Math.max(0, (y2 - y1) * 360 + (m2 - m1) * 30 + (end - start) + 1)
}

/** Los días que se pagan de un rango: sin el 31 y con febrero completo a 30. */
export function payDays(from, to) {
  const list = []
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (day.slice(8) !== '31') list.push({ day, real: true })
    if (day.slice(5, 7) === '02' && day === lastDay(monthOf(day))) {
      for (let d = Number(day.slice(8)); d < 30; d++) list.push({ day, real: false })
    }
  }
  return list
}

function easter(year) {
  const a = year % 19; const b = Math.floor(year / 100); const c = year % 100
  const d = Math.floor(b / 4); const e = b % 4
  const g = Math.floor((8 * b + 13) / 25)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4); const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`
}

const weekday = (day) => toDate(day).getUTCDay()
const nextMonday = (day) => addDays(day, (8 - weekday(day)) % 7)
const holidayCache = new Map()

/** Festivos de Colombia (Ley 51 de 1983). */
export function holidaysOf(year) {
  if (!holidayCache.has(year)) {
    const sunday = easter(year)
    const fixed = ['01-01', '05-01', '07-20', '08-07', '12-08', '12-25'].map((d) => `${year}-${d}`)
    const moved = ['01-06', '03-19', '06-29', '08-15', '10-12', '11-01', '11-11'].map((d) => nextMonday(`${year}-${d}`))
    const holy = [-3, -2, 43, 64, 71].map((n) => addDays(sunday, n))
    holidayCache.set(year, new Set([...fixed, ...moved, ...holy]))
  }
  return holidayCache.get(year)
}

const isWorkday = (day, saturday) => weekday(day) !== 0 && (saturday || weekday(day) !== 6) && !holidaysOf(Number(day.slice(0, 4))).has(day)

export function workdaysBetween(from, to, saturday = true) {
  let count = 0
  for (let day = from; day <= to; day = addDays(day, 1)) if (isWorkday(day, saturday)) count++
  return count
}

/** Último día de unas vacaciones de `n` días hábiles. */
export function endAfterWorkdays(from, n, saturday = true) {
  let day = from
  for (let left = n; ; day = addDays(day, 1)) {
    if (isWorkday(day, saturday) && --left <= 0) return day
  }
}

export const semesterOf = (day) => (day.slice(5, 7) <= '06' ? [`${day.slice(0, 4)}-01-01`, `${day.slice(0, 4)}-06-30`] : [`${day.slice(0, 4)}-07-01`, `${day.slice(0, 4)}-12-31`])
