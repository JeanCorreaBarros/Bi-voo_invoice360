import { toBusinessDay } from '../../lib/dates.js'
import { parseQuantity } from '../../lib/quantity.js'
import { lineTax, taxOf } from '../../lib/tax.js'
import { round2 } from '../accounting/journalEntry.service.js'

// Orden de compra: lo que se le pide al proveedor. No mueve inventario ni
// contabilidad; eso lo hace la compra con la que se recibe, completa o por partes.

const dateOnly = (day) => new Date(`${day}T00:00:00.000Z`)
const dayOf = (date) => date?.toISOString().slice(0, 10) ?? null
export const codeOf = (order) => `OC-${order.number}`

const include = {
  supplier: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, nit: true } },
  lines: { include: { product: { select: { name: true, sku: true, unit: true } }, received: { where: { purchase: { status: { not: 'CANCELLED' } } }, select: { quantity: true } } }, orderBy: { id: 'asc' } },
  purchases: { select: { id: true, invoiceNumber: true, date: true, total: true, status: true }, orderBy: { id: 'asc' } }
}

function present(order, users = new Map()) {
  const lines = order.lines.map(({ received, ...l }) => {
    const quantity = Number(l.quantity)
    const got = round2(received.reduce((sum, r) => sum + Number(r.quantity), 0))
    return { ...l, name: l.product.name, sku: l.product.sku, quantity, cost: Number(l.cost), tax: Number(l.tax), total: Number(l.total), received: got, pending: Math.max(0, round2(quantity - got)) }
  })
  const progress = lines.every((l) => l.pending === 0) ? 'DONE' : lines.some((l) => l.received > 0) ? 'PARTIAL' : 'NONE'
  const today = toBusinessDay()
  const expectedDay = dayOf(order.expectedDate)
  return {
    ...order, lines, code: codeOf(order), day: dayOf(order.date), expectedDay, progress,
    subtotal: Number(order.subtotal), tax: Number(order.tax), consumptionTax: Number(order.consumptionTax), total: Number(order.total),
    purchases: order.purchases.map((p) => ({ ...p, total: Number(p.total), day: toBusinessDay(p.date.toISOString()) })),
    isLate: order.status === 'OPEN' && progress !== 'DONE' && Boolean(expectedDay) && expectedDay < today,
    user: users.get(order.userId) ?? null
  }
}
const usersOf = async (db, orders) =>
  new Map((await db.user.findMany({ where: { id: { in: orders.map((o) => o.userId).filter(Boolean) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))

async function load(db, id) {
  const order = Number.isInteger(id) ? await db.purchaseOrder.findUnique({ where: { id }, include }) : null
  if (!order) throw new Error('Orden de compra no encontrada')
  return order
}
export async function getOrder(db, id) {
  const order = await load(db, id)
  return present(order, await usersOf(db, [order]))
}

export async function listOrders(db, { search } = {}) {
  const term = String(search ?? '').trim()
  const contains = { contains: term, mode: 'insensitive' }
  const number = Number(term.replace(/^oc-?/i, ''))
  const where = term ? { OR: [{ supplierName: contains }, { supplierNit: contains }, { lines: { some: { description: contains } } }, ...(Number.isInteger(number) && number > 0 && number < 2 ** 31 ? [{ number }] : [])] } : {}
  const orders = await db.purchaseOrder.findMany({ where, include, orderBy: { id: 'desc' }, take: 500 })
  const users = await usersOf(db, orders)
  return orders.map((o) => present(o, users))
}

async function readOrder(tx, body) {
  const supplier = body.supplierId ? await tx.supplier.findUnique({ where: { id: String(body.supplierId) } }) : null
  if (!supplier) throw new Error('Elige el proveedor')
  const day = toBusinessDay(body.date || undefined)
  if (day > toBusinessDay()) throw new Error('La fecha de la orden no puede ser futura')
  const expected = body.expectedDate ? toBusinessDay(body.expectedDate) : null
  if (expected && expected < day) throw new Error('La entrega no puede ser antes de la fecha de la orden')
  const note = String(body.note ?? '').trim()
  if (note.length > 1000) throw new Error('La nota no puede pasar de 1000 letras')
  if (!body.items?.length) throw new Error('Agrega al menos un producto')
  if (body.items.length > 300) throw new Error('Una orden no puede llevar más de 300 productos')
  const products = new Map((await tx.product.findMany({ where: { id: { in: body.items.map((i) => String(i.productId)) } } })).map((p) => [p.id, p]))
  const lines = body.items.map((item) => {
    const product = products.get(String(item.productId))
    if (!product) throw new Error('Uno de los productos ya no existe')
    if (product.type === 'SERVICE') throw new Error(`«${product.name}» es un servicio: regístralo en Gastos cuando llegue la factura`)
    const quantity = parseQuantity(item.quantity, { product })
    const cost = round2(Number(item.cost))
    if (!Number.isFinite(cost) || cost < 0) throw new Error(`El costo de "${product.name}" no es válido`)
    const { taxKind, taxPercent } = taxOf(product, { taxKind: item.taxKind, taxPercent: item.taxPercent })
    const total = round2(quantity * cost)
    return { productId: product.id, description: product.name, quantity, cost, taxKind, taxPercent, tax: lineTax(total, taxPercent), total }
  })
  // Lo recibido se cuenta por producto.
  if (new Set(lines.map((l) => l.productId)).size !== lines.length) throw new Error('Un producto está dos veces: déjalo en un solo renglón')
  const sum = (list, key) => round2(list.reduce((total, l) => total + l[key], 0))
  const subtotal = sum(lines, 'total')
  const tax = sum(lines, 'tax')
  return {
    lines, data: {
      supplierId: supplier.id, supplierName: supplier.name, supplierNit: supplier.nit, date: dateOnly(day), expectedDate: expected && dateOnly(expected), note: note || null,
      subtotal, tax, consumptionTax: sum(lines.filter((l) => l.taxKind === 'INC'), 'tax'), total: round2(subtotal + tax)
    }
  }
}

export async function createOrder(db, body, userId) {
  const id = await db.$transaction(async (tx) => {
    const { data, lines } = await readOrder(tx, body)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('purchase-order-number'))`
    const last = await tx.purchaseOrder.findFirst({ orderBy: { number: 'desc' }, select: { number: true } })
    return (await tx.purchaseOrder.create({ data: { ...data, number: (last?.number ?? 0) + 1, userId, lines: { create: lines } } })).id
  }, { timeout: 20000 })
  return getOrder(db, id)
}

async function lock(tx, id) {
  if (!Number.isInteger(id)) throw new Error('Orden de compra no encontrada')
  await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id} FOR UPDATE`
  const order = present(await load(tx, id))
  if (order.status === 'CANCELLED') throw new Error('La orden está anulada')
  return order
}

export async function updateOrder(db, id, body) {
  await db.$transaction(async (tx) => {
    const order = await lock(tx, id)
    if (order.status !== 'OPEN') throw new Error('La orden está cerrada: ábrela de nuevo para cambiarla')
    if (order.progress !== 'NONE') throw new Error('Ya se recibió parte de esta orden: no se puede cambiar. Ciérrala y haz otra')
    const { data, lines } = await readOrder(tx, body)
    await tx.purchaseOrder.update({ where: { id }, data: { ...data, lines: { deleteMany: {}, create: lines } } })
  }, { timeout: 20000 })
  return getOrder(db, id)
}

/** CLOSED: lo que falta ya no llega. OPEN: se vuelve a esperar. CANCELLED: no se va a pedir. */
export async function setOrderStatus(db, id, status) {
  if (!['OPEN', 'CLOSED', 'CANCELLED'].includes(status)) throw new Error('Ese estado no existe')
  await db.$transaction(async (tx) => {
    const order = await lock(tx, id)
    if (status === 'CANCELLED' && order.progress !== 'NONE') throw new Error('Ya se recibió parte de esta orden: ciérrala en vez de anularla')
    if (order.status === status) throw new Error(status === 'OPEN' ? 'La orden ya está abierta' : 'La orden ya está cerrada')
    await tx.purchaseOrder.update({ where: { id }, data: { status } })
  })
  return getOrder(db, id)
}

/** Con la forma que entiende el PDF de los documentos de venta. */
export const printable = (order) => ({
  status: order.status, code: order.code, date: order.date, note: order.note, subtotal: order.subtotal, discount: 0, total: order.total,
  customerName: order.supplierName, customerNit: order.supplierNit, customerPhone: order.supplier?.phone, customerAddress: [order.supplier?.address, order.supplier?.city].filter(Boolean).join(', '), customerEmail: order.supplier?.email,
  lines: order.lines.map((l) => ({ name: l.name, description: l.sku && `Código ${l.sku}`, quantity: l.quantity, price: l.cost, discount: 0, taxKind: l.taxKind, taxPercent: l.taxPercent, tax: l.tax, total: l.total }))
})
