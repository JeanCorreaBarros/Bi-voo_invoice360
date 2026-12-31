import { dayOf, lastDay, maxDay, minDay, monthOf, addDays } from './calendar.js'
import { codeOf } from './entities.js'
import { isTopUp } from './electronicSource.js'
import { RISK_RATES, healthRate, solidarityRate } from './rules.js'

// Archivo de la planilla de aportes (PILA): archivo tipo 2, registros 01 y 02,
// según el anexo técnico 2 de la Resolución 2388 de 2016 y sus cambios.
// No toca la base de datos: recibe lo liquidado del mes y arma los renglones.

export const DOCUMENTS = { 11: 'RC', 12: 'TI', 13: 'CC', 21: 'CE', 22: 'CE', 41: 'PA', 42: 'CD', 47: 'PE', 48: 'PT' }
const DOCUMENT_LENGTH = { RC: 11, TI: 11, CC: 10, CE: 7, PA: 16, CD: 11, PE: 15, PT: 8 }
const FOREIGN = ['CE', 'PA', 'CD', 'PE', 'PT']
const SUBTYPE = { RETIRED: '1', AGE: '3', COMPLETE: '4', REFUND: '5' }
const UNPAID = ['UNPAID_LEAVE', 'ABSENCE', 'SUSPENSION']

/** El ingreso base sube al peso y cada aporte al múltiplo de 100 (Decreto 780 de 2016, artículo 3.2.1.5). */
const upPeso = (v) => Math.ceil(v - 1e-6)
export const upHundred = (v) => Math.ceil((v - 1e-6) / 100) * 100
const total = (list, pick) => list.reduce((t, v) => t + pick(v), 0)

