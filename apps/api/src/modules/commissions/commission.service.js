import ExcelJS from 'exceljs'
import { toBusinessDay } from '../../lib/dates.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { fullName } from '../payroll/common.js'
import { removeNovelty, saveNovelty } from '../payroll/novelty.service.js'

// Comisiones de los vendedores. La base va sin impuestos ni descuentos y le
// resta las devoluciones. Se calcula siempre desde las facturas: al cerrar un
// mes queda la foto de lo que se debe, y si después hay una devolución o se
// anula una factura de ese mes, la diferencia sale sola en el siguiente cierre.

const BASES = ['SOLD', 'COLLECTED']
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const monthName = (month) => `${MONTHS[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`
const n = (value) => Number(value ?? 0)
const dayOf = (date) => toBusinessDay(date.toISOString())
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0)

function readMonth(value) {
  const month = String(value ?? '')
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Elige el mes')
  return month
}

/* ───────────── Cálculo ───────────── */

/** La venta es del vendedor de la factura; en caja, si no se eligió, de quien cobró. */
const sellerOf = (invoice) => invoice.sellerId ?? (invoice.posSessionId ? invoice.userId : null)

function loadInvoices(db, userIds) {
  return db.invoice.findMany({
    where: {
      status: { notIn: ['CANCELLED', 'DRAFT'] }, openingBalanceId: null,
      OR: [{ sellerId: { in: userIds } }, { sellerId: null, posSessionId: { not: null }, userId: { in: userIds } }]
    },
    orderBy: { id: 'asc' },
    select: {
      id: true, orderPrefix: true, orderId: true, orderReceiverName: true, orderDate: true, sellerId: true, posSessionId: true, userId: true,
      orderTotalAfterTax: true, orderTotalTax: true, orderTotalDesc: true, orderTotalAmountDue: true,
      payments: { select: { amount: true, createdAt: true } },
      creditNotes: { select: { amount: true, tax: true, createdAt: true } },
      debitNotes: { select: { amount: true, tax: true, createdAt: true } }
    }
  })
}

/** Lo que aporta una factura en cada mes, `{ '2026-12': 1000 }`, según lo vendido o lo recaudado. */
export function monthlyBase(invoice, basis) {
  const gross = n(invoice.orderTotalAfterTax) - n(invoice.orderTotalDesc)
  const net = gross - n(invoice.orderTotalTax)
  // Las notas antiguas no guardaron su impuesto: llevan la proporción de la factura.
  const netOf = (note) => n(note.amount) - (note.tax === null ? n(note.amount) * (gross > 0 ? n(invoice.orderTotalTax) / gross : 0) : n(note.tax))
  const events = [
    { month: dayOf(invoice.orderDate).slice(0, 7), net, total: gross, paid: 0 },
    ...invoice.creditNotes.map((c) => ({ month: dayOf(c.createdAt).slice(0, 7), net: -netOf(c), total: -n(c.amount), paid: 0 })),
    ...invoice.debitNotes.map((d) => ({ month: dayOf(d.createdAt).slice(0, 7), net: netOf(d), total: n(d.amount), paid: 0 })),
    ...invoice.payments.map((p) => ({ month: dayOf(p.createdAt).slice(0, 7), net: 0, total: 0, paid: n(p.amount) }))
  ].sort((a, b) => a.month.localeCompare(b.month))

  // Con retención el cliente paga menos que el total, y aun así la factura queda paga.
  const finalTotal = sum(events, (e) => e.total)
  const payable = finalTotal > 0.01 ? n(invoice.orderTotalAmountDue ?? finalTotal) / finalTotal : 1

  const result = {}
  const so = { net: 0, total: 0, paid: 0 }
  let before = 0
  for (const event of events) {
    so.net += event.net; so.total += event.total; so.paid += event.paid
    const due = so.total * payable
    const now = basis === 'SOLD' ? so.net : so.net * (due > 0.01 ? Math.min(1, so.paid / due) : 1)
    result[event.month] = (result[event.month] ?? 0) + now - before
    before = now
  }
  return result
}

const baseIn = (invoices, basis, month) => round2(sum(invoices, (i) => monthlyBase(i, basis)[month] ?? 0))
const commissionOn = (base, percent) => round2(base * n(percent) / 100)

