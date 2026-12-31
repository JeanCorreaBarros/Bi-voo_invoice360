import { voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { moneyAccount, postEntry } from './accounts.js'
import { ABSENCES, DEDUCTIONS, DESTINATIONS, HOURS, MONEY, NOVELTIES } from './concepts.js'
import { TX, amount, fullName, loadSettings, lockPayroll, num, pick, show, text } from './common.js'
import { addDays, dayOf, daysBetween, endAfterWorkdays, parseDay, toDate, workdaysBetween } from './calendar.js'
import { assertOpenFrom } from './employee.service.js'
import { readMoney } from './money.js'

// Novedades (lo que cambia una nómina) y descuentos fijos (préstamos, libranzas, embargos).

const APPROVED = { slip: { run: { status: 'APPROVED' } } }
const person = { contract: { include: { employee: true } } }
const viewNovelty = (v) => ({
  id: v.id, contractId: v.contractId, employee: fullName(v.contract.employee), position: v.contract.position, kind: v.kind, name: NOVELTIES[v.kind],
  day: dayOf(v.date), endDay: dayOf(v.endDate), hours: v.hours === null ? null : num(v.hours), days: v.days === null ? null : num(v.days), amount: v.amount === null ? null : num(v.amount),
  percent: v.percent === null ? null : num(v.percent), priorDays: v.priorDays, note: v.note,
  runs: [...new Map(v.lines.map((l) => [l.slip.run.id, { id: l.slip.run.id, number: l.slip.run.number }])).values()], value: v.lines.reduce((t, l) => t + num(l.amount), 0)
})
const noveltyInclude = { ...person, lines: { where: APPROVED, include: { slip: { include: { run: { select: { id: true, number: true } } } } } } }

export async function listNovelties(db, { page = 1, contractId, status = 'PENDING' } = {}) {
  const take = 30
  const where = { ...(contractId ? { contractId: Number(contractId) || 0 } : {}), ...(status === 'PENDING' ? { lines: { none: APPROVED } } : status === 'DONE' ? { lines: { some: APPROVED } } : {}) }
  const [rows, total] = await Promise.all([
    db.payrollNovelty.findMany({ where, include: noveltyInclude, orderBy: [{ date: 'desc' }, { id: 'desc' }], take, skip: (Math.max(1, Number(page) || 1) - 1) * take }),
    db.payrollNovelty.count({ where })
  ])
  return { data: rows.map(viewNovelty), meta: { total, pages: Math.max(1, Math.ceil(total / take)) } }
}

async function noveltyData(tx, body, settings) {
  const kind = pick(body.kind, NOVELTIES, 'Elige la novedad')
  const contract = await tx.payrollContract.findUnique({ where: { id: Number(body.contractId) || 0 }, include: { employee: true } })
  if (!contract) throw new Error('Elige el empleado')
  if (contract.status === 'ENDED') throw new Error('Ese contrato ya se liquidó')
  const day = parseDay(body.day)
  if (day < dayOf(contract.startDate)) throw new Error(`${fullName(contract.employee)} entró el ${show(dayOf(contract.startDate))}: la novedad no puede ser antes`)
  if (contract.openingDate && day < dayOf(contract.openingDate) && !ABSENCES[kind]) throw new Error('Esa fecha es anterior a cuando empezaste a liquidar en Bi360')
  const data = { contractId: contract.id, kind, date: toDate(day), endDate: null, hours: null, days: null, amount: null, percent: null, priorDays: 0, note: text(body.note, 200, 'El detalle') }
  if (HOURS[kind]) {
    if (contract.integral) throw new Error('El salario integral ya incluye las horas extras y los recargos')
    if (contract.type === 'STUDY') throw new Error('Un aprendiz en etapa de estudio no tiene horas extras')
    return { ...data, hours: amount(body.hours, 'cuántas horas fueron', { min: 0.25, max: 300 }) }
  }
  if (kind === 'DISCOUNT' && !data.note) throw new Error('Escribe por qué es el descuento')
  if (MONEY[kind]) return { ...data, amount: amount(body.amount, 'el valor', { min: 1 }) }
  if (contract.type === 'STUDY' && kind.startsWith('VACATION')) throw new Error('Un aprendiz en etapa de estudio no tiene vacaciones')
  if (kind === 'VACATION_CASH') return { ...data, days: amount(body.days, 'cuántos días hábiles se le pagan', { min: 0.5, max: 120 }) }

  let endDay
  if (kind === 'VACATION') {
    const wanted = body.days ? amount(body.days, 'cuántos días hábiles toma', { min: 1, max: 120 }) : 0
    if (wanted && !Number.isInteger(wanted)) throw new Error('Los días de vacaciones que se disfrutan van completos')
    endDay = wanted ? endAfterWorkdays(day, wanted, settings.saturdayWorkday) : parseDay(body.endDay, 'La fecha en que termina')
    data.days = wanted || workdaysBetween(day, endDay, settings.saturdayWorkday)
    if (!data.days) throw new Error('En esas fechas no hay días hábiles')
  } else endDay = parseDay(body.endDay || body.day, 'La fecha en que termina')
  if (endDay < day) throw new Error('No puede terminar antes de empezar')
  if (daysBetween(day, endDay) > 400) throw new Error('Revisa las fechas: son más de 400 días')
  data.endDate = toDate(endDay)
  if (kind === 'SICK') {
    data.priorDays = Math.round(amount(body.priorDays, 'los días que ya llevaba', { max: 720, required: false }))
    data.percent = body.percent ? amount(body.percent, 'hasta cuánto completa la empresa', { min: 50, max: 100 }) : null
  }
  return data
}

async function assertFreeDays(tx, data, id = 0) {
  if (!data.endDate) return
  await assertOpenFrom(tx, data.contractId, dayOf(data.date), 'registrar una ausencia')
  const other = await tx.payrollNovelty.findFirst({ where: { contractId: data.contractId, id: { not: id }, date: { lte: data.endDate }, endDate: { gte: data.date } } })
  if (other) throw new Error(`Se cruza con «${NOVELTIES[other.kind]}» del ${show(dayOf(other.date))} al ${show(dayOf(other.endDate))}`)
}

export async function saveNovelty(db, id, body, userId) {
  const settings = await loadSettings(db)
  const saved = await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    if (id) await assertUnused(tx, id)
    const data = await noveltyData(tx, body, settings)
    await assertFreeDays(tx, data, id ?? 0)
    return id ? tx.payrollNovelty.update({ where: { id }, data, include: noveltyInclude }) : tx.payrollNovelty.create({ data: { ...data, userId }, include: noveltyInclude })
  }, TX)
  return viewNovelty(saved)
}
async function assertUnused(tx, id) {
  const found = await tx.payrollNovelty.findUnique({ where: { id }, include: { lines: { where: APPROVED, include: { slip: { include: { run: true } } } } } })
  if (!found) throw new Error('La novedad ya no existe')
  if (found.lines.length) throw new Error(`Ya entró en la nómina ${found.lines[0].slip.run.number}: anúlala primero para poder cambiarla`)
  return found
}
export const removeNovelty = (db, id) => db.$transaction(async (tx) => {
  await lockPayroll(tx)
  await assertUnused(tx, id)
  await tx.payrollNovelty.delete({ where: { id } })
  return { id }
}, TX)

