import { splitNit, verificationDigit } from '../../lib/parties.js'
import { toBusinessDay } from '../../lib/dates.js'
import { contractNote } from '../../lib/aiu.js'
import { CONSUMPTION_RATES } from '../../lib/tax.js'
import { round2 } from './codes.js'
import { unitCode } from './ubl.js'

// Convierte las facturas y notas de Bi360 en lo que pide el XML de la DIAN, o
// explica qué dato falta y dónde se escribe.

export const FINAL_CONSUMER = {
  id: '222222222222', dv: null, documentType: '13', isCompany: false, name: 'consumidor final',
  responsibility: 'R-99-PN', chargesIva: false
}

/** Fecha y hora de Colombia con la que se firma. */
export function colombianNow(now = new Date()) {
  const [date, time] = new Date(now.getTime() - 5 * 3600 * 1000).toISOString().split('T')
  return { date, time: `${time.slice(0, 8)}-05:00` }
}

const required = (fields, where) => {
  const missing = Object.entries(fields).filter(([, value]) => !value).map(([name]) => name)
  if (missing.length) throw new Error(`${where}: ${missing.join(', ')}`)
}

export function supplierOf(company) {
  required({
    NIT: company?.nit, 'tipo de persona': company?.personType, responsabilidad: company?.taxResponsibility, correo: company?.email,
    dirección: company?.address, municipio: company?.municipalityCode
  }, 'Completa en Configuración los datos de la empresa')
  const { number } = splitNit(company.nit)
  return {
    id: number, dv: verificationDigit(number), documentType: '31', isCompany: company.personType === 'JURIDICA',
    name: company.businessName, tradeName: company.tradeName, responsibility: company.taxResponsibility,
    chargesIva: !/no\s+responsable|simplificado/i.test(company.taxRegime ?? ''),
    email: company.email, phone: company.phone, address: company.address, city: company.city,
    municipalityCode: company.municipalityCode, postalCode: company.postalCode,
    ciiu: /^\d{4}(;\d{4})*$/.test(company.ciiu ?? '') ? company.ciiu : null
  }
}

export async function customerOf(db, invoice) {
  const written = invoice.orderReceiverNit?.trim()
  const { number, dv } = splitNit(written)
  if (!number || /^2{10,12}$/.test(number)) return FINAL_CONSUMER

  const customer = await db.customer.findFirst({ where: { nit: { in: [written, number, `${number}-${dv ?? verificationDigit(number)}`] } } })
  if (!customer) throw new Error(`El cliente con documento ${written} no está en Clientes. Créalo con sus datos para factura electrónica`)
  required({
    'tipo de documento': customer.documentType, 'tipo de persona': customer.personType, dirección: customer.address,
    municipio: customer.municipalityCode, correo: customer.email
  }, `Completa en Clientes los datos de ${customer.name}`)
  const isNit = customer.documentType === '31'
  return {
    id: isNit ? number : String(customer.nit).replace(/[.\s-]/g, ''), dv: isNit ? verificationDigit(number) : null,
    documentType: customer.documentType, isCompany: customer.personType === 'JURIDICA', name: customer.name,
    responsibility: customer.taxResponsibility || 'R-99-PN', chargesIva: customer.personType === 'JURIDICA',
    email: customer.email, phone: customer.phone, address: customer.address, city: customer.city, municipalityCode: customer.municipalityCode
  }
}

// Las facturas viejas guardan solo los pesos: la tarifa se reconoce por el valor.
function percentOf(net, tax, product, name, kind, saved) {
  if (tax === 0) return 0
  const rates = [saved, product?.taxPercent, ...(kind === 'INC' ? CONSUMPTION_RATES : [19, 5, 16])].filter((r) => r > 0)
  const found = rates.find((r) => Math.abs(round2((net * r) / 100) - tax) <= 0.02) ?? rates.find((r) => Math.abs((net * r) / 100 - tax) <= 1)
  if (!found) throw new Error(`El impuesto de «${name}» no corresponde a ninguna tarifa. Corrige la línea en la factura`)
  return found
}

