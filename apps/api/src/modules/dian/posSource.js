import { splitNit, verificationDigit } from '../../lib/parties.js'
import { platformDb } from '../../lib/db.js'
import { colombianNow, FINAL_CONSUMER, creditNoteSource, debitNoteSource, invoiceSource } from './source.js'

// Tiquete de máquina registradora con sistema P.O.S. y sus notas de ajuste
// (Resolución 165 de 2023, anexo técnico 1.0 de documentos equivalentes).

export const TICKET_NAME = 'Documento equivalente electrónico tiquete de máquina registradora con sistema P.O.S.'

/** Quién hizo el programa: va en cada tiquete y es igual para todas las empresas. */
export const softwareMaker = () => platformDb.softwareMaker.findUnique({ where: { id: 1 } })

// En el mostrador basta con el documento y el nombre: lo que falte del cliente
// no detiene el tiquete.
async function buyerOf(db, invoice) {
  const written = invoice.orderReceiverNit?.trim()
  const { number, dv } = splitNit(written)
  if (!number || /^2{10,12}$/.test(number)) return FINAL_CONSUMER
  const customer = await db.customer.findFirst({ where: { nit: { in: [written, number, `${number}-${dv ?? verificationDigit(number)}`] } } })
  const documentType = customer?.documentType ?? (dv || /^[89]\d{8}$/.test(number) ? '31' : '13')
  const isNit = documentType === '31'
  return {
    id: isNit ? number : written.replace(/[.\s-]/g, ''), dv: isNit ? verificationDigit(number) : null, documentType,
    isCompany: customer?.personType ? customer.personType === 'JURIDICA' : isNit, name: customer?.name ?? invoice.orderReceiverName,
    responsibility: customer?.taxResponsibility || 'R-99-PN', chargesIva: false, email: customer?.email, phone: customer?.phone,
    ...(customer?.address && customer.municipalityCode ? { address: customer.address, city: customer.city, municipalityCode: customer.municipalityCode } : {})
  }
}

export const REGISTER_DEFAULTS = { plate: 'CAJA-1', type: 'Caja principal' }
const registerOf = (settings, company) => ({
  plate: settings?.registerPlate || REGISTER_DEFAULTS.plate, type: settings?.registerType || REGISTER_DEFAULTS.type,
  location: settings?.registerLocation || company.address
})

export async function ticketSource(db, invoice, { supplier, maker }, now) {
  const customer = await buyerOf(db, invoice)
  const [source, settings, cashier] = await Promise.all([
    invoiceSource(db, invoice, supplier, now, { customer }),
    db.posSettings.findUnique({ where: { id: 1 } }),
    db.user.findUnique({ where: { id: invoice.userId }, select: { name: true } })
  ])
  return {
    ...source, kind: 'POS_TICKET', maker, buyer: { code: customer.id, name: customer.name, points: '0' },
    register: { ...registerOf(settings, supplier), cashier: cashier?.name ?? 'Cajero', code: String(invoice.id) }
  }
}

export async function ticketNoteSource(db, kind, note, supplier, reference, now) {
  const build = kind === 'CREDIT_NOTE' ? creditNoteSource : debitNoteSource
  const source = await build(db, note, supplier, reference, now, { customer: await buyerOf(db, note.invoice) })
  // La tabla de motivos es una sola: un cobro adicional es ajuste de precio u otro.
  return kind === 'CREDIT_NOTE' ? { ...source, kind: 'POS_CREDIT' } : { ...source, kind: 'POS_DEBIT', reasonCode: source.reasonCode === '3' ? '4' : '5' }
}

// La del ejemplo oficial. Se puede cambiar en Configuración por la que muestre el portal.
export const POS_TEST_NUMBERING = { number: '18760000001', prefix: 'EPOS', first: 1, last: 1000, from: '2022-01-01', to: '2030-01-01' }

export function ticketTestSource({ kind, sequence, supplier, maker, reference, numbering, now = colombianNow() }) {
  const price = 10000 + (sequence % 90) * 1000
  const net = price * (1 + (sequence % 3))
  const base = {
    kind, ...now, supplier, customer: FINAL_CONSUMER, isCredit: false, paymentMethod: '10',
    lines: [{ description: 'Producto de prueba', code: 'PRUEBA', unit: '94', quantity: 1 + (sequence % 3), price, discount: 0, net, tax: Math.round(net * 0.19), percent: 19, excluded: false }]
  }
  if (kind === 'POS_TICKET') {
    return {
      ...base, number: `${numbering.prefix}${numbering.first + sequence - 1}`, resolution: numbering, note: 'Tiquete del set de pruebas', maker,
      buyer: { code: FINAL_CONSUMER.id, name: FINAL_CONSUMER.name, points: '0' },
      register: { ...registerOf(null, supplier), cashier: 'Cajero de prueba', code: String(sequence) }
    }
  }
  const credit = kind === 'POS_CREDIT'
  return { ...base, number: `${credit ? 'NCP' : 'NDP'}${sequence}`, reference, reason: 'Set de pruebas', reasonCode: credit ? '1' : '5' }
}