/** Hasta cuándo van unas vacaciones de tantos días hábiles. */
export async function vacationEnd(db, { day, days }) {
  const { saturdayWorkday } = await loadSettings(db)
  const from = parseDay(day)
  const count = Math.round(amount(days, 'cuántos días hábiles toma', { min: 1, max: 120 }))
  const endDay = endAfterWorkdays(from, count, saturdayWorkday)
  return { endDay, calendarDays: daysBetween(from, endDay), returns: endAfterWorkdays(addDays(endDay, 1), 1, saturdayWorkday) }
}

// ───────── Descuentos fijos ─────────

const deductionInclude = { ...person, lines: { where: APPROVED, select: { amount: true } } }
export function viewDeduction(d) {
  const paid = d.lines.reduce((t, l) => t + num(l.amount), 0)
  return {
    id: d.id, contractId: d.contractId, employee: fullName(d.contract.employee), kind: d.kind, kindName: DEDUCTIONS[d.kind], name: d.name, beneficiary: d.beneficiary, beneficiaryNit: d.beneficiaryNit,
    destination: d.destination, mode: d.mode, installment: num(d.installment), total: d.total === null ? null : num(d.total), paid, balance: d.total === null ? null : Math.max(0, num(d.total) - paid),
    startDay: dayOf(d.startDate), active: d.active, delivered: Boolean(d.method), method: d.method, ended: d.contract.status === 'ENDED'
  }
}
export async function listDeductions(db) {
  return (await db.payrollDeduction.findMany({ include: deductionInclude, orderBy: { id: 'desc' } })).map(viewDeduction)
}

