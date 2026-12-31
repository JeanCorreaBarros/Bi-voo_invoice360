import { causeSupportAdjustment, causeSupportDocument } from '../../lib/accountingHooks.js'
import { toBusinessDay, toEntryDate } from '../../lib/dates.js'
import { missingSupportData, splitNit } from '../../lib/parties.js'
import { lineTax } from '../../lib/tax.js'
import { withholdingAmounts, withholdingPercents } from '../../lib/withholdings.js'
import { round2, voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { LIVE, paidOf } from '../purchases/balance.js'
import { currentNumbering, takeSupportNumber } from './numbering.js'

// Documento soporte: lo emite la empresa cuando le compra a alguien que no está
// obligado a facturar. Se puede corregir hasta que la DIAN lo acepta; después,
// solo con una nota de ajuste.

const IVA_RATES = [0, 5, 19]
export const PAYMENT_METHODS = { 10: 'Efectivo', 47: 'Transferencia', 42: 'Consignación bancaria', 20: 'Cheque', 49: 'Tarjeta débito', 48: 'Tarjeta crédito' }
// Tabla 16.2.4 del Anexo Técnico de documento soporte.
export const REASONS = {
  1: 'Devolución de una parte', 2: 'Anulación del documento', 3: 'Rebaja o descuento', 4: 'Ajuste de precio', 5: 'Otro motivo'
}
const VOID = '2'
const ZERO = 0.01

const last = { orderBy: { id: 'desc' }, take: 1, select: { id: true, number: true, uuid: true, status: true, message: true, errors: true, issuedAt: true, environment: true } }
const include = {
  details: { include: { product: { select: { id: true, name: true, sku: true } } }, orderBy: { id: 'asc' } },
  supplier: true,
  purchase: { select: { id: true, invoiceNumber: true, date: true } },
  adjustments: { include: { details: true, dianDocuments: last }, orderBy: { id: 'desc' } },
  dianDocuments: last,
  user: { select: { name: true } }
}
const codeOf = (doc) => (doc.number ? `${doc.prefix}-${doc.number}` : null)
const activeAdjustments = (doc) => doc.adjustments.filter((a) => a.status === 'ACTIVE')
const sum = (list, key) => round2(list.reduce((total, x) => total + Number(x[key] ?? 0), 0))

/** Lo que la pantalla muestra de un documento. */
function present(doc) {
  if (!doc) return null
  const adjusted = sum(activeAdjustments(doc), 'total')
  return {
    ...doc, code: codeOf(doc), adjusted,
    // Anulado del todo con notas de ajuste que la DIAN ya aceptó.
    isVoided: doc.status === 'ISSUED' && doc.total - sum(activeAdjustments(doc).filter((a) => a.dianDocuments[0]?.status === 'ACCEPTED'), 'total') < ZERO,
    // De antes: un solo IVA para todo y sin el vendedor de Proveedores.
    isOld: doc.details.some((d) => d.taxKind === null),
    missing: doc.supplier ? missingSupportData(doc.supplier) : []
  }
}

const load = async (db, id) => {
  const doc = Number.isInteger(id) ? await db.supportDocument.findUnique({ where: { id }, include }) : null
  if (!doc) throw new Error('Documento soporte no encontrado')
  return doc
}
export const getSupportDocumentById = async (db, id) => present(await load(db, id))
export async function listSupportDocuments(db) {
  const [documents, electronic] = await Promise.all([db.supportDocument.findMany({ include, orderBy: { id: 'desc' } }), electronicState(db)])
  return { documents: documents.map(present), electronic }
}

/** Si la empresa envía documentos soporte desde Bi360 y ya son los reales. */
async function electronicState(db) {
  const settings = await db.electronicInvoiceSettings.findFirst({ select: { mode: true, supportEnvironment: true } })
  return { ownSoftware: settings?.mode === 'OWN_SOFTWARE', production: settings?.supportEnvironment === 'PRODUCTION' }
}

const readText = (value, label, max) => {
  const text = String(value ?? '').trim()
  if (text.length > max) throw new Error(`${label} no puede pasar de ${max} letras`)
  return text
}

function readLine(item, index) {
  const where = `Línea ${index + 1}`
  const description = readText(item.description, `${where}: la descripción`, 500)
  if (!description) throw new Error(`${where}: escribe qué compraste`)
  const quantity = Number(item.quantity)
  const price = Number(item.price)
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e9) throw new Error(`${where}: la cantidad debe ser mayor que cero`)
  if (!Number.isFinite(price) || price <= 0 || price > 1e12) throw new Error(`${where}: el precio debe ser mayor que cero`)
  if (!['IVA', 'NONE'].includes(item.taxKind)) throw new Error(`${where}: elige el IVA`)
  const taxPercent = item.taxKind === 'NONE' ? 0 : Number(item.taxPercent)
  if (!IVA_RATES.includes(taxPercent)) throw new Error(`${where}: el IVA de un documento soporte es 0 %, 5 % o 19 %`)
  const total = round2(quantity * price)
  return { productId: item.productId || null, description, quantity, price, total, taxKind: item.taxKind, taxPercent, tax: lineTax(total, taxPercent) }
}

