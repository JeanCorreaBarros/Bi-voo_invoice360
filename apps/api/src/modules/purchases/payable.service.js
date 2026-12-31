import crypto from 'node:crypto'
import { causePurchasePayment } from '../../lib/accountingHooks.js'
import { toBusinessDay, toEntryDate } from '../../lib/dates.js'
import { round2, voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { documentKey } from '../exogena/parties.js'
import { LIVE, paidOf, payableOf, supportPayableOf } from './balance.js'

// Todo lo que la empresa le debe a sus proveedores: compras, gastos y
// documentos soporte a crédito. Un saldo negativo es plata a favor.

const METHODS = ['CASH', 'TRANSFER', 'CARD', 'NEQUI', 'DAVIPLATA', 'OTHER']
const CENT = 0.01
const money = (value) => `$${Number(value).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const dayOf = (date) => (date ? toBusinessDay(date.toISOString()) : null)
const partyKey = (doc) => documentKey(doc.supplierNit) || `nombre:${doc.supplierName.trim().toLowerCase()}`

const paymentSelect = {
  where: LIVE, orderBy: { createdAt: 'desc' },
  select: { id: true, kind: true, amount: true, method: true, reference: true, batchId: true, createdAt: true, voidedAt: true, user: { select: { name: true } }, bankAccount: { select: { bankName: true, accountNumber: true } } }
}
const purchaseSelect = { id: true, kind: true, supplierName: true, supplierNit: true, invoiceNumber: true, date: true, dueDate: true, total: true, withheld: true, credited: true, status: true, payments: paymentSelect }
const supportSelect = {
  id: true, supplierId: true, supplierName: true, supplierNit: true, prefix: true, number: true, date: true, dueDate: true, total: true, withheld: true, status: true, isCredit: true, purchaseId: true,
  adjustments: { where: { status: 'ACTIVE' }, select: { total: true, retefuente: true, reteica: true, reteiva: true } }, payments: paymentSelect
}
// El que respalda una compra se paga en ella; el de contado ya está pagado.
const SUPPORT_OWED = { status: { not: 'CANCELLED' }, isCredit: true, purchaseId: null }

const viewPayment = (p) => ({ ...p, amount: Number(p.amount), day: dayOf(p.createdAt), user: p.user?.name ?? null, bankAccount: p.bankAccount && `${p.bankAccount.bankName} ${p.bankAccount.accountNumber}` })
const viewPurchase = (p) => ({
  type: 'PURCHASE', id: p.id, kind: p.kind, code: p.invoiceNumber || `${p.kind === 'EXPENSE' ? 'Gasto' : 'Compra'} ${p.id}`, supplierName: p.supplierName, supplierNit: p.supplierNit,
  day: dayOf(p.date), dueDay: dayOf(p.dueDate), total: Number(p.total), withheld: Number(p.withheld), credited: Number(p.credited),
  paid: paidOf(p.payments), balance: round2(payableOf(p) - paidOf(p.payments)), payments: p.payments.map(viewPayment)
})
const viewSupport = (d) => ({
  type: 'SUPPORT', id: d.id, kind: 'SUPPORT', code: d.number ? `${d.prefix}-${d.number}` : `Documento soporte ${d.id}`, supplierName: d.supplierName, supplierNit: d.supplierNit,
  day: dayOf(d.date), dueDay: dayOf(d.dueDate), total: d.total, withheld: d.withheld, credited: round2(d.total - d.withheld - supportPayableOf(d)),
  paid: paidOf(d.payments), balance: round2(supportPayableOf(d) - paidOf(d.payments)), payments: d.payments.map(viewPayment)
})

/** `status`: open (se debe), favor (nos deben) o all. */
export async function listPayables(db, { status = 'open', search = '' } = {}) {
  const [purchases, supports, banks] = await Promise.all([
    db.purchase.findMany({ where: { status: { not: 'CANCELLED' } }, select: purchaseSelect }),
    db.supportDocument.findMany({ where: SUPPORT_OWED, select: supportSelect }),
    db.bankAccount.findMany({ where: { active: true }, select: { id: true, bankName: true, accountNumber: true }, orderBy: { bankName: 'asc' } })
  ])
  const today = toBusinessDay()
  const plain = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const term = plain(search).trim()
  const all = [...purchases.map(viewPurchase), ...supports.map(viewSupport)].map((d) => ({
    ...d, key: partyKey(d), daysLate: d.dueDay && d.dueDay < today && d.balance >= CENT ? Math.round((Date.parse(today) - Date.parse(d.dueDay)) / 864e5) : 0
  }))
  const owed = all.filter((d) => d.balance >= CENT)
  const favor = all.filter((d) => d.balance <= -CENT)
  const sum = (list) => round2(list.reduce((total, d) => total + d.balance, 0))
  const soon = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10)
  const documents = (status === 'favor' ? favor : status === 'all' ? all : owed)
    .filter((d) => !term || [d.supplierName, d.supplierNit, d.code].some((text) => plain(text).includes(term)))
  // Lo más urgente primero; lo que no tiene vencimiento, por su fecha.
  documents.sort((a, b) => (status === 'all' ? b.day.localeCompare(a.day) || b.id - a.id : (a.dueDay ?? a.day).localeCompare(b.dueDay ?? b.day) || a.id - b.id))
  return {
    documents, banks: banks.map((b) => ({ id: b.id, name: `${b.bankName} ${b.accountNumber}` })),
    totals: { owed: sum(owed), late: sum(owed.filter((d) => d.daysLate > 0)), soon: sum(owed.filter((d) => d.dueDay && d.dueDay >= today && d.dueDay <= soon)), favor: Math.abs(sum(favor)) }
  }
}

/** Bloquea el documento: no se puede pagar y anular (o pagar dos veces) a la vez. */
async function lock(tx, { type, id: rawId }) {
  const id = Number(rawId)
  if (!Number.isInteger(id) || !['PURCHASE', 'SUPPORT'].includes(type)) throw new Error('Una de las facturas no existe')
  if (type === 'PURCHASE') {
    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id} FOR UPDATE`
    const purchase = await tx.purchase.findUnique({ where: { id }, select: purchaseSelect })
    if (!purchase) throw new Error('Compra no existe')
    if (purchase.status === 'CANCELLED') throw new Error('Compra cancelada')
    return { ...viewPurchase(purchase), owner: { purchaseId: id } }
  }
  await tx.$queryRaw`SELECT id FROM "SupportDocument" WHERE id = ${id} FOR UPDATE`
  const doc = await tx.supportDocument.findUnique({ where: { id }, select: supportSelect })
  if (!doc) throw new Error('Documento soporte no encontrado')
  if (doc.status === 'CANCELLED') throw new Error('El documento soporte está anulado')
  if (doc.purchaseId) throw new Error('Ese documento soporte se paga en su compra')
  if (!doc.isCredit) throw new Error('Ese documento soporte fue de contado')
  return { ...viewSupport(doc), owner: { supportDocumentId: id }, support: { supplierId: doc.supplierId } }
}

