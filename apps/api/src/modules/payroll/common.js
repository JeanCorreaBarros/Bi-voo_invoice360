import { toBusinessDay } from '../../lib/dates.js'
import { dayOf } from './calendar.js'
import { ruleBook } from './rules.js'

export const num = (v) => Number(v ?? 0)
export const text = (value, max, label) => {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length > max) throw new Error(`${label} no puede pasar de ${max} letras`)
  return clean || null
}
export function amount(value, label, { min = 0, max = 9999999999, required = true } = {}) {
  if ((value === '' || value === null || value === undefined) && !required) return 0
  const v = Number(value)
  if (value === '' || value === null || value === undefined || !Number.isFinite(v)) throw new Error(`Escribe ${label}`)
  if (v < min || v > max) throw new Error(`Revisa ${label}`)
  return Math.round(v * 100) / 100
}
export const pick = (value, options, message) => { if (!Object.hasOwn(options, value ?? '')) throw new Error(message); return value }
export const today = () => toBusinessDay()
export const show = (day) => (day ? day.split('-').reverse().join('/') : '')
export const TX = { maxWait: 15000, timeout: 60000 }

export const fullName = (e) => [e.firstName, e.otherNames, e.lastName, e.secondLastName].filter(Boolean).join(' ')

/** Todo lo que mueve la nómina pasa de a uno: dos personas aprobando a la vez no se cruzan. */
export const lockPayroll = (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('payroll'))`

export async function loadSettings(db) {
  const s = await db.payrollSettings.findUnique({ where: { id: 1 } })
  return { exoneration: s?.exoneration ?? 'AUTO', saturdayWorkday: s?.saturdayWorkday ?? true, pensionOnUnpaid: s?.pensionOnUnpaid ?? true, postEntries: s?.postEntries ?? true, accounts: s?.accounts ?? {}, arl: s?.arl ?? null, entityCodes: s?.entityCodes ?? {}, entityNits: s?.entityNits ?? {}, riskActivities: s?.riskActivities ?? {} }
}
export const loadBook = async (db) => ruleBook(await db.payrollRule.findMany())

/**
 * Si la empresa se ahorra salud, SENA e ICBF (artículo 114-1): las sociedades sí;
 * una persona natural desde dos trabajadores y, desde 2027, solo hasta cinco.
 */
export async function isExonerated(db, settings, day) {
  if (settings.exoneration !== 'AUTO') return { value: settings.exoneration === 'YES', why: 'Así lo elegiste' }
  const company = await db.companyProfile.findFirst({ select: { personType: true } })
  if (company?.personType !== 'NATURAL') return { value: true, why: company?.personType ? 'Es una persona jurídica' : 'Se toma como persona jurídica: falta el tipo de persona en Configuración' }
  const workers = await db.payrollContract.count({ where: { status: 'ACTIVE' } })
  const value = workers >= 2 && (day < '2027-01-01' || workers <= 5)
  return { value, why: `Es una persona natural con ${workers} ${workers === 1 ? 'trabajador' : 'trabajadores'}` }
}

export const contractInclude = { salaries: { orderBy: { validFrom: 'asc' } }, employee: true }

/** El contrato como lo necesita el cálculo. */
export function forEngine(c) {
  return {
    ...c, startDay: dayOf(c.startDate), endDay: c.status === 'ENDED' ? dayOf(c.endDate) : null, openingDay: dayOf(c.openingDate),
    weeklyHours: c.weeklyHours === null ? null : num(c.weeklyHours), withholdingPercent: c.withholdingPercent === null ? null : num(c.withholdingPercent),
    salaries: c.salaries.map((s) => ({ day: dayOf(s.validFrom), amount: num(s.amount) }))
  }
}