/** Los renglones y el proveedor de una compra: el documento soporte dice lo mismo que ella. */
async function fromPurchase(db, purchaseId, ownId) {
  const purchase = await db.purchase.findUnique({ where: { id: Number(purchaseId) || 0 }, include: { details: { include: { product: true }, orderBy: { id: 'asc' } }, supportDocuments: { where: { status: { not: 'CANCELLED' } }, include }, returns: { where: { status: 'ACTIVE' }, select: { id: true } } } })
  if (!purchase) throw new Error('Compra no encontrada')
  if (purchase.kind !== 'GOODS') throw new Error('Un gasto con factura no lleva documento soporte')
  if (purchase.status === 'CANCELLED') throw new Error('Esa compra está anulada')
  if (purchase.returns.length) throw new Error('Esa compra tiene una devolución: anúlala, corrige la compra con Editar y haz el documento')
  if (purchase.openingBalanceId) throw new Error('Esa compra viene de Saldos Iniciales: su documento es del programa anterior')
  const other = purchase.supportDocuments.find((d) => d.id !== ownId && d.total - sum(activeAdjustments(d), 'total') >= ZERO)
  if (other) throw new Error(`Esa compra ya tiene el documento soporte ${codeOf(other) ?? 'en borrador'}`)
  if (Number(purchase.consumptionTax) > 0) throw new Error('Esa compra tiene impuesto al consumo: quien lo cobra está obligado a facturar, así que no lleva documento soporte')
  return purchase
}
const purchaseItems = (purchase) => purchase.details.map((d) => ({
  productId: d.productId, description: d.product.name, quantity: Number(d.quantity), price: Number(d.cost), taxKind: Number(d.taxPercent) > 0 ? 'IVA' : 'NONE', taxPercent: Number(d.taxPercent ?? 0)
}))

/** El proveedor de una compra se guardó escrito: se busca por su documento. */
async function supplierOfPurchase(db, purchase) {
  const number = splitNit(purchase.supplierNit).number
  if (!number) return null
  return (await db.supplier.findMany({ where: { nit: { startsWith: number } }, orderBy: { active: 'desc' } })).find((s) => splitNit(s.nit).number === number) ?? null
}

