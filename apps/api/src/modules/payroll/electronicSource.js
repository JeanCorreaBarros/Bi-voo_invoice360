import crypto from 'node:crypto'
import { days360, lastDay, maxDay, minDay } from './calendar.js'

// Convierte lo liquidado en un mes en lo que pide el documento de la DIAN.
// Una persona con dos contratos en el mes va en un solo documento.

const WORKER = { STUDY: '12', PRACTICE: '19' }
const CONTRACT = { FIXED: '1', INDEFINITE: '2', WORK: '3', STUDY: '4', PRACTICE: '4' }
// El anexo no tiene una casilla para el domingo sin día de descanso: va con su porcentaje en la dominical diurna.
const HOURS = { HED: 'HED', HEN: 'HEN', RN: 'HRN', HEDDF: 'HEDDF', RDF: 'HRDDF', HDF: 'HRDDF', HENDF: 'HENDF', RNDF: 'HRNDF' }
const SICK = { SICK: '1', ACCIDENT: '3' }
const UNPAID = ['UNPAID_LEAVE', 'ABSENCE', 'SUSPENSION']
const METHODS = { CASH: '10', TRANSFER: '47', NEQUI: '47', DAVIPLATA: '47', CARD: '48', OTHER: '1' }

const whole = (v) => Math.max(0, Math.round(v))
const total = (list, pick) => list.reduce((t, v) => t + pick(v), 0)

/** La parte de una ausencia que cae en el mes: cada día se informa donde se liquidó. */
function absencesOf(lines, month, extra = () => ({})) {
  const byNovelty = new Map()
  for (const l of lines) {
    const key = l.novelty?.id ?? `line-${l.id}`
    const row = byNovelty.get(key) ?? { novelty: l.novelty, days: 0, amount: 0 }
    row.amount += l.amount
    if (!isTopUp(l)) row.days += l.quantity ?? 0
    byNovelty.set(key, row)
  }
  return [...byNovelty.values()].map(({ novelty, days, amount }) => ({
    ...(novelty ? { from: maxDay(novelty.day, `${month}-01`), to: minDay(novelty.endDay ?? lastDay(month), lastDay(month)) } : {}), days: whole(days), amount, ...extra(novelty)
  }))
}
/** El renglón con el que la empresa completa la incapacidad repite los mismos días. */
export const isTopUp = (l) => l.code === 'SICK_OWN' && l.percent === null

/**
 * `slips`: desprendibles aprobados del mes, de la nómina más vieja a la más nueva, ya en números.
 * `contract`: el más reciente. Devuelve lo que cambia el documento; numeración y fechas van aparte.
 */