/** Lo que falta o sobra de los otros meses ya cerrados, con las reglas con que se cerraron. */
function adjustmentFor(invoices, settled) {
  const should = sum(settled, (s) => commissionOn(baseIn(invoices, s.basis, s.month), s.percent))
  const paid = sum(settled, (s) => Math.max(0, n(s.total)))
  return round2(should - paid)
}

function calculate(invoices, rule, month, settled) {
  const base = baseIn(invoices, rule.basis, month)
  const amount = commissionOn(base, rule.percent)
  const adjustment = adjustmentFor(invoices, settled.filter((s) => s.month !== month))
  return { base, amount, adjustment, total: round2(amount + adjustment) }
}

const viewSettlement = (s, alive) => ({ id: s.id, createdBy: s.createdBy, createdAt: s.createdAt, paidNote: s.paidNote, inPayroll: Boolean(s.noveltyId && alive.has(s.noveltyId)) })
/** Las novedades que alguien borró desde Nómina dejan la comisión otra vez por pagar. */
async function aliveNovelties(db, settlements) {
  const ids = settlements.map((s) => s.noveltyId).filter(Boolean)
  return new Set(ids.length ? (await db.payrollNovelty.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((v) => v.id) : [])
}

/* ───────────── Consulta ───────────── */

export async function getMonth(db, value) {
  const month = readMonth(value)
  const [rules, settlements, users] = await Promise.all([
    db.sellerCommission.findMany({ include: { payrollEmployee: true } }),
    db.commissionSettlement.findMany({ orderBy: { month: 'asc' } }),
    db.user.findMany({ select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } })
  ])
  const thisMonth = new Map(settlements.filter((s) => s.month === month).map((s) => [s.userId, s]))
  const byUser = new Map(rules.map((r) => [r.userId, r]))
  const ids = users.map((u) => u.id).filter((id) => byUser.get(id)?.active || thisMonth.has(id))
  const invoices = ids.length ? await loadInvoices(db, ids) : []
  const alive = await aliveNovelties(db, [...thisMonth.values()])

  const rows = users.filter((u) => ids.includes(u.id)).map((user) => {
    const settled = thisMonth.get(user.id)
    const rule = byUser.get(user.id)
    const own = invoices.filter((i) => sellerOf(i) === user.id)
    const figures = settled
      ? { base: n(settled.base), amount: n(settled.amount), adjustment: n(settled.adjustment), total: n(settled.total) }
      : calculate(own, rule, month, settlements.filter((s) => s.userId === user.id))
    return {
      userId: user.id, name: user.name, basis: (settled ?? rule).basis, percent: n((settled ?? rule).percent), ...figures,
      employee: rule?.payrollEmployee ? fullName(rule.payrollEmployee) : null,
      settlement: settled ? viewSettlement(settled, alive) : null
    }
  })
  return {
    month, finished: month < toBusinessDay().slice(0, 7), rows,
    total: round2(sum(rows, (r) => Math.max(0, r.total)))
  }
}

/** Factura por factura: de dónde sale la base del mes. */
export async function getDetail(db, userId, value) {
  const month = readMonth(value)
  const [rule, settled] = await Promise.all([
    db.sellerCommission.findUnique({ where: { userId } }),
    db.commissionSettlement.findUnique({ where: { userId_month: { userId, month } } })
  ])
  const { basis, percent } = settled ?? rule ?? {}
  if (!basis) throw new Error('Esa persona no tiene comisión')
  return (await loadInvoices(db, [userId])).filter((i) => sellerOf(i) === userId)
    .map((i) => ({ invoiceId: i.id, code: `${i.orderPrefix}-${i.orderId}`, customer: i.orderReceiverName, day: dayOf(i.orderDate), base: round2(monthlyBase(i, basis)[month] ?? 0) }))
    .filter((i) => i.base !== 0)
    .map((i) => ({ ...i, amount: commissionOn(i.base, percent) }))
    .reverse()
}