/** Los renglones de una persona en el mes: uno por el tiempo trabajado y uno por cada ausencia. */
export function linesOf({ month, contract, slips, book, exonerated, pensionOnUnpaid }) {
  const rules = book.at(lastDay(month))
  const min = rules.minWage
  const share = contract.integral ? 0.7 : 1
  const wage = slips.filter((s) => ['REGULAR', 'FINAL'].includes(s.kind))
  const basis = (key) => total(wage, (s) => Number(s.basis[key] ?? 0))
  const earned = wage.flatMap((s) => s.lines).filter((l) => l.side === 'EARN')
  const study = contract.type === 'STUDY'
  const noPension = study || contract.pensionExempt

  // Ausencias del mes, juntando lo que quedó repartido entre quincenas.
  const absences = new Map()
  for (const l of earned.filter((x) => ['SICK', 'SICK_OWN', 'VACATION', 'PAID_LEAVE', ...UNPAID].includes(x.code))) {
    const key = l.novelty?.id ?? l.code
    const row = absences.get(key) ?? { kind: l.novelty?.kind ?? (l.code === 'SICK_OWN' ? 'SICK' : l.code), novelty: l.novelty, days: 0, amount: 0 }
    row.amount += l.amount
    if (!isTopUp(l)) row.days += l.quantity ?? 0
    absences.set(key, row)
  }
  const ibc = Number(wage.at(-1)?.basis.ibc ?? 0)
  const worked = Math.round(basis('arlDays'))
  const list = []
  let left = ibc
  const paid = [...absences.values()].filter((a) => !UNPAID.includes(a.kind))
  paid.forEach((a, i) => {
    const own = i === paid.length - 1 && !worked ? left : Math.min(left, upPeso(Math.max(min / 30 * a.days, a.amount * share)))
    left -= own
    list.push({ ...a, ibc: own })
  })
  const salaryLeft = worked ? Math.max(upPeso(min / 30 * worked), left) : 0
  const lines = []
  if (worked) lines.push({ kind: 'WORK', days: worked, ibc: salaryLeft, arlBase: upPeso(Math.min(25 * min, Math.max(min / 30 * worked, basis('arlBase') * share))) })
  const unpaidDays = Math.max(1, basis('unpaidDays'))
  lines.push(...list, ...[...absences.values()].filter((a) => UNPAID.includes(a.kind)).map((a) => ({ ...a, kind: 'UNPAID', ibc: upPeso(basis('unpaidBase') * a.days / unpaidDays) })))

  const inWages = Math.round(ibc / min * 10000) / 10000
  const wages = basis('fixed') + basis('overtime') + basis('variable') + basis('leave') + basis('vacation') + basis('vacationCash')
  const familyBase = upPeso(wages * share)
  const allEarned = Math.round((wages + basis('sick') + basis('nonSalary') + basis('transport')) / min * 10000) / 10000
  const marginal = rules.excessHealth > 0
  const inside = exonerated && (marginal ? allEarned <= rules.exemptLimit : allEarned < rules.exemptLimit)
  const excess = exonerated && marginal && !inside
  const free = inside || excess
  const worker = healthRate(rules, inWages)
  const solidarity = noPension ? 0 : solidarityRate(rules, inWages)

  // La caja se paga por lo trabajado, las licencias y las vacaciones; no por las incapacidades.
  const forFamily = (l) => !study && ['WORK', 'VACATION', 'PAID_LEAVE'].includes(l.kind)
  // El trabajo recoge lo demás: recargos, comisiones y vacaciones en dinero.
  const rest = lines.findIndex((l) => l.kind === 'WORK') >= 0 ? 'WORK' : null
  const ownFamily = lines.map((l) => (forFamily(l) && l.kind !== 'WORK' ? upPeso(l.amount * share) : 0))
  const lastFamily = lines.findLastIndex(forFamily)
  const result = lines.map((l, i) => {
    const unpaid = l.kind === 'UNPAID'
    const healthPercent = study ? 12.5 : unpaid ? (free ? 0 : rules.healthEmployer) : worker + (free ? 0 : rules.healthEmployer)
    const pensionPercent = noPension ? 0 : unpaid ? (pensionOnUnpaid ? rules.pensionEmployer : 0) : rules.pensionEmployee + rules.pensionEmployer
    const takesRest = rest ? l.kind === rest : i === lastFamily
    const family = !forFamily(l) ? 0 : takesRest ? Math.max(0, familyBase - total(ownFamily.filter((_, n) => n !== i), Number)) : ownFamily[i]
    const arlPercent = l.kind === 'WORK' ? RISK_RATES[contract.riskClass] : 0
    const parafiscal = free || study ? [0, 0] : [rules.sena, rules.icbf]
    const other = parafiscal[0] || excess ? family : 0
    return {
      ...l, days: Math.round(l.days), pensionPercent, pension: upHundred(l.ibc * pensionPercent / 100), pensionIbc: noPension ? 0 : l.ibc, pensionDays: noPension ? 0 : Math.round(l.days),
      solidarity: unpaid || !solidarity ? 0 : upHundred(l.ibc * 0.005), subsistence: unpaid || !solidarity ? 0 : upHundred(l.ibc * (solidarity - 0.5) / 100),
      healthPercent, health: upHundred(l.ibc * healthPercent / 100), arlPercent, arlIbc: l.kind === 'WORK' ? l.arlBase : l.ibc, arl: upHundred((l.arlBase ?? 0) * arlPercent / 100),
      familyIbc: family, familyPercent: forFamily(l) ? rules.familyFund : 0, family: upHundred(family * (forFamily(l) ? rules.familyFund : 0) / 100), familyDays: study ? 0 : Math.round(l.days),
      senaPercent: forFamily(l) ? parafiscal[0] : 0, icbfPercent: forFamily(l) ? parafiscal[1] : 0, sena: upHundred(other * (forFamily(l) ? parafiscal[0] : 0) / 100), icbf: upHundred(other * (forFamily(l) ? parafiscal[1] : 0) / 100), otherIbc: other
    }
  })
  if (excess && result.length) {
    // Desde 2027, sobre lo que pase del tope se pagan salud, SENA e ICBF con tarifas propias.
    const limit = rules.exemptLimit * min
    const main = result[0]
    main.health = upHundred(main.ibc * main.healthPercent / 100 + Math.max(0, ibc - limit) * rules.excessHealth / 100)
    main.sena = upHundred(Math.max(0, familyBase - limit) * rules.excessSena / 100)
    main.icbf = upHundred(Math.max(0, familyBase - limit) * rules.excessIcbf / 100)
    main.senaPercent = main.sena ? rules.excessSena : 0
    main.icbfPercent = main.icbf ? rules.excessIcbf : 0
    main.otherIbc = Math.max(0, familyBase - limit)
  }
  const variable = basis('overtime') + basis('variable') > 0
  return { lines: result, ibc, exonerated: free, excess, variable, voluntary: total(wage.flatMap((s) => s.lines).filter((l) => l.code === 'VOLUNTARY' && l.deduction?.destination === 'RAIS'), (l) => l.amount) }
}

/* ───────────── Escribir el archivo ───────────── */