function lineOf({ product, name, code, quantity, price, discount = 0, tax, excluded, taxKind, taxPercent, note }) {
  const net = round2(round2(quantity * price) - discount)
  if (net <= 0) throw new Error(`«${name}» queda en $0. La DIAN pide tratar los regalos y muestras de otra forma: quita esa línea o ponle su valor`)
  const kind = taxKind === 'INC' ? 'INC' : 'IVA'
  const percent = percentOf(net, tax, product, name, kind, taxPercent)
  return {
    description: name, code: product?.sku || code || 'SIN-CODIGO', unit: unitCode(product?.unit),
    quantity, price, discount, net, tax, percent, kind, note,
    // Lo que no hace parte de la base de un AIU no informa impuesto (regla FAX01).
    excluded: tax === 0 && (taxKind === 'NONE' || (excluded ?? product?.taxExcluded ?? false))
  }
}

const METHODS = { 1: '10', 2: '47', 3: '48', 4: '20' }
const PAID_WITH = { CASH: '10', TRANSFER: '47', CARD: '48', NEQUI: '47', DAVIPLATA: '47' }
const UNDEFINED_METHOD = '1'

export function resolutionOf(resolution, invoice, today) {
  const number = `${invoice.orderPrefix}-${invoice.orderId}`
  if (!resolution?.resolutionNumber || !resolution.validFrom || !resolution.validTo) {
    throw new Error(`La numeración ${invoice.orderPrefix} no tiene autorización de la DIAN. Complétala en Configuración → Numeración`)
  }
  if (resolution.kind === 'INVOICE' && !resolution.technicalKey) throw new Error(`A la numeración ${invoice.orderPrefix} le falta la clave técnica. Tráela en Configuración → Factura electrónica`)
  if (invoice.orderId < resolution.fromNumber || invoice.orderId > resolution.toNumber) throw new Error(`El número ${number} está por fuera del rango autorizado`)
  const from = toBusinessDay(resolution.validFrom.toISOString())
  const to = toBusinessDay(resolution.validTo.toISOString())
  if (today < from || today > to) throw new Error(`La autorización de la numeración ${invoice.orderPrefix} no está vigente hoy`)
  return { number: resolution.resolutionNumber, from, to, prefix: resolution.prefix, first: resolution.fromNumber, last: resolution.toNumber, technicalKey: resolution.technicalKey }
}

const text = (value, max) => String(value ?? '').trim().slice(0, max) || null

// La DIAN pide el objeto del contrato en la administración. Si el AIU no la
// trae por aparte, va en su primer renglón.
function withContract(details, aiu) {
  const first = aiu && (details.find((d) => d.product?.aiuConcept === 'ADMINISTRATION') ?? details.find((d) => d.product?.aiuConcept))
  return details.map((d) => ({ ...d, note: d === first ? contractNote(aiu) : null }))
}

/** `invoice` con details.product y payments. */
export async function invoiceSource(db, invoice, supplier, now, { customer } = {}) {
  if (invoice.openingBalanceId) throw new Error('Es un saldo inicial del programa anterior, no una factura de Bi360')
  // Un tiquete devuelto completo sigue siendo una venta que la DIAN debe conocer, con su nota.
  const returned = invoice.creditNotes?.length > 0
  if (invoice.status === 'CANCELLED' && !returned) throw new Error('La factura está anulada')
  if (invoice.status === 'DRAFT') throw new Error('La factura es un borrador: cámbiale el estado primero')
  const resolution = resolutionOf(await db.resolution.findFirst({ where: { prefix: invoice.orderPrefix } }), invoice, now.date)
  const lines = withContract(invoice.details, invoice.aiu).map((d) => lineOf({
    product: d.product, name: text(d.itemName || d.product?.name || d.descripcion, 600) ?? 'Producto', code: d.itemCode,
    quantity: Number(d.orderItemQuantity), price: Number(d.orderItemPrice), discount: Number(d.orderItemDesc ?? 0), tax: Number(d.orderItemIva ?? 0),
    taxKind: d.taxKind, taxPercent: d.taxPercent, note: d.note
  }))
  if (!lines.length) throw new Error('La factura no tiene productos')
  const discount = Number(invoice.orderTotalDesc ?? 0)

  const total = lines.reduce((s, l) => s + l.net + l.tax, 0)
  if (Math.abs(total - Number(invoice.orderTotalAfterTax)) > 1) {
    throw new Error('Los totales de la factura no cuadran con sus líneas. Ábrela con Editar, guárdala de nuevo y vuelve a enviarla')
  }
  const isCredit = Number(invoice.plazoPago) > 0 || Number(invoice.paymentForms) > 1
  const due = invoice.dueDate ? toBusinessDay(invoice.dueDate.toISOString()) : now.date
  return {
    kind: 'INVOICE', number: `${invoice.orderPrefix}${invoice.orderId}`, ...now, supplier, customer: customer ?? await customerOf(db, invoice), resolution,
    lines, discount, isAiu: Boolean(invoice.aiu), note: text(invoice.note, 2000),
    isCredit, dueDate: due > now.date ? due : now.date,
    paymentMethod: METHODS[invoice.paymentMethods] ?? PAID_WITH[invoice.payments?.[0]?.method] ?? UNDEFINED_METHOD
  }
}

