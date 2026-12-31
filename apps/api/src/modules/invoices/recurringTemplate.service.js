import { Prisma } from '../../generated/tenant/index.js'
import { readAiu, splitAiu } from '../../lib/aiu.js'
import { toBusinessDay } from '../../lib/dates.js'
import { lineTax, taxOf } from '../../lib/tax.js'
import { withholdingPercents } from '../../lib/withholdings.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { buildLines, PAYMENT_FORMS, termDays, totalsOf } from '../salesDocuments/salesDocument.service.js'

const MONTHS = { MONTHLY: 1, BIMONTHLY: 2, QUARTERLY: 3, SEMIANNUAL: 6, YEARLY: 12 }
const DAYS = { WEEKLY: 7, BIWEEKLY: 14 }

// Una fecha de la plantilla se guarda como la medianoche de Colombia de ese día.
const atMidnight = (day) => new Date(`${day}T05:00:00.000Z`)
const dayOf = (date) => toBusinessDay(date instanceof Date ? date.toISOString() : date)
const text = (value, max) => String(value ?? '').trim().slice(0, max)

/** El siguiente día, "AAAA-MM-DD". `dayOfMonth` es el día pactado: el 31 no se corre después de febrero. */
export function nextDay(day, frequency, dayOfMonth) {
  const [year, month, date] = day.split('-').map(Number)
  if (DAYS[frequency]) return new Date(Date.UTC(year, month - 1, date + DAYS[frequency])).toISOString().slice(0, 10)
  const target = month - 1 + MONTHS[frequency]
  const last = new Date(Date.UTC(year, target + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, target, Math.min(dayOfMonth ?? date, last))).toISOString().slice(0, 10)
}

export function computeNextRunAt(template) {
  return atMidnight(nextDay(dayOf(template.nextRunAt), template.frequency, template.dayOfMonth))
}

function dateField(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '')) || Number.isNaN(Date.parse(value))) throw new Error(`${label} no es válida`)
  return value
}

/** Valida lo que llega de la pantalla y arma la fila. `current` es la que se edita. */
async function readTemplate(db, body, current) {
  const name = text(body.name, 100)
  if (!name) throw new Error('Escribe un nombre para reconocerla')
  if (!(body.frequency in MONTHS) && !(body.frequency in DAYS)) throw new Error('Elige cada cuánto se factura')

  const next = dateField(body.nextRunAt, 'La fecha de la próxima factura')
  const unchanged = current && next === dayOf(current.nextRunAt)
  if (!unchanged && next < toBusinessDay()) throw new Error('La próxima factura no puede ser en una fecha pasada')
  const ends = body.endsAt ? dateField(body.endsAt, 'La fecha final') : null
  if (ends && ends < next) throw new Error('La fecha final es anterior a la próxima factura')

  const customer = await db.customer.findUnique({ where: { id: String(body.customerId ?? '') } })
  if (!customer) throw new Error('Elige el cliente')
  if (!customer.nit || !customer.address) throw new Error(`A ${customer.name} le falta el documento o la dirección. Complétalo en Clientes`)
  const resolution = await db.resolution.findFirst({ where: { prefix: String(body.orderPrefix ?? ''), active: true, kind: 'INVOICE' } })
  if (!resolution) throw new Error('Elige la numeración de la factura')
  if (body.sellerId && !await db.user.findUnique({ where: { id: String(body.sellerId) } })) throw new Error('El vendedor no existe')

  const days = termDays(body.paymentTermDays)
  const percents = withholdingPercents(body)
  // Con AIU se guarda el costo directo: los renglones los calcula cada factura.
  const aiu = readAiu(body.aiu)
  const { lines } = await buildLines(db, body.items, null, customer.id)
  if (aiu) splitAiu(lines, aiu) // avisa ahora si el valor no da para un AIU
  // El día pactado solo cambia si se cambia la fecha: una plantilla del 31 que
  // va en 28 de febrero no se queda en 28 por editarle el precio.
  const dayOfMonth = unchanged && current.frequency === body.frequency ? current.dayOfMonth : Number(next.slice(8))
  return {
    name, frequency: body.frequency, nextRunAt: atMidnight(next), dayOfMonth, endsAt: ends && atMidnight(ends), lastError: null,
    orderPrefix: resolution.prefix, sellerId: body.sellerId || null,
    customerId: customer.id, orderReceiverName: customer.name, orderReceiverNit: customer.nit,
    orderReceiverAddress: customer.address, orderReceiverPhone: customer.phone, orderReceiverEmail: customer.email,
    plazoPago: String(days), paymentForms: PAYMENT_FORMS[days],
    reteFuentePercent: percents.retefuente, reteIcaPercent: percents.reteica, reteIvaPercent: percents.reteiva,
    note: text(body.note, 2000) || null,
    items: lines.map(({ productId, name: label, description, quantity, price, discount, taxKind, taxPercent }) => ({ productId, name: label, description, quantity, price, discount, taxKind, taxPercent })),
    aiu: aiu ?? Prisma.DbNull
  }
}