export async function getOptions(db, withPayroll) {
  const [users, rules, employees] = await Promise.all([
    db.user.findMany({ select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
    db.sellerCommission.findMany(),
    withPayroll ? db.payrollEmployee.findMany({ where: { contracts: { some: { status: 'ACTIVE' } } }, orderBy: { firstName: 'asc' } }) : []
  ])
  const byUser = new Map(rules.map((r) => [r.userId, r]))
  return {
    sellers: users.filter((u) => u.active || byUser.has(u.id)).map((u) => {
      const r = byUser.get(u.id)
      return { userId: u.id, name: u.name, rule: r ? { basis: r.basis, percent: n(r.percent), active: r.active, payrollEmployeeId: r.payrollEmployeeId } : null }
    }),
    employees: employees.map((e) => ({ id: e.id, name: fullName(e), document: e.document }))
  }
}

/* ───────────── Cambios ───────────── */

export async function saveRule(db, userId, body) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true } })
  if (!user) throw new Error('Elige el vendedor')
  if (!BASES.includes(body.basis)) throw new Error('Elige si gana por lo que vende o por lo que se recauda')
  const percent = Number(String(body.percent ?? '').trim().replace(',', '.') || NaN)
  if (!(percent > 0) || percent > 100) throw new Error('El porcentaje va de 0,01 a 100')
  const data = { basis: body.basis, percent: round2(percent), active: body.active !== false }
  // Quien no ve Nómina no manda ese campo: se conserva el que estaba.
  if (body.payrollEmployeeId !== undefined) {
    data.payrollEmployeeId = body.payrollEmployeeId ? Number(body.payrollEmployeeId) || 0 : null
    if (data.payrollEmployeeId !== null && !await db.payrollEmployee.findUnique({ where: { id: data.payrollEmployeeId } })) throw new Error('Ese empleado ya no existe')
  }
  await db.sellerCommission.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  return { id: userId, name: user.name, ...data }
}