// Siempre en el mismo orden, para que dos personas no se bloqueen entre sí.
async function lockAll(tx, items) {
  const keys = items.map((i) => `${i.type} ${i.id}`)
  if (new Set(keys).size !== keys.length) throw new Error('Cada factura va una sola vez')
  const documents = new Map()
  for (const item of [...items].sort((a, b) => String(a.type).localeCompare(String(b.type)) || Number(a.id) - Number(b.id))) documents.set(`${item.type} ${item.id}`, await lock(tx, item))
  return items.map((item) => ({ ...documents.get(`${item.type} ${item.id}`), amount: Number(item.amount) }))
}

function assertPayable(documents, action = 'El pago') {
  for (const d of documents) {
    const name = documents.length > 1 ? `${d.code}: ` : ''
    if (!Number.isFinite(d.amount) || round2(d.amount) <= 0) throw new Error(`${name}escribe un monto mayor que cero`.replace(/^e/, 'E'))
    d.amount = round2(d.amount)
    if (d.amount > d.balance + CENT) throw new Error(`${name}${action} (${money(d.amount)}) supera el saldo pendiente (${money(Math.max(0, d.balance))})`)
  }
}

async function readMoney(tx, { method, reference, bankAccountId, date }) {
  if (!METHODS.includes(method)) throw new Error('Elige el método de pago')
  const text = String(reference ?? '').trim()
  if (text.length > 120) throw new Error('La referencia no puede pasar de 120 letras')
  const day = toBusinessDay(date || undefined)
  if (day > toBusinessDay()) throw new Error('La fecha del pago no puede ser futura')
  if (day < '2000-01-01') throw new Error('Revisa el año de la fecha del pago')
  const bank = method !== 'CASH' && bankAccountId ? await tx.bankAccount.findUnique({ where: { id: String(bankAccountId) } }) : null
  if (method !== 'CASH' && bankAccountId && !bank) throw new Error('Esa cuenta de banco ya no existe')
  return { data: { method, reference: text || null, bankAccountId: bank?.id ?? null, createdAt: day === toBusinessDay() ? new Date() : toEntryDate(day) }, bank }
}