async function readDocument(tx, body, existing) {
  const supplier = body.supplierId ? await tx.supplier.findUnique({ where: { id: String(body.supplierId) } }) : null
  if (!supplier) throw new Error('Elige a quién le compraste')
  const purchase = body.purchaseId ? await fromPurchase(tx, body.purchaseId, existing?.id) : null
  const lines = (purchase ? purchaseItems(purchase) : body.items ?? []).map(readLine)
  if (!lines.length) throw new Error('Agrega al menos una línea')
  if (lines.length > 500) throw new Error('Un documento no puede llevar más de 500 líneas')

  const productIds = [...new Set(lines.map((l) => l.productId).filter(Boolean))]
  if (productIds.length && await tx.product.count({ where: { id: { in: productIds } } }) !== productIds.length) throw new Error('Uno de los productos ya no existe')

  const day = purchase ? toBusinessDay(purchase.date.toISOString()) : toBusinessDay(body.date || undefined)
  if (day > toBusinessDay()) throw new Error('La fecha de la compra no puede ser futura')
  const isCredit = body.isCredit === true
  const due = isCredit ? toBusinessDay(body.dueDate || '') : null
  if (isCredit && !body.dueDate) throw new Error('Escribe para cuándo quedó el pago')
  if (due && due < day) throw new Error('El pago no puede vencer antes de la compra')
  const paymentMethod = String(body.paymentMethod ?? '10')
  if (!Object.hasOwn(PAYMENT_METHODS, paymentMethod)) throw new Error('Elige cómo se pagó')

  // El gasto y las retenciones de una compra se escriben en ella: el documento
  // las dice igual, pero no se contabilizan ni se reportan otra vez.
  const percents = purchase ? { retefuente: purchase.retefuente, reteica: purchase.reteica, reteiva: purchase.reteiva } : withholdingPercents(body)
  const expenseAccountId = purchase ? null : body.expenseAccountId || null
  if (expenseAccountId) {
    const account = await tx.account.findUnique({ where: { id: String(expenseAccountId) } })
    if (!account?.allowsEntries || !/^[1567]/.test(account.code)) throw new Error('Elige una cuenta de gasto, costo o activo que reciba movimientos')
  }

  const subtotal = sum(lines, 'total')
  const tax = sum(lines, 'tax')
  if (percents.reteiva > 0 && tax === 0) throw new Error('El reteIVA se calcula sobre el IVA y este documento no tiene')
  const total = round2(subtotal + tax)
  const withheld = withholdingAmounts(percents, { base: subtotal, tax }).total
  if (withheld > total) throw new Error('Las retenciones no pueden ser mayores que el total')
  return {
    lines,
    data: {
      supplierId: supplier.id, supplierName: supplier.name, supplierNit: supplier.nit, supplierIdType: supplier.documentType, purchaseId: purchase?.id ?? null,
      date: toEntryDate(day), concept: readText(body.concept, 'El concepto', 300) || (purchase ? `Compra ${purchase.invoiceNumber}` : ''), note: readText(body.note, 'La nota', 1000) || null,
      isCredit, dueDate: due ? new Date(`${due}T00:00:00.000Z`) : null, paymentMethod, expenseAccountId, subtotal, tax, total, ...percents, withheld
    }
  }
}

export async function createSupportDocument(db, body, userId) {
  const id = await db.$transaction(async (tx) => {
    const { data, lines } = await readDocument(tx, body)
    if (!data.concept) throw new Error('Escribe el concepto de la compra')
    const doc = await tx.supportDocument.create({ data: { ...data, userId, details: { create: lines } } })
    await takeSupportNumber(tx, doc)
    if (!doc.purchaseId) await causeSupportDocument(tx, { document: doc, userId })
    return doc.id
  }, { timeout: 20000 })
  return getSupportDocumentById(db, id)
}

/** Bloquea el documento y verifica que la DIAN no lo tenga. */
async function lockOpen(tx, id, action) {
  if (!Number.isInteger(id)) throw new Error('Documento soporte no encontrado')
  await tx.$queryRaw`SELECT id FROM "SupportDocument" WHERE id = ${id} FOR UPDATE`
  const doc = await load(tx, id)
  if (doc.status === 'CANCELLED') throw new Error('El documento ya está anulado')
  if (doc.dianStatus === 'ACCEPTED') throw new Error(`La DIAN ya aceptó este documento: para ${action} haz una nota de ajuste`)
  if (doc.dianStatus === 'PENDING') throw new Error('Se envió a la DIAN y falta su respuesta: consúltala antes de cambiar el documento')
  return doc
}

export async function updateSupportDocument(db, id, body, userId) {
  await db.$transaction(async (tx) => {
    const before = await lockOpen(tx, id, 'corregirlo')
    const { data, lines } = await readDocument(tx, body, before)
    if (!data.concept) throw new Error('Escribe el concepto de la compra')
    const payments = await tx.purchasePayment.findMany({ where: { supportDocumentId: id, ...LIVE } })
    if (payments.length && (!data.isCredit || data.purchaseId)) throw new Error('Ya tiene pagos registrados: anúlalos primero en Cuentas por Pagar')
    if (round2(data.total - data.withheld) < paidOf(payments) - ZERO) throw new Error('Ya se pagó más de lo que quedaría valiendo: anula primero el pago en Cuentas por Pagar')
    const voided = await voidEntriesOfDocument(tx, { source: 'SUPPORT_DOCUMENT', sourceId: id })
    const doc = await tx.supportDocument.update({ where: { id }, data: { ...data, details: { deleteMany: {}, create: lines } } })
    await takeSupportNumber(tx, doc)
    // Uno de antes, sin comprobante, pudo registrarse a mano: no se repite.
    if (!doc.purchaseId && (voided || before.supplierId)) await causeSupportDocument(tx, { document: doc, userId, replacing: voided > 0 })
  }, { timeout: 20000 })
  return getSupportDocumentById(db, id)
}