const lock = (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('commissions'))`

export async function settle(db, body, authorId) {
  const month = readMonth(body.month)
  const userId = String(body.userId ?? '')
  if (month >= toBusinessDay().slice(0, 7)) throw new Error(`Espera a que termine ${monthName(month)}: todavía puede haber ventas o devoluciones`)
  const author = await db.user.findUnique({ where: { id: authorId }, select: { name: true } })
  return db.$transaction(async (tx) => {
    await lock(tx)
    const rule = await tx.sellerCommission.findUnique({ where: { userId }, include: { user: { select: { name: true } } } })
    if (!rule?.active) throw new Error('Esa persona no tiene comisión activa')
    const settled = await tx.commissionSettlement.findMany({ where: { userId } })
    if (settled.some((s) => s.month === month)) throw new Error(`${monthName(month)} ya está cerrado para ${rule.user.name}`)
    if (settled.some((s) => s.month > month)) throw new Error(`Ya cerraste un mes después de ${monthName(month)}. Reábrelo primero`)
    const invoices = (await loadInvoices(tx, [userId])).filter((i) => sellerOf(i) === userId)
    const figures = calculate(invoices, rule, month, settled)
    const row = await tx.commissionSettlement.create({
      data: { userId, month, basis: rule.basis, percent: rule.percent, ...figures, createdBy: author?.name?.slice(0, 120) ?? null }
    })
    return { id: row.id, name: rule.user.name, month, total: figures.total }
  }, { timeout: 60000 })
}

async function findSettlement(db, id) {
  const row = await db.commissionSettlement.findUnique({ where: { id: Number(id) || 0 }, include: { user: { select: { name: true } } } })
  if (!row) throw new Error('Ese cierre ya no existe')
  return row
}
const isInPayroll = async (db, row) => (await aliveNovelties(db, [row])).size > 0
const summary = (row) => ({ id: row.id, name: row.user.name, month: row.month, total: n(row.total) })

export async function reopen(db, id) {
  const row = await findSettlement(db, id)
  if (await db.commissionSettlement.count({ where: { userId: row.userId, month: { gt: row.month } } })) throw new Error(`Reabre primero los meses que cerraste después de ${monthName(row.month)}`)
  if (row.paidNote) throw new Error('Esa comisión está marcada como pagada. Quita la marca primero')
  // Si la nómina ya se aprobó, Nómina no deja borrar la novedad y el cierre se queda.
  if (await isInPayroll(db, row)) await removeNovelty(db, row.noveltyId)
  await db.commissionSettlement.delete({ where: { id: row.id } })
  return summary(row)
}

/** Deja la comisión como novedad: entra sola en la nómina de esa fecha. */
export async function sendToPayroll(db, id, body, userId) {
  const row = await findSettlement(db, id)
  if (n(row.total) <= 0) throw new Error('Ese mes no dejó comisión por pagar')
  if (row.paidNote) throw new Error('Esa comisión ya está marcada como pagada')
  if (await isInPayroll(db, row)) throw new Error('Esa comisión ya está en Nómina')
  const rule = await db.sellerCommission.findUnique({ where: { userId: row.userId } })
  if (!rule?.payrollEmployeeId) throw new Error(`Primero indica cuál empleado de Nómina es ${row.user.name}`)
  const contract = await db.payrollContract.findFirst({ where: { employeeId: rule.payrollEmployeeId, status: 'ACTIVE' }, orderBy: { id: 'desc' } })
  if (!contract) throw new Error(`${row.user.name} no tiene un contrato activo en Nómina`)

  // Se aparta antes de crearla: dos clics seguidos no la pagan dos veces.
  const { count } = await db.commissionSettlement.updateMany({ where: { id: row.id, noveltyId: row.noveltyId, paidNote: null }, data: { noveltyId: -1 } })
  if (!count) throw new Error('Alguien la acaba de pasar. Actualiza la página')
  try {
    const novelty = await saveNovelty(db, null, {
      contractId: contract.id, kind: 'COMMISSION', day: body.day || toBusinessDay(), amount: n(row.total), note: `Comisión de ${monthName(row.month)}`
    }, userId)
    await db.commissionSettlement.update({ where: { id: row.id }, data: { noveltyId: novelty.id } })
  } catch (error) {
    await db.commissionSettlement.update({ where: { id: row.id }, data: { noveltyId: row.noveltyId } })
    throw error
  }
  return summary(row)
}

/** Para quien no está en Nómina: se anota cómo se le pagó. Vacío quita la marca. */
export async function markPaid(db, id, body) {
  const row = await findSettlement(db, id)
  const paidNote = String(body.note ?? '').trim().slice(0, 200) || null
  if (paidNote && n(row.total) <= 0) throw new Error('Ese mes no dejó comisión por pagar')
  if (paidNote && await isInPayroll(db, row)) throw new Error('Esa comisión se paga en Nómina')
  await db.commissionSettlement.update({ where: { id: row.id }, data: { paidNote } })
  return { ...summary(row), paidNote }
}

/* ───────────── Excel ───────────── */

export async function buildWorkbook(db, value) {
  const report = await getMonth(db, value)
  const workbook = new ExcelJS.Workbook()
  const money = { numFmt: '#,##0.00' }
  const sheetOf = (name, columns) => {
    const sheet = workbook.addWorksheet(name)
    sheet.columns = columns
    sheet.getRow(1).font = { bold: true }
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    return sheet
  }
  const main = sheetOf('Comisiones', [
    { header: 'Vendedor', key: 'name', width: 32 }, { header: 'Gana por', key: 'basis', width: 16 }, { header: 'Porcentaje', key: 'percent', width: 12 },
    { header: 'Base sin impuestos', key: 'base', width: 20, style: money }, { header: 'Comisión del mes', key: 'amount', width: 18, style: money },
    { header: 'Ajuste de meses anteriores', key: 'adjustment', width: 26, style: money }, { header: 'Total', key: 'total', width: 18, style: money }, { header: 'Estado', key: 'state', width: 24 }
  ])
  const detail = sheetOf('Facturas', [
    { header: 'Vendedor', key: 'name', width: 32 }, { header: 'Factura', key: 'code', width: 16 }, { header: 'Fecha', key: 'day', width: 12 }, { header: 'Cliente', key: 'customer', width: 36 },
    { header: 'Base sin impuestos', key: 'base', width: 20, style: money }, { header: 'Comisión', key: 'amount', width: 18, style: money }
  ])
  for (const row of report.rows) {
    const s = row.settlement
    main.addRow({ ...row, basis: row.basis === 'SOLD' ? 'Lo vendido' : 'Lo recaudado', state: !s ? 'Sin cerrar' : s.inPayroll ? 'En Nómina' : s.paidNote ? `Pagada: ${s.paidNote}` : 'Cerrada, por pagar' })
    for (const invoice of await getDetail(db, row.userId, report.month)) detail.addRow({ ...invoice, name: row.name })
  }
  return workbook
}
