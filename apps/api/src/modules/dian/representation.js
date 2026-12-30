import { generateQR } from '../invoice-pdf/utils/qr.generator.js'
import { renderDocumentPDF } from '../salesDocuments/salesDocument.pdf.js'
import { makerLine } from '../invoice-pdf/templates/shared.js'
import { softwareMaker } from './posSource.js'
import { portalUrl } from './codes.js'
import { zip } from './dian.service.js'
import { colombianNow } from './source.js'
import { readTag } from './xml.js'

const TYPE_CODES = { INVOICE: '01', CREDIT_NOTE: '91', DEBIT_NOTE: '92', POS_TICKET: '20', POS_CREDIT: '94', POS_DEBIT: '93' }

/** Lo que la DIAN exige imprimir de un documento aceptado. */
export async function loadRepresentation(db, documentId) {
  const record = await db.dianDocument.findUnique({ where: { id: documentId } })
  const date = record.responseXml && readTag(record.responseXml, 'IssueDate')
  const time = record.responseXml && readTag(record.responseXml, 'IssueTime')
  const issued = colombianNow(record.issuedAt)
  return {
    issued: `${issued.date.split('-').reverse().join('/')} ${issued.time.slice(0, 8)}`,
    contingency: record.isContingency && record.status === 'PENDING',
    documentId, number: record.number, cufe: record.uuid, kind: record.kind,
    qr: readTag(record.xml, 'QRCode') ?? portalUrl(record.environment, record.uuid),
    validated: date ? `${date.split('-').reverse().join('/')}${time ? ` a las ${time.slice(0, 5)}` : ''}` : null
  }
}

/** Correo con el formato de la DIAN. Sin contenedor va el XML firmado y la respuesta aparte. */
export async function deliveryPackage(db, documentId, company, pdf) {
  const r = await db.dianDocument.findUnique({ where: { id: documentId } })
  const files = r.attachedXml
    ? [{ name: `ad${r.fileName.slice(2)}.xml`, content: r.attachedXml }]
    : [{ name: `${r.fileName}.xml`, content: r.xml }, ...(r.responseXml ? [{ name: `ar${r.fileName.slice(2)}.xml`, content: r.responseXml }] : [])]
  const plain = (value) => String(value ?? '').replace(/;/g, ',')
  return {
    subject: [company.nit, company.businessName, r.number, TYPE_CODES[r.kind], company.tradeName || company.businessName].map(plain).join(';'),
    attachments: [{ filename: `${r.number}.zip`, content: await zip([...files, { name: `${r.number}.pdf`, content: pdf }]) }]
  }
}

export const markEmailed = (db, documentId, email) =>
  db.dianDocument.update({ where: { id: documentId }, data: { emailedAt: new Date(), emailedTo: email } })

/** PDF de una nota crédito o débito, con su CUDE si la DIAN ya la aceptó. */
export async function renderNote(db, kind, id) {
  const credit = kind === 'CREDIT_NOTE'
  const note = await db[credit ? 'creditNote' : 'debitNote'].findUnique({
    where: { id }, include: { invoice: true, details: { include: { product: true }, orderBy: { id: 'asc' } } }
  })
  if (!note) throw new Error('Nota no encontrada')
  const [company, accepted] = await Promise.all([
    db.companyProfile.findFirst(),
    db.dianDocument.findFirst({ where: { [credit ? 'creditNoteId' : 'debitNoteId']: id, status: 'ACCEPTED' } })
  ])
  const lines = note.details.map((d) => {
    const quantity = Number(d.quantity)
    const net = Math.round(quantity * Number(d.price) * 100) / 100
    const tax = credit ? Number(d.tax ?? 0) : Math.round(net * Number(d.taxPercent ?? 0)) / 100
    const taxPercent = Number(d.taxPercent ?? (net > 0 ? Math.round((tax / net) * 100) : 0))
    return { name: credit ? d.product.name : d.description, quantity, price: Number(d.price), discount: 0, taxPercent, taxKind: d.taxKind, net, tax, total: net + tax }
  })
  const sum = (key) => lines.reduce((s, l) => s + l[key], 0)
  const invoice = note.invoice
  const code = `${credit ? 'NC' : 'ND'}${note.id}`
  const official = accepted && await loadRepresentation(db, accepted.id)
  const maker = official && await softwareMaker()
  const pdf = await renderDocumentPDF({
    code, date: note.createdAt.toISOString(), source: { code: `factura ${invoice.orderPrefix}-${invoice.orderId}` },
    customerName: invoice.orderReceiverName, customerNit: invoice.orderReceiverNit, customerPhone: invoice.orderReceiverPhone,
    customerAddress: invoice.orderReceiverAddress, customerEmail: invoice.orderReceiverEmail,
    lines, subtotal: sum('net'), discount: 0, tax: sum('tax'), total: sum('net') + sum('tax'), note: note.reason
  }, company, [], {
    title: credit ? 'Nota crédito' : 'Nota débito',
    dian: official && {
      qr: await generateQR(official.qr),
      lines: [official.kind.startsWith('POS') ? `Nota de ajuste ${credit ? 'crédito' : 'débito'} al documento equivalente electrónico No. ${official.number}` : `${credit ? 'Nota crédito' : 'Nota débito'} electrónica No. ${official.number}`, `Expedida el ${official.issued}`, official.validated && `Validada por la DIAN el ${official.validated}`, makerLine(maker), `CUDE: ${official.cufe}`].filter(Boolean)
    }
  })
  return { code, pdf, company, invoice, total: sum('net') + sum('tax'), documentId: accepted?.id ?? null }
}