export async function cancelSupportDocument(db, id) {
  await db.$transaction(async (tx) => {
    await lockOpen(tx, id, 'anularlo')
    if (await tx.purchasePayment.count({ where: { supportDocumentId: id, ...LIVE } })) throw new Error('Tiene pagos registrados: anúlalos primero en Cuentas por Pagar')
    await voidEntriesOfDocument(tx, { source: 'SUPPORT_DOCUMENT', sourceId: id })
    await tx.supportDocument.update({ where: { id }, data: { status: 'CANCELLED' } })
  })
  return getSupportDocumentById(db, id)
}

/* ───────────── Nota de ajuste ───────────── */

/** Lo que queda sin ajustar de cada línea. */
function remainingLines(doc) {
  const done = activeAdjustments(doc).flatMap((a) => a.details)
  return doc.details.map((detail) => {
    const mine = done.filter((d) => d.detailId === detail.id)
    return { detail, total: round2(detail.total - sum(mine, 'total')), tax: round2(detail.tax - sum(mine, 'tax')) }
  })
}

export async function createAdjustment(db, id, body, userId) {
  const reasonCode = String(body.reasonCode ?? '')
  if (!Object.hasOwn(REASONS, reasonCode)) throw new Error('Elige el motivo de la nota')
  const reason = readText(body.reason, 'La explicación', 500)
  if (!reason) throw new Error('Explica por qué se ajusta el documento')

  await db.$transaction(async (tx) => {
    if (!Number.isInteger(id)) throw new Error('Documento soporte no encontrado')
    await tx.$queryRaw`SELECT id FROM "SupportDocument" WHERE id = ${id} FOR UPDATE`
    const doc = await load(tx, id)
    if (doc.dianStatus !== 'ACCEPTED') throw new Error('La nota de ajuste es para documentos que la DIAN ya aceptó. Este todavía se puede editar o anular')
    if (doc.purchaseId && reasonCode !== VOID) throw new Error('Este documento respalda una compra: anúlalo completo, corrige la compra y haz uno nuevo')
    const remaining = remainingLines(doc)
    if (sum(remaining, 'total') < ZERO) throw new Error('El documento ya está ajustado por completo')

    // Lo anulado sale en un renglón por línea con lo que le queda.
    const wanted = reasonCode === VOID
      ? remaining.filter((r) => r.total >= ZERO).map((r) => (r.total === r.detail.total
        ? { ...r, quantity: r.detail.quantity, price: r.detail.price }
        : { ...r, quantity: 1, price: r.total }))
      : (body.items ?? []).filter((i) => Number(i.quantity) > 0).map((item) => {
        const left = remaining.find((r) => r.detail.id === Number(item.detailId))
        if (!left) throw new Error('Una de las líneas no es de este documento')
        const quantity = Number(item.quantity)
        const price = Number(item.price ?? left.detail.price)
        const name = `«${left.detail.description}»`
        if (!Number.isFinite(quantity) || quantity > left.detail.quantity) throw new Error(`${name}: la cantidad pasa de la comprada`)
        if (!Number.isFinite(price) || price <= 0) throw new Error(`${name}: el valor debe ser mayor que cero`)
        const total = round2(quantity * price)
        if (total > left.total + 0.005) throw new Error(`${name}: solo quedan ${left.total.toLocaleString('es-CO')} por ajustar`)
        // La última nota se lleva los centavos, para que el documento quede en cero.
        return { detail: left.detail, quantity, price, total, tax: total === left.total ? left.tax : Math.min(left.tax, lineTax(total, left.detail.taxPercent)) }
      })
    if (!wanted.length) throw new Error('Escribe cuánto se ajusta de al menos una línea')
    if (new Set(wanted.map((w) => w.detail.id)).size !== wanted.length) throw new Error('Cada línea va una sola vez')

    const subtotal = sum(wanted, 'total')
    const tax = sum(wanted, 'tax')
    const previous = activeAdjustments(doc)
    const complete = sum(remaining, 'total') - subtotal < ZERO
    const original = withholdingAmounts(doc, { base: doc.subtotal, tax: doc.tax })
    const mine = withholdingAmounts(doc, { base: subtotal, tax })
    const withheld = Object.fromEntries(['retefuente', 'reteica', 'reteiva'].map((key) => [key, complete ? round2(original[key] - sum(previous, key)) : mine[key]]))
    const adjustment = await tx.supportAdjustment.create({
      data: {
        supportDocumentId: id, reasonCode, reason, subtotal, tax, total: round2(subtotal + tax), ...withheld, userId,
        details: { create: wanted.map((w) => ({ detailId: w.detail.id, quantity: w.quantity, price: w.price, total: w.total, tax: w.tax })) }
      }
    })
    if (!doc.purchaseId) await causeSupportAdjustment(tx, { adjustment, document: doc, userId })
  }, { timeout: 20000 })
  return getSupportDocumentById(db, id)
}