// El archivo va en letras sin tildes: varios operadores no leen las demás.
const letters = (value, width) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 &.\-/]/g, ' ').slice(0, width).padEnd(width)
const digits = (value, width) => {
  const text = String(Math.round(Number(value ?? 0)))
  if (text.length > width || Number(value) < 0) throw new Error('Un valor de la planilla no cabe en el archivo')
  return text.padStart(width, '0')
}
const rate = (percent, width) => (percent / 100).toFixed(width - 2).slice(0, width)
const flag = (on, letter = 'X') => (on ? letter : ' ')

function headerRecord({ company, month, people, base, arl }) {
  return [
    '01', '1', '0001', letters(company.name, 200), company.documentType, letters(company.id, 16), company.dv, 'E', ' '.repeat(10), ' '.repeat(10), 'U', ' '.repeat(10), ' '.repeat(40), letters(arl, 6),
    month, monthOf(addDays(lastDay(month), 1)), '0'.repeat(10), ' '.repeat(10), digits(people, 5), digits(base, 12), '01', '00'
  ].join('')
}

function personRecord(sequence, p, line, position) {
  const first = position === 0
  const { month } = p
  const absent = line.novelty ? { from: maxDay(line.novelty.day, `${month}-01`), to: minDay(line.novelty.endDay ?? lastDay(month), lastDay(month)) } : null
  const dates = (...kinds) => (absent && kinds.includes(line.kind) ? absent.from + absent.to : ' '.repeat(20))
  const accident = line.kind === 'ACCIDENT'
  return [
    '02', digits(sequence, 5), p.documentType, letters(p.document, 16), p.type, digits(p.subtype, 2), flag(p.foreign), ' ', p.municipality.slice(0, 2), p.municipality.slice(2),
    letters(p.lastName, 20), letters(p.secondLastName, 30), letters(p.firstName, 20), letters(p.otherNames, 30),
    flag(first && p.joined), flag(first && p.left), ' ', ' ', ' ', ' ', flag(first && p.raised), ' ', flag(line.kind === 'WORK' && p.variable), flag(line.kind === 'UNPAID'), flag(line.kind === 'SICK'), flag(line.kind === 'MATERNITY'),
    line.kind === 'VACATION' ? 'X' : line.kind === 'PAID_LEAVE' ? 'L' : ' ', flag(first && p.voluntary > 0), ' ', digits(accident ? line.days : 0, 2),
    letters(p.afp, 6), ' '.repeat(6), letters(p.eps, 6), ' '.repeat(6), letters(p.ccf, 6),
    digits(line.pensionDays, 2), digits(line.days, 2), digits(line.days, 2), digits(line.familyDays, 2), digits(p.salary, 9), p.type === '01' ? (p.integral ? 'X' : p.variable ? 'V' : 'F') : ' ',
    digits(line.pensionIbc, 9), digits(line.ibc, 9), digits(line.arlIbc, 9), digits(line.familyIbc, 9),
    rate(line.pensionPercent, 7), digits(line.pension, 9), digits(first ? p.voluntary : 0, 9), digits(0, 9), digits(line.pension + (first ? p.voluntary : 0), 9), digits(line.solidarity, 9), digits(line.subsistence, 9), digits(0, 9),
    rate(line.healthPercent, 7), digits(line.health, 9), digits(0, 9), ' '.repeat(15), digits(0, 9), ' '.repeat(15), digits(0, 9),
    rate(line.arlPercent, 9), digits(0, 9), digits(line.arl, 9), rate(line.familyPercent, 7), digits(line.family, 9), rate(line.senaPercent, 7), digits(line.sena, 9), rate(line.icbfPercent, 7), digits(line.icbf, 9),
    rate(0, 7), digits(0, 9), rate(0, 7), digits(0, 9), '  ', ' '.repeat(16), p.exonerated ? 'S' : 'N', letters(p.arl, 6), String(p.riskClass), ' ',
    first && p.joined ? p.joined : ' '.repeat(10), first && p.left ? p.left : ' '.repeat(10), first && p.raised ? p.raised : ' '.repeat(10),
    dates('UNPAID'), dates('SICK'), dates('MATERNITY'), dates('VACATION', 'PAID_LEAVE'), ' '.repeat(20), dates('ACCIDENT'), digits(line.otherIbc, 9), digits(line.kind === 'WORK' ? Math.min(999, p.hours * line.days / 30) : 0, 3), ' '.repeat(10), digits(p.activity, 7)
  ].join('')
}