export function payrollContent({ month, employee, contract, slips, workMunicipality }) {
  const lines = slips.flatMap((s) => s.lines)
  const earn = (...codes) => lines.filter((l) => (l.side === 'EARN' || l.side === 'FUND') && codes.includes(l.code))
  const sum = (list) => total(list, (l) => l.amount)
  const deduct = (...codes) => lines.filter((l) => l.side === 'DEDUCT' && codes.includes(l.code))
  const kindOf = (l) => l.novelty?.kind
  const known = new Set(['SALARY', 'TRANSPORT', 'VACATION', 'VACATION_CASH', 'PRIMA', 'SEVERANCE', 'INTEREST', 'SICK', 'SICK_OWN', 'PAID_LEAVE', ...UNPAID, 'BONUS', 'BONUS_NS', 'COMMISSION', 'INDEMNITY', ...Object.keys(HOURS)])

  const sickness = earn('SICK', 'SICK_OWN')
  const held = sum(deduct('WITHHOLDING'))
  const prima = earn('PRIMA')
  const severance = earn('SEVERANCE')
  const interest = earn('INTEREST')
  const earnings = {
    days: whole(total(earn('SALARY'), (l) => l.quantity ?? 0)), wages: sum(earn('SALARY')), transport: sum(earn('TRANSPORT')),
    hours: earn(...Object.keys(HOURS)).map((l) => ({ code: HOURS[l.code], quantity: l.quantity, percent: l.percent, amount: l.amount })),
    vacations: absencesOf(earn('VACATION'), month), vacationCash: earn('VACATION_CASH').map((l) => ({ days: Math.max(1, whole(l.quantity ?? 0)), amount: l.amount })),
    bonus: prima.length ? { days: whole(total(prima, (l) => l.quantity ?? 0)), amount: sum(prima) } : null,
    severance: severance.length || interest.length ? { amount: sum(severance), interest: sum(interest) } : null,
    sick: absencesOf(sickness.filter((l) => kindOf(l) !== 'MATERNITY'), month, (v) => ({ type: SICK[v?.kind] ?? '1' })),
    parental: absencesOf(sickness.filter((l) => kindOf(l) === 'MATERNITY'), month),
    paidLeave: absencesOf(earn('PAID_LEAVE'), month), unpaidLeave: absencesOf(earn(...UNPAID), month),
    bonuses: earn('BONUS').map((l) => l.amount), bonusesOut: earn('BONUS_NS').map((l) => l.amount), commissions: earn('COMMISSION').map((l) => l.amount),
    others: lines.filter((l) => l.side === 'EARN' && !known.has(l.code) && l.amount > 0).map((l) => ({ name: l.name, amount: l.amount })),
    // La retención que se devuelve es un reintegro: el documento no admite descuentos negativos.
    indemnity: sum(earn('INDEMNITY')), refund: Math.max(0, -held)
  }

  const rate = (code) => deduct(code).findLast((l) => l.percent !== null)?.percent ?? 0
  const solidarity = sum(deduct('SOLIDARITY'))
  const solidarityRate = rate('SOLIDARITY')
  const share = solidarityRate > 0 ? 0.5 / solidarityRate : 0
  const half = Math.round(solidarity * share)
  const voluntary = (to) => total(deduct('VOLUNTARY').filter((l) => to(l.deduction?.destination ?? 'FUND')), (l) => l.amount)
  const deductions = {
    health: { percent: rate('HEALTH'), amount: sum(deduct('HEALTH')) }, pension: { percent: rate('PENSION'), amount: sum(deduct('PENSION')) },
    solidarity: solidarity > 0 ? { percent: 0.5, amount: half, otherPercent: Math.round((solidarityRate - 0.5) * 100) / 100, other: solidarity - half } : null,
    loansOut: deduct('LIBRANZA').map((l) => ({ name: l.name, amount: l.amount })), thirdParties: deduct('EMBARGO').map((l) => l.amount),
    voluntary: voluntary((d) => d === 'FUND' || d === 'RAIS'), afc: voluntary((d) => d === 'AFC' || d === 'AVC'),
    withholding: Math.max(0, held), debt: sum(deduct('LOAN')), others: deduct('DISCOUNT', 'OTHER').map((l) => l.amount)
  }

  // Los totales salen de lo que va en el documento: la DIAN los vuelve a sumar.
  const absences = [...earnings.vacations, ...earnings.vacationCash, ...earnings.sick, ...earnings.parental, ...earnings.paidLeave, ...earnings.hours, ...earnings.others]
  const earned = earnings.wages + earnings.transport + total(absences, (v) => v.amount) + (earnings.bonus?.amount ?? 0) + (earnings.severance ? earnings.severance.amount + earnings.severance.interest : 0)
    + total([...earnings.bonuses, ...earnings.bonusesOut, ...earnings.commissions], Number) + earnings.indemnity + earnings.refund
  const deducted = deductions.health.amount + deductions.pension.amount + solidarity + total(deductions.loansOut, (l) => l.amount) + total([...deductions.thirdParties, ...deductions.others], Number)
    + deductions.voluntary + deductions.afc + deductions.withholding + deductions.debt

  const left = contract.status === 'ENDED' && contract.endDay <= lastDay(month) ? contract.endDay : null
  const person = slips.at(-1).person
  const to = left && left >= `${month}-01` ? left : lastDay(month)
  return {
    frequency: contract.frequency === 'BIWEEKLY' ? '4' : '5',
    period: { hired: contract.startDay, left, from: minDay(maxDay(contract.startDay, `${month}-01`), to), to, time: Math.max(1, days360(contract.startDay, to)) },
    worker: {
      type: WORKER[contract.type] ?? '01', subtype: contract.pensionReason === 'RETIRED' ? '01' : '00', documentType: employee.documentType, document: employee.document,
      lastName: employee.lastName, secondLastName: employee.secondLastName, firstName: employee.firstName, otherNames: employee.otherNames, code: String(employee.id),
      municipality: workMunicipality, integral: contract.integral, contract: CONTRACT[contract.type], salary: Number(person.salary)
    },
    earnings, deductions, totals: { earned, deducted, net: earned - deducted }
  }
}

/** Con qué se pagó y cuándo. No hace parte de la huella: pagar después no obliga a corregir el documento. */
export function paymentOf(slips) {
  const last = slips.at(-1)
  const paid = slips.findLast((s) => s.payment)?.payment
  const { bankName, bankAccount, bankAccountType } = last.person
  const method = paid ? METHODS[paid.method] ?? '1' : bankAccount ? '47' : '10'
  const account = method === '47' && bankName && bankAccount ? { bank: bankName, accountType: bankAccountType === 'CORRIENTE' ? 'Corriente' : 'Ahorros', account: bankAccount } : {}
  return { payment: { method, ...account }, payDays: [...new Set(slips.map((s) => s.payment?.day ?? s.payDay))].sort() }
}

export const digestOf = (content) => crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex')