function deductionData(body) {
  const kind = pick(body.kind, DEDUCTIONS, 'Elige el tipo de descuento')
  const mode = kind === 'EMBARGO' && ['PERCENT', 'FIFTH'].includes(body.mode) ? body.mode : 'AMOUNT'
  const name = text(body.name, 120, 'El nombre') ?? DEDUCTIONS[kind]
  const beneficiary = text(body.beneficiary, 160, 'A quién se le gira')
  if (['LIBRANZA', 'EMBARGO', 'VOLUNTARY'].includes(kind) && !beneficiary) throw new Error('Escribe a quién se le gira el descuento')
  const total = body.total === '' || body.total === null || body.total === undefined ? null : amount(body.total, 'el valor total', { min: 1 })
  if (kind === 'LOAN' && total === null) throw new Error('Escribe de cuánto es el préstamo')
  return {
    kind, mode, name, beneficiary, destination: kind === 'VOLUNTARY' ? pick(body.destination ?? 'FUND', DESTINATIONS, 'Elige a dónde va el ahorro') : 'FUND', beneficiaryNit: text(body.beneficiaryNit, 30, 'El documento de a quién se le gira'), total, startDate: toDate(parseDay(body.startDay, 'La fecha desde la que se descuenta')),
    installment: mode === 'FIFTH' ? 0 : mode === 'PERCENT' ? amount(body.installment, 'el porcentaje', { min: 0.1, max: 50 }) : amount(body.installment, 'cuánto se descuenta en cada nómina', { min: 1 })
  }
}

export async function createDeduction(db, body, userId, withAccounting) {
  const settings = await loadSettings(db)
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const contract = await tx.payrollContract.findUnique({ where: { id: Number(body.contractId) || 0 }, include: { employee: true } })
    if (!contract || contract.status === 'ENDED') throw new Error('Elige un empleado con contrato vigente')
    const data = deductionData(body)
    const money = data.kind === 'LOAN' && body.money ? await readMoney(tx, body.money) : null
    const created = await tx.payrollDeduction.create({ data: { ...data, contractId: contract.id, userId, ...(money ? { method: money.method, bankAccountId: money.bankAccountId } : {}) }, include: deductionInclude })
    if (money && withAccounting && settings.postEntries) {
      await postEntry(tx, {
        settings, date: money.day, userId, type: 'EGRESO', sourceId: `loan-${created.id}`, description: `Préstamo a trabajador ${created.id}`,
        moves: [['workerLoans', data.total], [{ accountId: await moneyAccount(tx, money.method, money.bankAccountId) }, -data.total, null, 'Dinero entregado']]
      })
    }
    return viewDeduction(created)
  }, TX)
}

export async function updateDeduction(db, id, body) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const current = await tx.payrollDeduction.findUnique({ where: { id }, include: deductionInclude })
    if (!current) throw new Error('El descuento ya no existe')
    const { kind, ...data } = deductionData({ ...body, kind: current.kind })
    const paid = current.lines.reduce((t, l) => t + num(l.amount), 0)
    if (current.method && num(data.total) !== num(current.total)) throw new Error('El dinero ya se entregó desde Bi360: el valor del préstamo no se puede cambiar')
    if (data.total !== null && data.total < paid) throw new Error('El total no puede ser menor que lo que ya se descontó')
    // A quién se le gira decide el pago pendiente: después del primer descuento queda fijo.
    if (paid > 0 && (data.beneficiary !== current.beneficiary || data.name !== current.name)) throw new Error('Ya se descontó: no se puede cambiar el nombre ni a quién se le gira')
    return viewDeduction(await tx.payrollDeduction.update({ where: { id }, data, include: deductionInclude }))
  }, TX)
}
export async function toggleDeduction(db, id) {
  const current = await db.payrollDeduction.findUnique({ where: { id } })
  if (!current) throw new Error('El descuento ya no existe')
  return viewDeduction(await db.payrollDeduction.update({ where: { id }, data: { active: !current.active }, include: deductionInclude }))
}
export async function removeDeduction(db, id) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    if (await tx.payrollLine.count({ where: { deductionId: id, ...APPROVED } })) throw new Error('Ya se descontó en una nómina: detenlo en vez de borrarlo')
    await voidEntriesOfDocument(tx, { source: 'PAYROLL', sourceId: `loan-${id}` })
    await tx.payrollDeduction.delete({ where: { id } })
    return { id }
  }, TX)
}
