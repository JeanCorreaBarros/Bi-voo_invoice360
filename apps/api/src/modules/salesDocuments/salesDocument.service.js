import { Prisma } from '../../generated/tenant/index.js'
import { toBusinessDay } from '../../lib/dates.js'
import { customerPricing } from '../../lib/priceList.js'
import { parseQuantity, roundQty } from '../../lib/quantity.js'
import { consumeStock, returnDocumentStock } from '../../lib/stockConsumption.js'
import { applyAiu, readAiu } from '../../lib/aiu.js'
import { consumptionOf, lineTax, taxOf } from '../../lib/tax.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { createInvoiceCore } from '../invoices/invoice.service.js'
import { getOrCreateDefaultWarehouse } from '../warehouses/warehouse.service.js'
import { LINE_USAGE, pendingOf, refreshProgress } from './progress.js'

export const TYPES = {
  QUOTE: { prefix: 'COT', name: 'Cotización', the: 'la cotización' },
  PROFORMA: { prefix: 'PRE', name: 'Prefactura', the: 'la prefactura' },
  DELIVERY_NOTE: { prefix: 'REM', name: 'Remisión', the: 'la remisión' }
}
const NEXT = { QUOTE: ['PROFORMA', 'DELIVERY_NOTE'], PROFORMA: ['DELIVERY_NOTE'], DELIVERY_NOTE: [] }

// Los plazos que maneja la factura y el código que guarda para cada uno.
export const PAYMENT_FORMS = { 0: 1, 5: 6, 10: 7, 15: 5, 30: 2, 60: 3, 90: 4 }

const day = (value) => new Date(`${toBusinessDay(value)}T00:00:00.000Z`)
const text = (value, max = 2000) => String(value ?? '').trim().slice(0, max)
export const codeOf = (doc) => `${TYPES[doc.type].prefix}-${doc.number}`

function money(value, label) {
  const n = Number(value === '' || value === null || value === undefined ? 0 : value)
  if (!Number.isFinite(n) || n < 0 || n > 999999999999) throw new Error(`${label} no es un valor válido`)
  return round2(n)
}

export function termDays(value) {
  const days = Number(value || 0)
  if (!(days in PAYMENT_FORMS)) throw new Error('Elige una forma de pago de la lista')
  return days
}

// "Por facturar", "Vencida"...: lo que ve la persona sale de estado + avance.
export function stateOf(doc) {
  if (doc.status === 'CANCELLED') return 'CANCELLED'
  if (doc.status === 'REJECTED') return 'REJECTED'
  if (doc.progress !== 'NONE') return doc.progress
  if (isExpired(doc)) return 'EXPIRED'
  return doc.status
}
const isExpired = (doc) => doc.type === 'QUOTE' && doc.status === 'OPEN' && doc.progress === 'NONE'
  && !!doc.validUntil && toBusinessDay(doc.validUntil.toISOString()) < toBusinessDay()

// ---------- Lectura ----------

const LINES = {
  orderBy: { id: 'asc' },
  include: { product: { select: { id: true, name: true, sku: true, type: true, allowsDecimals: true, stock: true, active: true, aiuConcept: true, taxKind: true, taxPercent: true } }, ...LINE_USAGE }
}