export function pilaFile({ company, month, people, arl }) {
  let sequence = 0
  const base = total(people, (p) => total(p.lines, (l) => l.familyIbc))
  const records = [headerRecord({ company, month, people: people.length, base, arl })]
  for (const p of people) p.lines.forEach((line, i) => records.push(personRecord(++sequence, p, line, i)))
  records.forEach((r, i) => { if (r.length !== (i ? 693 : 359)) throw new Error('No se pudo armar el archivo de la planilla') })
  return `${records.join('\r\n')}\r\n`
}

/** Una persona lista para el archivo, y lo que falta por escribir. */
export function personOf({ month, employee, contract, slips, company, settings, book, exonerated }) {
  const calc = linesOf({ month, contract, slips, book, exonerated, pensionOnUnpaid: settings.pensionOnUnpaid })
  const documentType = DOCUMENTS[employee.documentType] ?? null
  const study = contract.type === 'STUDY'
  const codes = settings.entityCodes
  const eps = codeOf('EPS', contract.eps, codes)
  const afp = study || contract.pensionExempt ? null : codeOf('AFP', contract.pensionFund, codes)
  const ccf = study ? null : codeOf('CCF', contract.familyFund, codes)
  const municipality = contract.workMunicipalityCode || company?.municipalityCode || ''
  const activity = settings.riskActivities[contract.riskClass] ?? null
  const inside = (day) => (day && day.slice(0, 7) === month ? day : null)
  const foreign = contract.pensionExempt && contract.pensionReason === 'FOREIGN'
  const missing = []
  const need = (field, text) => missing.push({ field, text })
  if (!documentType) need('employee', 'un tipo de documento que reciba la planilla')
  else if (employee.document.length > DOCUMENT_LENGTH[documentType]) need('employee', 'revisar su número de documento: tiene más caracteres de los que admite la planilla')
  if (!eps) need(contract.eps ? 'EPS' : 'contract', contract.eps ? `el código de la EPS «${contract.eps}»` : 'la EPS')
  if (!study && !contract.pensionExempt && !afp) need(contract.pensionFund ? 'AFP' : 'contract', contract.pensionFund ? `el código del fondo de pensiones «${contract.pensionFund}»` : 'el fondo de pensiones')
  if (!study && !ccf) need(contract.familyFund ? 'CCF' : 'contract', contract.familyFund ? `el código de la caja «${contract.familyFund}»` : 'la caja de compensación')
  if (contract.pensionExempt && !study && !contract.pensionReason) need('contract', 'por qué no cotiza pensión')
  if (foreign && !FOREIGN.includes(documentType)) need('contract', 'revisar por qué no cotiza pensión: dice que es extranjero y su documento es colombiano')
  if (!municipality) need('company', 'el municipio de la empresa')
  if (!activity) need('risk', `la actividad económica de la clase de riesgo ${contract.riskClass}`)
  const days = total(calc.lines, (l) => l.days)
  const joined = inside(contract.startDay)
  const left = contract.status === 'ENDED' ? inside(contract.endDay) : null
  if (days > 30) need('novelties', `revisar sus novedades: suman ${days} días`)
  else if (days < 30 && !joined && !left) need('runs', `la nómina de ${30 - days} días del mes`)
  if (!calc.lines.length) need('runs', 'días por reportar')
  const raise = contract.salaries.filter((s) => dayOf(s.validFrom) > contract.startDay && inside(dayOf(s.validFrom))).at(-1)
  const rules = book.at(lastDay(month))
  return {
    ...calc, month, employeeId: employee.id, contractId: contract.id, missing, days,
    documentType: documentType ?? '  ', document: employee.document, type: study ? '19' : '01', subtype: SUBTYPE[contract.pensionExempt ? contract.pensionReason : ''] ?? '0', foreign,
    municipality: municipality || '00000', firstName: employee.firstName, otherNames: employee.otherNames, lastName: employee.lastName, secondLastName: employee.secondLastName,
    joined, left, raised: raise ? dayOf(raise.validFrom) : null, eps, afp, ccf, arl: codeOf('ARL', settings.arl, codes), riskClass: contract.riskClass, activity,
    salary: Number(slips.at(-1).person.salary), integral: contract.integral, hours: Math.round((Number(contract.weeklyHours) || rules.weeklyHours) * 5)
  }
}

export const totalOf = (p) => total(p.lines, (l) => l.pension + l.solidarity + l.subsistence + l.health + l.arl + l.family + l.sena + l.icbf) + p.voluntary