export async function creditNoteSource(db, note, supplier, reference, now, { customer } = {}) {
  if (note.details.some((d) => d.tax === null)) throw new Error('Esta nota se hizo antes de que las notas llevaran IVA y no se puede enviar')
  const lines = withContract(note.details, note.invoice.aiu).map((d) => lineOf({
    product: d.product, name: text(d.product.name, 300), quantity: Number(d.quantity), price: Number(d.price), tax: round2(d.tax),
    taxKind: d.taxKind, taxPercent: d.taxPercent, note: d.note
  }))
  const whole = lines.reduce((s, l) => s + l.net + l.tax, 0) >= Number(note.invoice.orderTotalAfterTax) - Number(note.invoice.orderTotalDesc) - 1
  return {
    kind: 'CREDIT_NOTE', number: `NC${note.id}`, ...now, supplier, customer: customer ?? await customerOf(db, note.invoice), reference, lines,
    reason: text(note.reason, 500), reasonCode: whole ? '2' : '1', isCredit: false, paymentMethod: UNDEFINED_METHOD
  }
}

const DEBIT_REASONS = [['1', /inter[eé]s|mora/i], ['2', /gasto|flete|transporte/i], ['3', /valor|precio/i]]

export async function debitNoteSource(db, note, supplier, reference, now, { customer } = {}) {
  const lines = note.details.map((d) => {
    const net = round2(Number(d.quantity) * Number(d.price))
    return lineOf({
      product: d.product, name: text(d.description, 300) ?? 'Cobro adicional', code: `ND${note.id}`,
      quantity: Number(d.quantity), price: Number(d.price), tax: round2((net * Number(d.taxPercent ?? 0)) / 100), excluded: true, taxKind: d.taxKind, taxPercent: d.taxPercent
    })
  })
  const words = `${note.concept ?? ''} ${note.reason}`
  return {
    kind: 'DEBIT_NOTE', number: `ND${note.id}`, ...now, supplier, customer: customer ?? await customerOf(db, note.invoice), reference, lines,
    reason: text(note.reason, 500), reasonCode: DEBIT_REASONS.find(([, pattern]) => pattern.test(words))?.[0] ?? '4', isCredit: false, paymentMethod: UNDEFINED_METHOD
  }
}

// Numeración que la DIAN presta a todas las empresas para el set de pruebas.
const TEST_RESOLUTION = {
  number: '18760000001', from: '2019-01-19', to: '2030-01-19', prefix: 'SETP', first: 990000000, last: 995000000,
  technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c'
}

export function testSource({ kind, sequence, supplier, reference, now }) {
  const price = 10000 + (sequence % 90) * 1000
  const quantity = 1 + (sequence % 3)
  const net = price * quantity
  const base = {
    kind, ...now, supplier, customer: FINAL_CONSUMER, isCredit: false, paymentMethod: '10',
    lines: [{ description: 'Producto de prueba', code: 'PRUEBA', unit: '94', quantity, price, discount: 0, net, tax: round2(net * 0.19), percent: 19, excluded: false }]
  }
  if (kind === 'INVOICE') return { ...base, number: `SETP${TEST_RESOLUTION.first + sequence}`, resolution: TEST_RESOLUTION, note: 'Factura del set de pruebas' }
  const credit = kind === 'CREDIT_NOTE'
  return { ...base, number: `${credit ? 'NC' : 'ND'}${sequence}`, reference, reason: 'Set de pruebas', reasonCode: credit ? '1' : '4' }
}
