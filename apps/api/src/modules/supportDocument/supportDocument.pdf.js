import { isForeign, splitNit, verificationDigit } from '../../lib/parties.js'
import { withholdingAmounts } from '../../lib/withholdings.js'
import { loadRepresentation } from '../dian/representation.js'
import { generateQR } from '../invoice-pdf/utils/qr.generator.js'
import { renderDocumentPDF } from '../salesDocuments/salesDocument.pdf.js'
import { PAYMENT_METHODS, REASONS } from './supportDocument.service.js'
import { formatDay } from '../../lib/dates.js'

const LABELS = { retefuente: 'Retefuente', reteica: 'ReteICA', reteiva: 'ReteIVA' }
const withheldRows = (doc, amounts) => Object.keys(LABELS).filter((key) => amounts[key] > 0).map((key) => [`${LABELS[key]} ${doc[key]}%`, amounts[key]])

const vendorOf = (doc) => {
  const s = doc.supplier
  const number = splitNit(doc.supplierNit).number
  const isNit = s && (!isForeign(s) || s.documentType === '31')
  return {
    customerName: doc.supplierName, customerNit: isNit && number ? `${number}-${verificationDigit(number)}` : doc.supplierNit,
    customerPhone: s?.phone, customerAddress: [s?.address, s?.city].filter(Boolean).join(', '), customerEmail: s?.email
  }
}
const official = async (db, where, label) => {
  const accepted = await db.dianDocument.findFirst({ where: { ...where, status: 'ACCEPTED' } })
  if (!accepted) return null
  const r = await loadRepresentation(db, accepted.id)
  return { qr: await generateQR(r.qr), everyPage: true, lines: [`${label} No. ${r.number}`, r.validated && `Validado por la DIAN el ${r.validated}`, `CUDS: ${r.cufe}`].filter(Boolean) }
}
// Los de antes tenían un solo IVA: se reparte como se cobró.
const taxOfLine = (doc, d) => d.taxKind
  ? { taxKind: d.taxKind, taxPercent: d.taxPercent, tax: d.tax }
  : { taxKind: doc.tax > 0 ? 'IVA' : 'NONE', taxPercent: doc.subtotal > 0 ? Math.round((doc.tax / doc.subtotal) * 100) : 0, tax: doc.subtotal > 0 ? (doc.tax * d.total) / doc.subtotal : 0 }

export async function renderSupportDocument(db, id) {
  const doc = Number.isInteger(id) ? await db.supportDocument.findUnique({ where: { id }, include: { supplier: true, details: { include: { product: true }, orderBy: { id: 'asc' } } } }) : null
  if (!doc) throw new Error('Documento soporte no encontrado')
  const code = doc.number ? `${doc.prefix}-${doc.number}` : `Borrador ${doc.id}`
  const payment = doc.isCredit ? `Crédito, vence el ${formatDay(doc.dueDate)}` : `Contado: ${PAYMENT_METHODS[doc.paymentMethod] ?? 'Efectivo'}`
  const pdf = await renderDocumentPDF({
    code, date: doc.date.toISOString(), status: doc.status, ...vendorOf(doc),
    lines: doc.details.map((d) => ({ name: d.description, quantity: d.quantity, price: d.price, discount: 0, total: d.total + taxOfLine(doc, d).tax, ...taxOfLine(doc, d) })),
    subtotal: doc.subtotal, discount: 0, total: doc.total, note: [doc.concept, doc.note, doc.resolutionInfo].filter(Boolean).join('\n')
  }, await db.companyProfile.findFirst(), [], {
    title: 'Documento soporte', about: 'Documento soporte en adquisiciones efectuadas a no obligados a facturar', facts: [payment], partyTitle: 'Vendedor',
    withheld: withheldRows(doc, withholdingAmounts(doc, { base: doc.subtotal, tax: doc.tax })), netLabel: 'Se le paga al vendedor',
    dian: await official(db, { supportDocumentId: id }, 'Documento soporte electrónico')
  })
  return { code, pdf }
}

export async function renderAdjustment(db, id) {
  const note = Number.isInteger(id) ? await db.supportAdjustment.findUnique({ where: { id }, include: { details: { include: { detail: true }, orderBy: { id: 'asc' } }, supportDocument: { include: { supplier: true } } } }) : null
  if (!note) throw new Error('Nota de ajuste no encontrada')
  const doc = note.supportDocument
  const code = `NAS${note.id}`
  const pdf = await renderDocumentPDF({
    code, date: note.createdAt.toISOString(), status: note.status, ...vendorOf(doc), source: { code: `documento ${doc.prefix}-${doc.number}` },
    lines: note.details.map((d) => ({ name: d.detail.description, quantity: d.quantity, price: d.price, discount: 0, taxKind: d.detail.taxKind, taxPercent: d.detail.taxPercent, tax: d.tax, total: d.total + d.tax })),
    subtotal: note.subtotal, discount: 0, total: note.total, note: `${REASONS[note.reasonCode]}. ${note.reason}`
  }, await db.companyProfile.findFirst(), [], {
    title: 'Nota de ajuste', about: 'Nota de ajuste al documento soporte en adquisiciones efectuadas a no obligados a facturar', partyTitle: 'Vendedor',
    withheld: withheldRows(doc, note), netLabel: 'Devuelve el vendedor',
    dian: await official(db, { supportAdjustmentId: id }, 'Nota de ajuste electrónica')
  })
  return { code, pdf }
}