export async function cancelAdjustment(db, id) {
  const documentId = await db.$transaction(async (tx) => {
    if (!Number.isInteger(id)) throw new Error('Nota de ajuste no encontrada')
    await tx.$queryRaw`SELECT id FROM "SupportAdjustment" WHERE id = ${id} FOR UPDATE`
    const note = await tx.supportAdjustment.findUnique({ where: { id }, include: { dianDocuments: last } })
    if (!note) throw new Error('Nota de ajuste no encontrada')
    if (note.status === 'CANCELLED') throw new Error('La nota ya está anulada')
    if (['ACCEPTED', 'PENDING'].includes(note.dianDocuments[0]?.status)) throw new Error('La DIAN ya recibió esta nota: no se puede anular')
    await voidEntriesOfDocument(tx, { source: 'SUPPORT_ADJUSTMENT', sourceId: id })
    await tx.supportAdjustment.update({ where: { id }, data: { status: 'CANCELLED' } })
    return note.supportDocumentId
  })
  return getSupportDocumentById(db, documentId)
}

/* ───────────── Datos del formulario ───────────── */

export async function formOptions(db, companyModules = []) {
  const [suppliers, accounts, settings, numbering, purchases] = await Promise.all([
    db.supplier.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    db.account.findMany({ where: { allowsEntries: true, OR: ['1', '5', '6', '7'].map((code) => ({ code: { startsWith: code } })) }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    db.accountingSettings.findFirst(),
    currentNumbering(db),
    db.purchase.findMany({
      where: { kind: 'GOODS', status: { not: 'CANCELLED' }, openingBalanceId: null, consumptionTax: 0, returns: { none: { status: 'ACTIVE' } }, supportDocuments: { none: { status: { not: 'CANCELLED' } } } },
      select: { id: true, supplierName: true, supplierNit: true, invoiceNumber: true, date: true, total: true }, orderBy: { id: 'desc' }, take: 200
    })
  ])
  return {
    suppliers: suppliers.map((s) => ({ ...s, missing: missingSupportData(s) })),
    // Sin el módulo de contabilidad no hay cuenta que elegir.
    accounts: companyModules.includes('accounting') ? accounts : [], expenseAccountId: settings?.supportExpenseAccountId ?? null,
    numbering: numbering && { prefix: numbering.prefix, next: numbering.currentNumber + 1 },
    purchases, paymentMethods: PAYMENT_METHODS, reasons: REASONS
  }
}

/** Para llenar el formulario desde una compra. */
export async function draftFromPurchase(db, purchaseId) {
  const purchase = await fromPurchase(db, purchaseId)
  const supplier = await supplierOfPurchase(db, purchase)
  return {
    purchaseId: purchase.id, invoiceNumber: purchase.invoiceNumber, supplierId: supplier?.id ?? null, supplierName: purchase.supplierName, supplierNit: purchase.supplierNit,
    date: toBusinessDay(purchase.date.toISOString()), items: purchaseItems(purchase), total: Number(purchase.total),
    retencion: purchase.retefuente, reteica: purchase.reteica, reteiva: purchase.reteiva
  }
}