export async function listDocuments(db, query) {
  if (!TYPES[query.type]) throw new Error('Tipo de documento no válido')
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20))
  const today = day()
  const expired = { status: 'OPEN', progress: 'NONE', validUntil: { lt: today } }
  const states = {
    PENDING: { status: { in: ['OPEN', 'ACCEPTED'] }, progress: { not: 'DONE' }, NOT: query.type === 'QUOTE' ? expired : undefined },
    DONE: { status: { not: 'CANCELLED' }, progress: 'DONE' },
    EXPIRED: expired,
    REJECTED: { status: 'REJECTED' },
    CANCELLED: { status: 'CANCELLED' }
  }
  const search = text(query.search, 100)
  const number = Number(search.replace(/^[a-z]+-?/i, ''))
  const contains = { contains: search, mode: 'insensitive' }
  const where = {
    AND: [
      { type: query.type },
      states[query.state] ?? {},
      search ? { OR: [{ customerName: contains }, { customerNit: contains }, ...(Number.isInteger(number) && number > 0 && number < 2 ** 31 ? [{ number }] : [])] } : {}
    ]
  }
  const [rows, total] = await db.$transaction([
    db.salesDocument.findMany({
      where, orderBy: { id: 'desc' }, skip: (page - 1) * limit, take: limit,
      include: { user: { select: { name: true } } }
    }),
    db.salesDocument.count({ where })
  ])
  return { data: rows.map((d) => ({ ...d, code: codeOf(d), state: stateOf(d) })), total, page, lastPage: Math.max(1, Math.ceil(total / limit)) }
}

const REF = { id: true, type: true, number: true, status: true }
const invoiceRef = (i) => ({ id: i.id, code: `${i.orderPrefix}-${i.orderId}`, status: i.status })

export async function getDocument(db, id) {
  const doc = await db.salesDocument.findUnique({
    where: { id: Number(id) || 0 },
    include: {
      user: { select: { name: true } }, lines: LINES, source: { select: REF },
      children: { select: REF, orderBy: { id: 'asc' } }
    }
  })
  if (!doc) throw new Error('Documento no encontrado')
  const [links, warehouse, seller] = await Promise.all([
    db.salesDocumentInvoiceLine.findMany({
      where: { line: { documentId: doc.id } }, distinct: ['invoiceId'], orderBy: { invoiceId: 'asc' },
      select: { invoice: { select: { id: true, orderPrefix: true, orderId: true, status: true } } }
    }),
    doc.warehouseId ? db.warehouse.findUnique({ where: { id: doc.warehouseId }, select: { name: true } }) : null,
    doc.sellerId ? db.user.findUnique({ where: { id: doc.sellerId }, select: { name: true } }) : null
  ])
  const ref = (d) => ({ ...d, code: codeOf(d) })
  return {
    ...doc,
    code: codeOf(doc),
    state: stateOf(doc),
    source: doc.source && ref(doc.source),
    children: doc.children.map(ref),
    invoices: links.map((l) => invoiceRef(l.invoice)),
    warehouse: warehouse?.name ?? null,
    seller: seller?.name ?? null,
    lines: doc.lines.map(({ children, invoiceLines, ...line }) => ({
      ...line, quantity: Number(line.quantity), pending: pendingOf({ ...line, children, invoiceLines }).quantity
    }))
  }
}

/** De qué documentos salió una factura. */
export async function documentsOfInvoice(db, invoiceId) {
  const docs = await db.salesDocument.findMany({
    where: { lines: { some: { invoiceLines: { some: { invoiceId: Number(invoiceId) || 0 } } } } },
    select: { ...REF, source: { select: { ...REF, source: { select: REF } } } },
    orderBy: { id: 'asc' }
  })
  const chain = new Map()
  for (let d of docs) for (; d; d = d.source) chain.set(d.id, { id: d.id, type: d.type, code: codeOf(d) })
  return [...chain.values()].sort((a, b) => a.id - b.id)
}