// Plantillas creadas directo por la API guardaban las líneas con los nombres de la factura.
export const linesOf = (template) => template.items.map((i) => ({
  productId: i.productId, name: i.name ?? i.itemName ?? '', description: i.description ?? null,
  quantity: Number(i.quantity ?? i.orderItemQuantity ?? 0), price: Number(i.price ?? i.orderItemPrice ?? 0),
  discount: Number(i.discount ?? i.orderItemDesc ?? 0), taxKind: i.taxKind, taxPercent: i.taxPercent ?? null
}))

function present(template) {
  const items = linesOf(template)
  const taxed = template.aiu ? splitAiu(items, template.aiu) : null
  const amounts = taxed
    ? [...taxed.direct.map((l) => ({ ...l, tax: 0 })), ...taxed.extras]
    : items.map((i) => ({ ...i, tax: lineTax(round2(i.price * i.quantity) - i.discount, taxOf(null, { taxKind: i.taxKind, taxPercent: i.taxPercent ?? 0 }).taxPercent) }))
  const { subtotal, discount, tax } = totalsOf(amounts.map((l) => ({ ...l, total: 0 })))
  return {
    ...template, items, nextRunAt: dayOf(template.nextRunAt), endsAt: template.endsAt && dayOf(template.endsAt),
    paymentTermDays: Number(template.plazoPago || 0), total: round2(subtotal - discount + tax),
    finished: !template.active && Boolean(template.endsAt) && template.nextRunAt > template.endsAt
  }
}

const INVOICES = { orderBy: { id: 'desc' }, take: 24, select: { id: true, orderPrefix: true, orderId: true, orderDate: true, status: true, orderTotalAmountDue: true, orderTotalAfterTax: true } }

export async function listRecurringTemplates(db) {
  const templates = await db.recurringInvoiceTemplate.findMany({
    orderBy: [{ active: 'desc' }, { nextRunAt: 'asc' }],
    include: { user: { select: { id: true, name: true } } }
  })
  return templates.map(present)
}

export async function getRecurringTemplateById(db, id) {
  const template = await db.recurringInvoiceTemplate.findUnique({
    where: { id }, include: { generatedInvoices: INVOICES, user: { select: { id: true, name: true } } }
  })
  if (!template) throw new Error('Factura recurrente no encontrada')
  return present(template)
}

export async function createRecurringTemplate(db, body, userId) {
  const data = await readTemplate(db, body)
  return present(await db.recurringInvoiceTemplate.create({ data: { ...data, userId } }))
}

export async function updateRecurringTemplate(db, id, body) {
  const current = await getRow(db, id)
  return present(await db.recurringInvoiceTemplate.update({ where: { id }, data: await readTemplate(db, body, current) }))
}

async function getRow(db, id) {
  const template = await db.recurringInvoiceTemplate.findUnique({ where: { id } })
  if (!template) throw new Error('Factura recurrente no encontrada')
  return template
}

export async function setRecurringTemplateActive(db, id, active) {
  const template = await getRow(db, id)
  const data = { active }
  if (active) {
    // Lo que pasó mientras estuvo en pausa no se cobra: sigue desde hoy.
    let next = template
    while (dayOf(next.nextRunAt) < toBusinessDay()) next = { ...next, nextRunAt: computeNextRunAt(next) }
    if (template.endsAt && next.nextRunAt > template.endsAt) throw new Error('Ya pasó su fecha final. Edítala y cámbiala para reanudarla')
    Object.assign(data, { nextRunAt: next.nextRunAt, lastError: null })
  }
  return present(await db.recurringInvoiceTemplate.update({ where: { id }, data }))
}

export async function deleteRecurringTemplate(db, id) {
  await getRow(db, id)
  if (await db.invoice.count({ where: { recurringTemplateId: id } })) throw new Error('Ya generó facturas: páusala en vez de eliminarla')
  return db.recurringInvoiceTemplate.delete({ where: { id } })
}
