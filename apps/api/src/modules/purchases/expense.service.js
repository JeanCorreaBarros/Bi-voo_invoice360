import { causeExpense } from '../../lib/accountingHooks.js'
import { toBusinessDay } from '../../lib/dates.js'
import { lineTax, taxOf } from '../../lib/tax.js'
import { withholdingPercents } from '../../lib/withholdings.js'
import { round2, voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { linkPurchase } from '../receivedInvoices/receivedInvoice.service.js'
import { documentKey } from '../exogena/parties.js'
import { LIVE, paidOf, payableOf } from './balance.js'
import { payInTx } from './payable.service.js'
import { assertNoReturns, dueDateOf, paidAmount, purchaseDate, withhold } from './purchase.service.js'

// Facturas de gastos y servicios: arriendo, honorarios, luz, internet... Son
// compras sin inventario: se pagan, se les retiene y se reportan igual.

export const CATEGORIES = { SERVICES: 'Servicios', FEES: 'Honorarios', RENT: 'Arriendo', UTILITIES: 'Servicios públicos', OTHER: 'Otro gasto' }

const text = (value, label, max, required = false) => {
  const clean = String(value ?? '').trim()
  if (required && !clean) throw new Error(`Escribe ${label}`)
  if (clean.length > max) throw new Error(`${label[0].toUpperCase()}${label.slice(1)} no puede pasar de ${max} letras`)
  return clean || null
}

async function readLines(tx, items) {
  if (!items?.length) throw new Error('Agrega al menos un renglón')
  if (items.length > 200) throw new Error('Un gasto no puede llevar más de 200 renglones')
  const accountIds = [...new Set(items.map((i) => i.accountId).filter(Boolean).map(String))]
  const centerIds = [...new Set(items.map((i) => i.costCenterId).filter(Boolean).map(String))]
  const [accounts, centers] = await Promise.all([
    tx.account.findMany({ where: { id: { in: accountIds } } }), tx.costCenter.count({ where: { id: { in: centerIds } } })
  ])
  if (accounts.length !== accountIds.length || accounts.some((a) => !a.allowsEntries || !a.active || !/^[1567]/.test(a.code))) throw new Error('Elige una cuenta de gasto, costo o activo que reciba movimientos')
  if (centers !== centerIds.length) throw new Error('Uno de los centros de costo ya no existe')
  return items.map((item, i) => {
    const where = items.length > 1 ? `Renglón ${i + 1}: ` : ''
    const description = text(item.description, `${where ? `${where}qué` : 'qué'} pagaste`, 500, true)
    const total = round2(Number(item.amount))
    if (!Number.isFinite(total) || total <= 0 || total > 1e11) throw new Error(`${where}el valor debe ser mayor que cero`.replace(/^e/, 'E'))
    const { taxKind, taxPercent } = taxOf(null, { taxKind: item.taxKind ?? 'NONE', taxPercent: item.taxPercent })
    return { description, total, taxKind, taxPercent, tax: lineTax(total, taxPercent), accountId: item.accountId ? String(item.accountId) : null, costCenterId: item.costCenterId ? String(item.costCenterId) : null }
  })
}

/** La misma factura dos veces es un gasto y una deuda de más. */
export async function assertNotRepeated(tx, { supplierNit, invoiceNumber, id = 0 }) {
  const same = await tx.purchase.findMany({ where: { id: { not: id }, status: { not: 'CANCELLED' }, invoiceNumber: { equals: invoiceNumber, mode: 'insensitive' } }, select: { id: true, supplierNit: true, supplierName: true, kind: true } })
  const found = same.find((p) => documentKey(p.supplierNit) === documentKey(supplierNit))
  if (found) throw new Error(`La factura ${invoiceNumber} de ${found.supplierName} ya está registrada en ${found.kind === 'EXPENSE' ? 'Gastos' : 'Compras'}`)
}

async function readExpense(tx, body, existing) {
  const supplier = body.supplierId ? await tx.supplier.findUnique({ where: { id: String(body.supplierId) } }) : null
  if (!supplier) throw new Error('Elige el proveedor')
  if (!Object.hasOwn(CATEGORIES, body.category ?? '')) throw new Error('Elige qué clase de gasto es')
  const invoiceNumber = text(body.invoiceNumber, 'el número de la factura', 40, true)
  await assertNotRepeated(tx, { supplierNit: supplier.nit, invoiceNumber, id: existing?.id })
  const lines = await readLines(tx, body.items)
  const sum = (list, key) => round2(list.reduce((total, l) => total + l[key], 0))
  const subtotal = sum(lines, 'total')
  const tax = sum(lines, 'tax')
  const consumption = sum(lines.filter((l) => l.taxKind === 'INC'), 'tax')
  const percents = withholdingPercents(body)
  const withheld = withhold(percents, { subtotal, tax, consumption })
  const date = purchaseDate(body.date, existing?.date)
  return {
    lines, withheld,
    data: {
      kind: 'EXPENSE', category: body.category, supplierName: supplier.name, supplierNit: supplier.nit, invoiceNumber, date, dueDate: dueDateOf(body.dueDate, date),
      note: text(body.note, 'la nota', 1000), ...percents, withheld: withheld.total, subtotal, tax, consumptionTax: consumption, total: round2(subtotal + tax)
    }
  }
}
const detailRows = (lines) => lines.map(({ tax, ...line }) => ({ ...line, quantity: 1, cost: line.total }))

export async function createExpense(db, body, userId) {
  const id = await db.$transaction(async (tx) => {
    // Dos personas registrando la misma factura a la vez: la segunda espera y se entera.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('expense-create'))`
    const { data, lines, withheld } = await readExpense(tx, body)
    const recurring = body.recurringExpenseId ? await tx.recurringExpense.findUnique({ where: { id: Number(body.recurringExpenseId) || 0 } }) : null
    const purchase = await tx.purchase.create({ data: { ...data, recurringExpenseId: recurring?.id ?? null, details: { create: detailRows(lines) } } })
    await linkPurchase(tx, body.receivedInvoiceId, purchase)
    await causeExpense(tx, { purchase, lines, userId, withheld })
    if (body.payment && payableOf(purchase) > 0) {
      await payInTx(tx, { ...body.payment, date: toBusinessDay(purchase.date.toISOString()), items: [{ type: 'PURCHASE', id: purchase.id, amount: payableOf(purchase) }] }, userId)
    }
    if (recurring) await tx.recurringExpense.update({ where: { id: recurring.id }, data: { nextDate: nextDate(recurring) } })
    return purchase.id
  }, { timeout: 20000 })
  return getExpense(db, id)
}

async function lockExpense(tx, id) {
  if (!Number.isInteger(id)) throw new Error('Gasto no encontrado')
  await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id} FOR UPDATE`
  const purchase = await tx.purchase.findUnique({ where: { id } })
  if (!purchase || purchase.kind !== 'EXPENSE') throw new Error('Gasto no encontrado')
  if (purchase.status === 'CANCELLED') throw new Error('El gasto ya está anulado')
  await assertNoReturns(tx, id)
  return purchase
}

export async function updateExpense(db, id, body, userId) {
  await db.$transaction(async (tx) => {
    const existing = await lockExpense(tx, id)
    const { data, lines, withheld } = await readExpense(tx, body, existing)
    const paid = await paidAmount(tx, id)
    const payable = round2(data.total - data.withheld)
    if (payable < paid - 0.01) throw new Error(`Ya se pagaron ${paid.toLocaleString('es-CO')} de este gasto y ahora se deberían ${payable.toLocaleString('es-CO')}: anula primero el pago`)
    const voided = await voidEntriesOfDocument(tx, { source: 'PURCHASE', sourceId: id })
    const purchase = await tx.purchase.update({ where: { id }, data: { ...data, details: { deleteMany: {}, create: detailRows(lines) } } })
    if (voided) {
      const entry = await causeExpense(tx, { purchase, lines, userId, withheld, replacing: true })
      if (!entry) throw new Error('Completa las cuentas en Contabilidad → Configuración Contable antes de editar este gasto')
    }
  }, { timeout: 20000 })
  return getExpense(db, id)
}

export async function cancelExpense(db, id) {
  await db.$transaction(async (tx) => {
    await lockExpense(tx, id)
    if (await tx.purchasePayment.count({ where: { purchaseId: id, ...LIVE } })) throw new Error('El gasto tiene pagos registrados: anúlalos primero en Cuentas por Pagar')
    await tx.purchase.update({ where: { id }, data: { status: 'CANCELLED' } })
    await voidEntriesOfDocument(tx, { source: 'PURCHASE', sourceId: id })
  })
  return getExpense(db, id)
}

const include = { details: { orderBy: { id: 'asc' } }, payments: { where: LIVE }, returns: { where: { status: 'ACTIVE' }, select: { id: true, total: true } }, recurringExpense: { select: { id: true, name: true } } }
const present = (p) => {
  const numbers = Object.fromEntries(['subtotal', 'tax', 'consumptionTax', 'total', 'withheld', 'credited'].map((key) => [key, Number(p[key])]))
  const paid = paidOf(p.payments)
  return {
    ...p, ...numbers, paid, balance: p.status === 'CANCELLED' ? 0 : round2(payableOf(p) - paid), categoryName: CATEGORIES[p.category] ?? CATEGORIES.OTHER,
    day: toBusinessDay(p.date.toISOString()), dueDay: p.dueDate && toBusinessDay(p.dueDate.toISOString()), payments: undefined,
    details: p.details.map((d) => ({ ...d, quantity: Number(d.quantity), cost: Number(d.cost), total: Number(d.total) }))
  }
}
async function getExpense(db, id) {
  const purchase = await db.purchase.findUnique({ where: { id }, include })
  return present(purchase)
}

export async function listExpenses(db, { search, category, from, to, page = 1, limit = 20 } = {}) {
  const term = String(search ?? '').trim()
  const contains = { contains: term, mode: 'insensitive' }
  const where = {
    kind: 'EXPENSE',
    ...(Object.hasOwn(CATEGORIES, category ?? '') ? { category } : {}),
    ...(term ? { OR: [{ supplierName: contains }, { supplierNit: contains }, { invoiceNumber: contains }, { details: { some: { description: contains } } }] } : {}),
    // El día se guarda en hora de Colombia: cinco horas después de la medianoche universal.
    ...(from || to ? { date: { ...(from ? { gte: new Date(`${toBusinessDay(from)}T05:00:00.000Z`) } : {}), ...(to ? { lt: new Date(Date.parse(`${toBusinessDay(to)}T05:00:00.000Z`) + 864e5) } : {}) } } : {})
  }
  const take = Math.min(Math.max(Number(limit) || 20, 1), 2000)
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take
  const [list, total, sums] = await Promise.all([
    db.purchase.findMany({ where, include, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take }),
    db.purchase.count({ where }),
    db.purchase.aggregate({ where: { AND: [where, { status: { not: 'CANCELLED' } }] }, _sum: { total: true, credited: true } })
  ])
  return { data: list.map(present), total, totalPages: Math.ceil(total / take), sum: Number(sums._sum.total ?? 0) }
}

/** Lo que necesita el formulario. */
export async function expenseOptions(db, modules = []) {
  const withAccounting = modules.includes('accounting')
  const [suppliers, accounts, costCenters, settings, banks] = await Promise.all([
    db.supplier.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    withAccounting ? db.account.findMany({ where: { allowsEntries: true, active: true, OR: ['1', '5', '6', '7'].map((code) => ({ code: { startsWith: code } })) }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }) : [],
    withAccounting ? db.costCenter.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }) : [],
    db.accountingSettings.findFirst({ select: { supportExpenseAccountId: true } }),
    db.bankAccount.findMany({ where: { active: true }, select: { id: true, bankName: true, accountNumber: true }, orderBy: { bankName: 'asc' } })
  ])
  return { suppliers, accounts, costCenters, expenseAccountId: withAccounting ? settings?.supportExpenseAccountId ?? null : null, categories: CATEGORIES, banks: banks.map((b) => ({ id: b.id, name: `${b.bankName} ${b.accountNumber}` })) }
}

/* ───────────── Gastos que se repiten ───────────── */

const EVERY = [1, 2, 3, 6, 12]
const dateOnly = (day) => new Date(`${day}T00:00:00.000Z`)

/** La fecha siguiente: el 31 cae el 28 en febrero y vuelve al 31 en marzo. */
export function nextDate({ nextDate: current, everyMonths, dayOfMonth }) {
  const first = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + everyMonths, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(dayOfMonth, lastDay)))
}

export async function listRecurring(db) {
  const list = await db.recurringExpense.findMany({ include: { supplier: { select: { id: true, name: true, nit: true } } }, orderBy: [{ active: 'desc' }, { nextDate: 'asc' }, { id: 'asc' }] })
  const today = toBusinessDay()
  return list.map((r) => {
    const day = r.nextDate.toISOString().slice(0, 10)
    const finished = Boolean(r.endsAt && r.nextDate > r.endsAt)
    return { ...r, nextDay: day, endDay: r.endsAt?.toISOString().slice(0, 10) ?? null, isFinished: finished, isDue: r.active && !finished && day <= today }
  })
}

async function readRecurring(tx, body) {
  const everyMonths = Number(body.everyMonths)
  if (!EVERY.includes(everyMonths)) throw new Error('Elige cada cuánto se repite')
  if (!body.nextDay) throw new Error('Escribe cuándo es el próximo')
  const day = toBusinessDay(body.nextDay)
  if (day < '2020-01-01' || day > '2100-01-01') throw new Error('Revisa el año de la próxima fecha')
  const end = body.endDay ? toBusinessDay(body.endDay) : null
  if (end && end < day) throw new Error('La fecha final va después de la próxima')
  // Se valida como un gasto de verdad, sin su número de factura.
  const { data, lines } = await readExpense(tx, { ...body, date: undefined, dueDate: undefined, invoiceNumber: `repite-${Date.now()}` })
  const credit = Number(body.creditDays ?? 0)
  if (!Number.isInteger(credit) || credit < 0 || credit > 365) throw new Error('El plazo para pagar va de 0 a 365 días')
  return {
    name: text(body.name, 'un nombre para reconocerlo', 120, true), everyMonths, nextDate: dateOnly(day), dayOfMonth: Number(day.slice(8)), endsAt: end && dateOnly(end), supplierId: String(body.supplierId),
    data: {
      category: data.category, note: data.note, creditDays: credit, retefuente: data.retefuente, reteica: data.reteica, reteiva: data.reteiva,
      items: lines.map((l) => ({ description: l.description, amount: l.total, taxKind: l.taxKind, taxPercent: l.taxPercent, accountId: l.accountId, costCenterId: l.costCenterId }))
    }
  }
}
export const saveRecurring = (db, id, body, userId) => db.$transaction(async (tx) => {
  if (id && !(await tx.recurringExpense.findUnique({ where: { id } }))) throw new Error('Gasto que se repite no encontrado')
  const data = await readRecurring(tx, body)
  return id ? tx.recurringExpense.update({ where: { id }, data }) : tx.recurringExpense.create({ data: { ...data, userId } })
})
const findRecurring = async (db, id) => {
  const found = Number.isInteger(id) ? await db.recurringExpense.findUnique({ where: { id } }) : null
  if (!found) throw new Error('Gasto que se repite no encontrado')
  return found
}
export async function toggleRecurring(db, id) {
  const found = await findRecurring(db, id)
  return db.recurringExpense.update({ where: { id }, data: { active: !found.active } })
}
/** Este periodo no hubo factura. */
export async function skipRecurring(db, id) {
  const found = await findRecurring(db, id)
  return db.recurringExpense.update({ where: { id }, data: { nextDate: nextDate(found) } })
}
/** Los gastos ya registrados se conservan. */
export async function removeRecurring(db, id) {
  await findRecurring(db, id)
  return db.recurringExpense.delete({ where: { id } })
}