/** Lo que se puede elegir en los formularios, sin exigir permisos de bodegas o usuarios. */
export async function getOptions(db) {
  await getOrCreateDefaultWarehouse(db)
  const [warehouses, sellers, resolutions] = await Promise.all([
    db.warehouse.findMany({ where: { active: true }, select: { id: true, name: true, isDefault: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.resolution.findMany({ where: { active: true, kind: 'INVOICE' }, select: { prefix: true }, orderBy: { id: 'asc' } })
  ])
  // FV es la numeración de las facturas de venta: va primero para que salga elegida.
  const prefixes = resolutions.map((r) => r.prefix).sort((a, b) => (b === 'FV') - (a === 'FV'))
  return { warehouses, sellers, prefixes }
}

// ---------- Escritura ----------

// Bloquea los documentos: dos personas no pueden convertir lo mismo a la vez.
async function lockDocuments(tx, ids) {
  const wanted = [...new Set(ids.map(Number))]
  if (wanted.length === 0 || wanted.some((id) => !Number.isInteger(id))) throw new Error('Documento no encontrado')
  for (const id of wanted.sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM sales_documents WHERE id = ${id} FOR UPDATE`
  const docs = await tx.salesDocument.findMany({ where: { id: { in: wanted } }, include: { lines: LINES }, orderBy: { id: 'asc' } })
  if (docs.length !== wanted.length) throw new Error('Documento no encontrado')
  return docs
}

const lineAmounts = (quantity, price, discount, { taxKind, taxPercent }) => {
  const gross = round2(price * quantity)
  if (discount > gross) throw new Error('El descuento no puede superar el valor de la línea')
  const tax = lineTax(gross - discount, taxPercent)
  return { quantity, price, discount, taxKind, taxPercent, tax, total: round2(gross - discount + tax) }
}

/** Líneas de un documento. Con `aiu`, el costo directo y después los renglones del AIU. */
export async function buildLines(tx, items, aiu = null, customerId = null) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Agrega al menos un producto')
  const priceFor = await customerPricing(tx, { customerId })
  const lines = []
  for (const item of items) {
    const product = await tx.product.findUnique({ where: { id: String(item.productId ?? '') } })
    if (!product) throw new Error('Uno de los productos no existe')
    if (product.aiuConcept) throw new Error('Los renglones del AIU los calcula el programa: marca «Contrato con AIU»')
    if (!product.active) throw new Error(`"${product.name}" está inactivo`)
    const price = money(item.price ?? await priceFor(product), `El precio de "${product.name}"`)
    lines.push({
      productId: product.id,
      name: product.name,
      description: text(item.description, 500) || null,
      ...lineAmounts(parseQuantity(item.quantity, { product }), price, money(item.discount, `El descuento de "${product.name}"`), aiu ? { taxKind: 'NONE', taxPercent: 0 } : taxOf(product, item))
    })
  }
  if (!aiu) return { lines, aiu: null }

  const { direct, extras, aiu: saved } = await applyAiu(tx, lines, aiu)
  return {
    aiu: saved,
    lines: [
      ...lines.map((l, i) => ({ ...l, ...lineAmounts(l.quantity, direct[i].price, direct[i].discount, l) })),
      ...extras.map(({ product, name, quantity, price, discount, ...tax }) => ({ productId: product.id, name, description: null, ...lineAmounts(quantity, price, discount, tax) }))
    ]
  }
}

export const totalsOf = (lines) => {
  const sum = (pick) => round2(lines.reduce((total, l) => total + pick(l), 0))
  return { subtotal: sum((l) => round2(l.price * l.quantity)), discount: sum((l) => l.discount), tax: sum((l) => l.tax), consumptionTax: consumptionOf(lines), total: sum((l) => l.total) }
}

async function header(tx, type, body) {
  const customer = await tx.customer.findUnique({ where: { id: String(body.customerId ?? '') } })
  if (!customer) throw new Error('Elige el cliente')
  if (body.sellerId && !await tx.user.findUnique({ where: { id: String(body.sellerId) } })) throw new Error('El vendedor no existe')
  const date = day(body.date || undefined)
  const validUntil = type === 'QUOTE' && body.validUntil ? day(body.validUntil) : null
  if (validUntil && validUntil < date) throw new Error('La cotización vence antes de su fecha')
  return {
    date, validUntil,
    customerId: customer.id, customerName: customer.name, customerNit: customer.nit ?? '',
    customerAddress: customer.address ?? '', customerPhone: customer.phone ?? '', customerEmail: customer.email ?? '',
    paymentTermDays: termDays(body.paymentTermDays),
    note: text(body.note) || null,
    sellerId: body.sellerId || null
  }
}

async function deliveryData(tx, body, fallbackAddress) {
  const warehouse = body.warehouseId
    ? await tx.warehouse.findUnique({ where: { id: String(body.warehouseId) } })
    : await getOrCreateDefaultWarehouse(tx)
  if (!warehouse || !warehouse.active) throw new Error('La bodega no existe o está inactiva')
  return { warehouseId: warehouse.id, deliveryAddress: text(body.deliveryAddress, 300) || fallbackAddress || null, carrier: text(body.carrier, 200) || null }
}

// Guarda el documento con su número y, si es remisión, saca la mercancía.
async function insertDocument(tx, type, userId, data, lines) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sales_documents:${type}`}))`
  const last = await tx.salesDocument.aggregate({ where: { type }, _max: { number: true } })
  const doc = await tx.salesDocument.create({
    data: { ...data, type, number: (last._max.number ?? 0) + 1, userId, ...totalsOf(lines), lines: { create: lines } }
  })
  if (type === 'DELIVERY_NOTE') {
    for (const line of lines) {
      await consumeStock(tx, {
        productId: line.productId, quantity: line.quantity, type: 'SALE',
        reference: 'DELIVERY_NOTE', referenceId: doc.id, warehouseId: data.warehouseId, userId
      })
    }
  }
  return doc
}

export async function createDocument(db, type, body, userId) {
  if (!TYPES[type]) throw new Error('Tipo de documento no válido')
  const id = await db.$transaction(async (tx) => {
    const data = await header(tx, type, body)
    if (type === 'DELIVERY_NOTE') Object.assign(data, await deliveryData(tx, body, data.customerAddress))
    if (type === 'DELIVERY_NOTE' && body.aiu) throw new Error('Una remisión no lleva AIU: es la entrega de mercancía')
    const { lines, aiu } = await buildLines(tx, body.items, readAiu(body.aiu), body.customerId)
    return (await insertDocument(tx, type, userId, { ...data, ...(aiu && { aiu }) }, lines)).id
  }, { timeout: 20000 })
  return getDocument(db, id)
}

export async function updateDocument(db, id, body) {
  await db.$transaction(async (tx) => {
    const [doc] = await lockDocuments(tx, [id])
    if (doc.type === 'DELIVERY_NOTE') throw new Error('Una remisión no se edita porque la mercancía ya salió: anúlala y haz otra')
    if (doc.status === 'CANCELLED') throw new Error(`${TYPES[doc.type].name} anulada: no se puede editar`)
    if (doc.progress !== 'NONE') throw new Error(`No se puede editar: parte de ${TYPES[doc.type].the} ya se convirtió`)
    if (doc.sourceId) throw new Error('Viene de una cotización: anúlala, corrige la cotización y vuelve a convertirla')
    const data = await header(tx, doc.type, body)
    const { lines, aiu } = await buildLines(tx, body.items, readAiu(body.aiu), body.customerId)
    await tx.salesDocumentLine.deleteMany({ where: { documentId: doc.id } })
    // Cambió lo ofrecido: lo que el cliente había aceptado o rechazado ya no aplica.
    await tx.salesDocument.update({ where: { id: doc.id }, data: { ...data, ...totalsOf(lines), aiu: aiu ?? Prisma.DbNull, status: 'OPEN', lines: { create: lines } } })
  }, { timeout: 20000 })
  return getDocument(db, id)
}

export async function answerQuote(db, id, status) {
  if (!['OPEN', 'ACCEPTED', 'REJECTED'].includes(status)) throw new Error('Estado no válido')
  const before = await db.$transaction(async (tx) => {
    const [doc] = await lockDocuments(tx, [id])
    if (doc.type !== 'QUOTE') throw new Error('Solo las cotizaciones se aceptan o se rechazan')
    if (doc.status === 'CANCELLED') throw new Error('La cotización está anulada')
    if (doc.progress !== 'NONE') throw new Error('La cotización ya se convirtió')
    await tx.salesDocument.update({ where: { id: doc.id }, data: { status } })
    return doc.status
  })
  return { document: await getDocument(db, id), before }
}

function assertConvertible(doc) {
  const { name } = TYPES[doc.type]
  if (doc.status === 'CANCELLED') throw new Error(`${name} ${codeOf(doc)} está anulada`)
  if (doc.status === 'REJECTED') throw new Error('El cliente rechazó la cotización: reábrela antes de convertirla')
  if (doc.progress === 'DONE') throw new Error(`${name} ${codeOf(doc)} ya se convirtió por completo`)
  if (isExpired(doc)) throw new Error('La cotización está vencida: edítala con una nueva fecha de vencimiento o márcala como aceptada')
}

// La parte de una línea que pasa a otro documento. El descuento se reparte por
// cantidad, y la última parte se lleva lo que quede para no perder centavos.
function takeFrom(line, quantity) {
  const pending = pendingOf(line)
  if (quantity > pending.quantity) throw new Error(`De "${line.name}" solo quedan ${pending.quantity} por convertir`)
  const discount = quantity === pending.quantity
    ? pending.discount
    : Math.min(pending.discount, round2(Number(line.discount) * quantity / Number(line.quantity)))
  return { productId: line.productId, name: line.name, description: line.description, ...lineAmounts(quantity, Number(line.price), discount, line) }
}

/** Cotización → prefactura o remisión; prefactura → remisión. Admite entregas parciales. */
export async function convertDocument(db, id, body, userId) {
  const { type } = body
  const newId = await db.$transaction(async (tx) => {
    const [doc] = await lockDocuments(tx, [id])
    if (!NEXT[doc.type].includes(type)) throw new Error(`No se puede pasar de ${TYPES[doc.type].name.toLowerCase()} a ese documento`)
    assertConvertible(doc)

    const asked = body.items && new Map(body.items.map((i) => [Number(i.lineId), i.quantity]))
    if (asked && [...asked.keys()].some((lineId) => !doc.lines.some((l) => l.id === lineId))) throw new Error('Uno de los productos no está en el documento')
    const lines = []
    for (const line of doc.lines) {
      const quantity = asked
        ? parseQuantity(asked.get(line.id) ?? 0, { product: line.product, allowZero: true })
        : pendingOf(line).quantity
      if (quantity > 0) lines.push({ ...takeFrom(line, quantity), sourceLineId: line.id })
    }
    if (lines.length === 0) throw new Error('Escribe la cantidad de al menos un producto')
    // Por partes, el AIU dejaría de corresponder al costo directo.
    if (doc.aiu && type === 'DELIVERY_NOTE') throw new Error('Un contrato con AIU no pasa a remisión: pásalo a prefactura o factúralo')
    if (doc.aiu && doc.lines.some((l) => !lines.some((n) => n.sourceLineId === l.id && n.quantity === Number(l.quantity)))) {
      throw new Error('Un contrato con AIU se convierte completo. Para cobrar un avance, haz la factura por el valor del acta')
    }

    const { customerId, customerName, customerNit, customerAddress, customerPhone, customerEmail, paymentTermDays, sellerId } = doc
    const data = {
      customerId, customerName, customerNit, customerAddress, customerPhone, customerEmail, paymentTermDays, sellerId,
      date: day(body.date || undefined), note: body.note === undefined ? doc.note : text(body.note) || null, sourceId: doc.id, ...(doc.aiu && { aiu: doc.aiu })
    }
    if (type === 'DELIVERY_NOTE') Object.assign(data, await deliveryData(tx, body, customerAddress))
    const created = await insertDocument(tx, type, userId, data, lines)
    if (doc.type === 'QUOTE') await tx.salesDocument.update({ where: { id: doc.id }, data: { status: 'ACCEPTED' } })
    await refreshProgress(tx, [doc.id])
    return created.id
  }, { timeout: 20000 })
  return getDocument(db, newId)
}

/** Factura lo pendiente: una cotización o prefactura, o varias remisiones del mismo cliente. */
export async function invoiceDocuments(db, body, userId) {
  return db.$transaction(async (tx) => {
    if (!Array.isArray(body.documentIds)) throw new Error('Elige qué documento vas a facturar')
    const docs = await lockDocuments(tx, body.documentIds)
    docs.forEach(assertConvertible)
    const delivered = docs.every((d) => d.type === 'DELIVERY_NOTE')
    if (!delivered && docs.length > 1) throw new Error('Solo se pueden facturar juntas varias remisiones')
    const [first] = docs
    if (docs.some((d) => d.customerId !== first.customerId || d.customerNit !== first.customerNit)) throw new Error('Las remisiones deben ser del mismo cliente')

    const taken = docs.flatMap((d) => d.lines
      .map((line) => ({ line, quantity: pendingOf(line).quantity }))
      .filter((t) => t.quantity > 0)
      .map((t) => ({ lineId: t.line.id, ...takeFrom(t.line, t.quantity) })))

    const days = termDays(body.paymentTermDays ?? first.paymentTermDays)
    const sellers = new Set(docs.map((d) => d.sellerId))
    if (!body.orderPrefix) throw new Error('Elige la numeración de la factura')
    const warehouse = !delivered && await deliveryData(tx, body)

    const invoice = await createInvoiceCore(tx, {
      userId,
      sellerId: sellers.size === 1 ? first.sellerId : null,
      orderPrefix: String(body.orderPrefix),
      orderDate: day(body.date || undefined),
      orderReceiverName: first.customerName,
      orderReceiverNit: first.customerNit,
      orderReceiverAddress: first.customerAddress,
      orderReceiverPhone: first.customerPhone,
      orderReceiverEmail: first.customerEmail,
      plazoPago: String(days),
      vencimiento: String(days),
      paymentForms: PAYMENT_FORMS[days],
      note: [`Según ${docs.map(codeOf).join(', ')}.`, text(body.note)].filter(Boolean).join(' '),
      warehouseId: warehouse?.warehouseId,
      items: taken.map((t) => ({
        productId: t.productId, descripcion: [t.name, t.description].filter(Boolean).join(': '), orderItemQuantity: t.quantity, orderItemPrice: t.price,
        orderItemDesc: t.discount, orderItemIva: t.tax, taxKind: t.taxKind, taxPercent: t.taxPercent
      }))
    }, { alreadyDelivered: delivered, savedAiu: first.aiu })

    await tx.salesDocumentInvoiceLine.createMany({
      data: taken.map((t) => ({ lineId: t.lineId, invoiceId: invoice.id, quantity: t.quantity, discount: t.discount }))
    })
    if (first.type === 'QUOTE') await tx.salesDocument.update({ where: { id: first.id }, data: { status: 'ACCEPTED' } })
    await refreshProgress(tx, docs.map((d) => d.id))
    return invoice
  }, { timeout: 30000 })
}

export async function cancelDocument(db, id, reason, userId) {
  const why = text(reason, 300)
  if (why.length < 5) throw new Error('Escribe por qué se anula')
  const before = await db.$transaction(async (tx) => {
    const [doc] = await lockDocuments(tx, [id])
    if (doc.status === 'CANCELLED') throw new Error('El documento ya está anulado')
    if (doc.progress !== 'NONE') {
      const { children, invoices } = await getDocument(tx, doc.id)
      const blocking = [...children.map((c) => ({ code: c.code, off: c.status === 'CANCELLED' })), ...invoices.map((i) => ({ code: `la factura ${i.code}`, off: false }))]
        .filter((b) => !b.off).map((b) => b.code)
      throw new Error(`Primero anula ${blocking.join(', ')}`)
    }
    if (doc.type === 'DELIVERY_NOTE') await returnDocumentStock(tx, { reference: 'DELIVERY_NOTE', referenceId: doc.id, userId })
    await tx.salesDocument.update({ where: { id: doc.id }, data: { status: 'CANCELLED', cancelReason: why } })
    await refreshProgress(tx, [doc.sourceId])
    return doc.status
  }, { timeout: 20000 })
  return { document: await getDocument(db, id), before }
}
