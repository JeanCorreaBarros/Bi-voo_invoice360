import { isForeign, missingSupportData, splitNit, verificationDigit } from '../../lib/parties.js'
import { formatDay, toBusinessDay } from '../../lib/dates.js'
import { round2 } from './codes.js'
import { resolutionOf } from './source.js'
import { unitCode } from './ubl.js'

// Convierte un documento soporte o su nota de ajuste en lo que pide el XML.

const text = (value, max) => String(value ?? '').trim().slice(0, max) || null

export function vendorOf(supplier) {
  if (!supplier) throw new Error('Elige el vendedor en Proveedores: edita el documento y guárdalo de nuevo')
  const missing = missingSupportData(supplier)
  if (missing.length) throw new Error(`Completa los datos de ${supplier.name}: ${missing.join(', ')}`)
  const foreign = isForeign(supplier)
  const isNit = !foreign || supplier.documentType === '31'
  const { number } = splitNit(supplier.nit)
  return {
    id: isNit ? number : supplier.nit.replace(/[^\w]/g, ''), dv: isNit ? verificationDigit(number) : null, documentType: foreign ? supplier.documentType : '31',
    isForeign: foreign, country: supplier.country ?? 'CO', isCompany: supplier.personType === 'JURIDICA', name: supplier.name,
    responsibility: supplier.taxResponsibility || 'R-99-PN', chargesIva: false,
    address: supplier.address, city: supplier.city, municipalityCode: supplier.municipalityCode, postalCode: supplier.postalCode
  }
}

const lineOf = ({ detail, description, quantity, price, total, tax }) => {
  const taxed = detail.taxKind === 'IVA'
  return {
    description, code: detail.product?.sku || `DS${detail.supportDocumentId}-${detail.id}`, unit: unitCode(detail.product?.unit),
    quantity, price, discount: 0, net: total, tax: round2(tax), percent: detail.taxPercent ?? 0, excluded: !taxed
  }
}

// «Por operación» exige que la compra sea del mismo día; el «acumulado
// semanal», que no pase de seis días. Se deja uno de margen por la hora.
const WEEK = 5

/** Fecha de compra que se le informa a la DIAN, y la nota si la de verdad ya no la recibe. */
function periodOf(document, today, late) {
  const day = toBusinessDay(document.date.toISOString())
  const age = Math.round((Date.parse(today) - Date.parse(day)) / 86400000)
  if (age < 0) throw new Error('La fecha de la compra todavía no ha llegado')
  if (age === 0) return { period: { date: today, code: '1', name: 'Por operación' } }
  if (age <= WEEK) return { period: { date: day, code: '2', name: 'Acumulado semanal' } }
  if (!late) throw Object.assign(new Error(`La compra es del ${formatDay(day)} y la DIAN solo recibe las de los últimos días. Envíalo desde Documento Soporte, donde puedes confirmar que salga con la fecha de hoy`), { late: true })
  return { period: { date: today, code: '1', name: 'Por operación' }, note: `Compra realizada el ${formatDay(day)}.` }
}

/** `document` con supplier y details.product. */
export async function supportSource(db, document, company, now, { late } = {}) {
  if (!document.number) throw new Error('Falta la numeración de documento soporte. Agrégala en Configuración → Numeración')
  const resolution = resolutionOf(await db.resolution.findFirst({ where: { prefix: document.prefix } }), { orderPrefix: document.prefix, orderId: document.number }, now.date)
  const vendor = vendorOf(document.supplier)
  const { period, note } = periodOf(document, now.date, late)
  const due = document.dueDate ? toBusinessDay(document.dueDate.toISOString()) : now.date
  return {
    kind: 'SUPPORT_DOCUMENT', number: `${document.prefix}${document.number}`, ...now, supplier: company, vendor, resolution, period,
    lines: document.details.map((d) => lineOf({ detail: d, description: text(d.description, 600), quantity: d.quantity, price: d.price, total: d.total, tax: d.tax })),
    percents: { retefuente: document.retefuente, reteiva: document.reteiva },
    note: text([note, document.concept, document.note].filter(Boolean).join(' '), 2000),
    isCredit: document.isCredit, dueDate: due > now.date ? due : now.date, paymentMethod: document.paymentMethod
  }
}

/** `adjustment` con details.detail.product; `document`, el aceptado. */
export function adjustmentSource(adjustment, document, company, reference, now) {
  return {
    kind: 'SUPPORT_ADJUSTMENT', number: `NAS${adjustment.id}`, ...now, supplier: company, vendor: vendorOf(document.supplier), reference,
    lines: adjustment.details.map((d) => lineOf({ detail: d.detail, description: text(d.detail.description, 600), quantity: d.quantity, price: d.price, total: d.total, tax: d.tax })),
    reason: text(adjustment.reason, 500), reasonCode: adjustment.reasonCode, isCredit: false, paymentMethod: document.paymentMethod
  }
}

// Vendedor de los ejemplos oficiales de la DIAN: no es una compra real.
const TEST_VENDOR = {
  id: '1010195560', dv: verificationDigit('1010195560'), documentType: '31', isForeign: false, country: 'CO', isCompany: false, name: 'Vendedor de prueba',
  responsibility: 'R-99-PN', chargesIva: false, address: 'Calle 123', city: 'Arbeláez', municipalityCode: '25053', postalCode: '252007'
}

export function supportTestSource({ kind, sequence, company, reference, numbering, now }) {
  const price = 10000 + (sequence % 90) * 1000
  const quantity = 1 + (sequence % 3)
  const net = price * quantity
  const base = {
    kind, ...now, supplier: company, vendor: TEST_VENDOR, isCredit: false, paymentMethod: '10',
    lines: [{ description: 'Servicio de prueba', code: 'PRUEBA', unit: '94', quantity, price, discount: 0, net, tax: round2(net * 0.19), percent: 19, excluded: false }]
  }
  if (kind === 'SUPPORT_ADJUSTMENT') return { ...base, number: `NAS${sequence}`, reference, reason: 'Set de pruebas', reasonCode: '2' }
  return { ...base, number: `${numbering.prefix}${numbering.first + sequence - 1}`, resolution: numbering, period: { date: now.date, code: '1', name: 'Por operación' }, note: 'Documento del set de pruebas' }
}
