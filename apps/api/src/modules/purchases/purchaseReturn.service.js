import { causePurchaseReturn } from '../../lib/accountingHooks.js'
import { toBusinessDay } from '../../lib/dates.js'
import { parseQuantity } from '../../lib/quantity.js'
import { DEFAULT_TAX, lineTax } from '../../lib/tax.js'
import { withholdingAmounts } from '../../lib/withholdings.js'
import { round2, voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { assertNoSupportDocument, assertStockNotNegative, purchaseDate } from './purchase.service.js'

// Devolución de mercancía o rebaja sobre una compra o gasto. Baja lo que se le
// debe al proveedor; si ya estaba pagado, queda plata a favor.

const CENT = 0.01
const HELD = ['retefuente', 'reteica', 'reteiva']
const sum = (list, key) => round2(list.reduce((total, x) => total + Number(x[key]), 0))
const include = { details: { include: { product: true, returnLines: { where: { return: { status: 'ACTIVE' } } } }, orderBy: { id: 'asc' } }, returns: { where: { status: 'ACTIVE' } } }

/** Lo que queda por devolver de cada renglón. */
function remainingOf(purchase) {
  return purchase.details.map((detail) => {
    const taxPercent = detail.taxPercent ?? DEFAULT_TAX
    const total = Number(detail.total)
    return {
      detail, taxPercent, name: detail.product?.name ?? detail.description,
      quantity: round2(Number(detail.quantity) - sum(detail.returnLines, 'quantity')),
      total: round2(total - sum(detail.returnLines, 'total')), tax: round2(lineTax(total, taxPercent) - sum(detail.returnLines, 'tax'))
    }
  })
}

async function load(tx, id) {
  const purchase = Number.isInteger(id) ? await tx.purchase.findUnique({ where: { id }, include }) : null
  if (!purchase) throw new Error('Compra no existe')
  return purchase
}

/** Lo que muestra el formulario, con las devoluciones que ya tiene. */
export async function returnDraft(db, id) {
  const purchase = await load(db, id)
  const history = await db.purchaseReturn.findMany({ where: { purchaseId: id }, include: { lines: true }, orderBy: { id: 'desc' } })
  const users = await db.user.findMany({ where: { id: { in: history.map((n) => n.userId).filter(Boolean) } }, select: { id: true, name: true } })
  const names = new Map(purchase.details.map((d) => [d.id, d.product?.name ?? d.description]))
  return {
    id, kind: purchase.kind, code: purchase.invoiceNumber, supplierName: purchase.supplierName, retefuente: purchase.retefuente, reteica: purchase.reteica, reteiva: purchase.reteiva,
    lines: remainingOf(purchase).map((r) => ({ detailId: r.detail.id, name: r.name, bought: Number(r.detail.quantity), cost: Number(r.detail.cost), quantity: r.quantity, total: r.total, tax: r.tax, taxKind: r.detail.taxKind, taxPercent: r.taxPercent })),
    returns: history.map((n) => ({
      id: n.id, kind: n.kind, number: n.number, day: toBusinessDay(n.date.toISOString()), reason: n.reason, status: n.status, total: Number(n.total), withheld: round2(HELD.reduce((s, key) => s + Number(n[key]), 0)),
      user: users.find((u) => u.id === n.userId)?.name ?? null, lines: n.lines.map((l) => ({ name: names.get(l.detailId), quantity: Number(l.quantity), total: Number(l.total) }))
    }))
  }
}

function readLines(purchase, body) {
  const remaining = remainingOf(purchase)
  const isReturn = body.kind === 'RETURN'
  const wanted = (body.items ?? []).filter((i) => Number(isReturn ? i.quantity : i.amount) > 0).map((item) => {
    const left = remaining.find((r) => r.detail.id === Number(item.detailId))
    if (!left) throw new Error('Uno de los renglones no es de esta compra')
    let quantity = 0
    let total
    if (isReturn) {
      quantity = parseQuantity(item.quantity, { product: left.detail.product })
      if (quantity > left.quantity) throw new Error(`«${left.name}»: solo quedan ${left.quantity.toLocaleString('es-CO')} por devolver`)
      // Si antes hubo una rebaja, lo último que se devuelve vale lo que quedaba.
      total = quantity === left.quantity ? left.total : Math.min(left.total, round2(quantity * Number(left.detail.cost)))
    } else {
      total = round2(Number(item.amount))
      if (!Number.isFinite(total) || total > left.total + 0.005) throw new Error(`«${left.name}»: solo quedan $${left.total.toLocaleString('es-CO')} por rebajar`)
    }
    return { detail: left.detail, quantity, total, tax: total === left.total ? left.tax : Math.min(left.tax, lineTax(total, left.taxPercent)) }
  })
  if (!wanted.length) throw new Error(isReturn ? 'Escribe cuánto devuelves de al menos un producto' : 'Escribe cuánto te rebajaron en al menos un renglón')
  if (new Set(wanted.map((w) => w.detail.id)).size !== wanted.length) throw new Error('Cada renglón va una sola vez')
  return { wanted, isComplete: sum(remaining, 'total') - sum(wanted, 'total') < CENT }
}

const credit = (note) => round2(Number(note.total) - HELD.reduce((total, key) => total + Number(note[key]), 0))

async function moveStock(tx, purchase, lines, direction, userId, reference) {
  const warehouse = await tx.warehouse.findFirst({ where: { isDefault: true } })
  for (const line of lines) {
    await tx.product.update({ where: { id: line.productId }, data: { stock: { [direction > 0 ? 'increment' : 'decrement']: line.quantity } } })
    await tx.inventoryMovement.create({ data: { productId: line.productId, type: direction > 0 ? 'PURCHASE' : 'ADJUSTMENT', quantity: line.quantity, reference, referenceId: purchase.id, userId, warehouseId: warehouse?.id } })
  }
}

export async function createReturn(db, id, body, userId) {
  if (!['RETURN', 'DISCOUNT'].includes(body.kind)) throw new Error('Elige si es una devolución o una rebaja')
  const reason = String(body.reason ?? '').trim()
  if (!reason) throw new Error('Explica por qué se devuelve o se rebaja')
  if (reason.length > 500) throw new Error('La explicación no puede pasar de 500 letras')
  const number = String(body.number ?? '').trim()
  if (number.length > 40) throw new Error('El número de la nota no puede pasar de 40 letras')

  await db.$transaction(async (tx) => {
    if (!Number.isInteger(id)) throw new Error('Compra no existe')
    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id} FOR UPDATE`
    const purchase = await load(tx, id)
    if (purchase.status === 'CANCELLED') throw new Error('La compra está anulada')
    if (purchase.openingBalanceId) throw new Error('Es un saldo inicial del programa anterior: no tiene productos que devolver')
    if (body.kind === 'RETURN' && purchase.kind === 'EXPENSE') throw new Error('Un gasto no tiene mercancía que devolver: regístralo como rebaja')
    await assertNoSupportDocument(tx, id)
    const { wanted, isComplete } = readLines(purchase, body)
    const date = purchaseDate(body.date)
    if (toBusinessDay(date.toISOString()) < toBusinessDay(purchase.date.toISOString())) throw new Error('La devolución no puede ser anterior a la compra')

    const subtotal = sum(wanted, 'total')
    const tax = sum(wanted, 'tax')
    const consumptionTax = sum(wanted.filter((w) => w.detail.taxKind === 'INC'), 'tax')
    // Lo retenido se deshace en proporción; la última devolución se lleva los centavos.
    const original = withholdingAmounts(purchase, { base: Number(purchase.subtotal), tax: round2(Number(purchase.tax) - Number(purchase.consumptionTax)) })
    const mine = withholdingAmounts(purchase, { base: subtotal, tax: round2(tax - consumptionTax) })
    const held = Object.fromEntries(HELD.map((key) => [key, isComplete ? round2(original[key] - sum(purchase.returns, key)) : mine[key]]))
    const note = await tx.purchaseReturn.create({
      data: { purchaseId: id, kind: body.kind, number: number || null, date, reason, subtotal, tax, consumptionTax, total: round2(subtotal + tax), ...held, userId, lines: { create: wanted.map((w) => ({ detailId: w.detail.id, quantity: w.quantity, total: w.total, tax: w.tax })) } }
    })
    if (body.kind === 'RETURN') {
      await moveStock(tx, purchase, wanted.map((w) => ({ productId: w.detail.productId, quantity: w.quantity })), -1, userId, 'PURCHASE_RETURN')
      await assertStockNotNegative(tx, wanted.map((w) => w.detail.productId))
    }
    await tx.purchase.update({ where: { id }, data: { credited: { increment: credit(note) } } })
    await causePurchaseReturn(tx, { note, lines: wanted, purchase, userId })
  }, { timeout: 20000 })
  return returnDraft(db, id)
}

export async function cancelReturn(db, noteId, userId) {
  const purchaseId = await db.$transaction(async (tx) => {
    const found = Number.isInteger(noteId) ? await tx.purchaseReturn.findUnique({ where: { id: noteId } }) : null
    if (!found) throw new Error('Devolución no encontrada')
    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${found.purchaseId} FOR UPDATE`
    const note = await tx.purchaseReturn.findUnique({ where: { id: noteId }, include: { lines: { include: { detail: true } }, purchase: true } })
    if (note.status === 'CANCELLED') throw new Error('Ya está anulada')
    await tx.purchaseReturn.update({ where: { id: noteId }, data: { status: 'CANCELLED' } })
    if (note.kind === 'RETURN') await moveStock(tx, note.purchase, note.lines.map((l) => ({ productId: l.detail.productId, quantity: Number(l.quantity) })), 1, userId, 'PURCHASE_RETURN_CANCEL')
    await tx.purchase.update({ where: { id: note.purchaseId }, data: { credited: { decrement: credit(note) } } })
    await voidEntriesOfDocument(tx, { source: 'PURCHASE_RETURN', sourceId: noteId })
    return note.purchaseId
  }, { timeout: 20000 })
  return returnDraft(db, purchaseId)
}