/** Un pago que cubre una o varias facturas, dentro de una transacción ya abierta. */
export async function payInTx(tx, body, userId) {
  const items = body.items ?? []
  if (!items.length) throw new Error('Elige al menos una factura para pagar')
  if (items.length > 200) throw new Error('Un pago puede cubrir hasta 200 facturas')
  const { data, bank } = await readMoney(tx, body)
  const documents = await lockAll(tx, items)
  assertPayable(documents)
  const latest = documents.map((d) => d.day).sort().at(-1)
  if (dayOf(data.createdAt) < latest) throw new Error('El pago no puede ser anterior a la factura. Si fue un anticipo, regístralo con la fecha de la factura')

  const batchId = crypto.randomUUID()
  const payments = []
  for (const d of documents) payments.push(await tx.purchasePayment.create({ data: { ...d.owner, ...data, amount: d.amount, batchId, createdBy: userId || null } }))
  await causePurchasePayment(tx, { purchasePaymentId: batchId, date: data.createdAt, userId, documents, method: data.method, bankLedgerAccountId: bank?.accountId })
  return { batchId, payments, total: round2(documents.reduce((sum, d) => sum + d.amount, 0)) }
}
export const pay = (db, body, userId) => db.$transaction((tx) => payInTx(tx, body, userId), { timeout: 20000 })

/** Usa la plata a favor de una factura para pagar otras del mismo proveedor. No se mueve dinero. */
export function applyCredit(db, body, userId) {
  return db.$transaction(async (tx) => {
    if (!body.items?.length) throw new Error('Elige la factura que se paga con el saldo a favor')
    const [source, ...documents] = await lockAll(tx, [{ ...body.from, amount: 0 }, ...body.items])
    if (source.balance > -CENT) throw new Error('Esa factura no tiene saldo a favor')
    if (documents.some((d) => partyKey(d) !== partyKey(source))) throw new Error('El saldo a favor solo sirve para facturas del mismo proveedor')
    assertPayable(documents, 'El valor')
    const total = round2(documents.reduce((sum, d) => sum + d.amount, 0))
    if (total > -source.balance + CENT) throw new Error(`Solo hay ${money(-source.balance)} a favor`)
    const batchId = crypto.randomUUID()
    const base = { kind: 'CREDIT', method: 'OTHER', batchId, createdBy: userId || null }
    await tx.purchasePayment.create({ data: { ...base, ...source.owner, amount: -total, reference: `Se usó en ${documents.map((d) => d.code).join(', ')}`.slice(0, 120) } })
    for (const d of documents) await tx.purchasePayment.create({ data: { ...base, ...d.owner, amount: d.amount, reference: `Saldo a favor de ${source.code}`.slice(0, 120) } })
    // Entre facturas normales no hay nada que contabilizar: la cuenta y el
    // proveedor son los mismos. Un documento soporte sí lleva su tercero aparte.
    const all = [{ ...source, amount: -total }, ...documents]
    if (all.some((d) => d.support) && all.some((d) => !d.support)) await causePurchasePayment(tx, { purchasePaymentId: batchId, date: new Date(), userId, documents: all, method: 'OTHER' })
    return { batchId, total }
  }, { timeout: 20000 })
}

/** El proveedor devolvió la plata a favor. */
export function refund(db, body, userId) {
  return db.$transaction(async (tx) => {
    const { data, bank } = await readMoney(tx, body)
    const [document] = await lockAll(tx, [body])
    if (document.balance > -CENT) throw new Error('Esa factura no tiene saldo a favor')
    const amount = round2(document.amount)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Escribe un monto mayor que cero')
    if (amount > -document.balance + CENT) throw new Error(`Solo hay ${money(-document.balance)} a favor`)
    const batchId = crypto.randomUUID()
    await tx.purchasePayment.create({ data: { ...document.owner, ...data, kind: 'REFUND', amount: -amount, batchId, createdBy: userId || null } })
    await causePurchasePayment(tx, { purchasePaymentId: batchId, date: data.createdAt, userId, documents: [{ ...document, amount: -amount }], method: data.method, bankLedgerAccountId: bank?.accountId })
    return { batchId, total: amount }
  }, { timeout: 20000 })
}

/** Anula un pago con todas las facturas que cubrió y su comprobante. */
export function voidPayment(db, id, userId) {
  return db.$transaction(async (tx) => {
    const payment = await tx.purchasePayment.findUnique({ where: { id: String(id) } })
    if (!payment) throw new Error('Pago no encontrado')
    const where = payment.batchId ? { batchId: payment.batchId } : { id: payment.id }
    const { count } = await tx.purchasePayment.updateMany({ where: { ...where, ...LIVE }, data: { voidedAt: new Date(), voidedBy: userId || null } })
    if (!count) throw new Error('El pago ya está anulado')
    await voidEntriesOfDocument(tx, { source: 'PURCHASE_PAYMENT', sourceId: payment.batchId ?? payment.id })
    return { id: payment.id, count }
  }, { timeout: 20000 })
}
