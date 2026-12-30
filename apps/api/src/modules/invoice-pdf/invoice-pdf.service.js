import PDFDocument from 'pdfkit'
import fs from 'fs'
import path from 'path'
import { generateQR } from './utils/qr.generator.js'
import { modernTemplate } from './templates/modern.template.js'
import { dianTemplate } from './templates/dian.template.js'
import { listInvoiceAccounts } from '../treasury/bankAccount.service.js'
import { resolutionText } from '../resolution/resolution.service.js'
import { softwareMaker } from '../dian/posSource.js'
import { loadRepresentation } from '../dian/representation.js'
import { getInvoiceDocument } from '../electronicInvoicing/electronicInvoicing.service.js'

// Marca de agua suave con el logo de la empresa.
export function addWatermark(doc, logo) {
  const width = 450
  doc.save()
  doc.opacity(0.06)
  doc.image(logo, (doc.page.width - width) / 2, (doc.page.height - width) / 2, { width })
  doc.restore()
}

// El logo de ESTA empresa. PDFKit solo entiende PNG y JPG: con otro formato la
// factura sale sin logo en vez de fallar.
export function companyLogo(company) {
  if (!company?.logo) return null
  const file = path.join(process.cwd(), 'uploads', 'company', path.basename(company.logo))
  return /\.(png|jpe?g)$/i.test(file) && fs.existsSync(file) ? file : null
}

/** La factura con todo lo que se imprime o se manda por correo. */
export async function loadInvoiceForDocument(db, invoiceId) {
  const id = Number(invoiceId)
  const invoice = Number.isInteger(id) && await db.invoice.findUnique({
    where: { id },
    include: { details: { include: { product: true }, orderBy: { id: 'asc' } } }
  })
  if (!invoice) throw new Error('Factura no encontrada')

  const [company, accounts, resolution, document, contingency] = await Promise.all([
    db.companyProfile.findFirst(),
    listInvoiceAccounts(db),
    db.resolution.findFirst({ where: { prefix: invoice.orderPrefix } }),
    getInvoiceDocument(db, id),
    db.dianDocument.findFirst({ where: { invoiceId: id, isTest: false, isContingency: true, status: 'PENDING' }, select: { id: true } })
  ])
  invoice.company = company
  invoice.paymentAccounts = ['PAID', 'CANCELLED'].includes(invoice.status) ? [] : accounts
  invoice.dian = document.registered ? { cufe: document.cufe, number: document.number, ...(document.documentId ? await loadRepresentation(db, document.documentId) : {}) } : null
  // El tiquete en contingencia vale con su CUDE aunque la DIAN todavía no haya contestado.
  if (!invoice.dian && contingency) invoice.dian = await loadRepresentation(db, contingency.id)
  if (invoice.dian) invoice.maker = await softwareMaker()
  // Facturas hechas antes de escribir la autorización: vale la actual si las cubre.
  if (!invoice.resolutionInfo && resolution && !invoice.openingBalanceId
    && invoice.orderId >= resolution.fromNumber && invoice.orderId <= resolution.toNumber) {
    invoice.resolutionInfo = resolutionText(resolution)
  }
  return invoice
}

export async function renderInvoicePDF(invoice, style = 'modern') {
  const doc = new PDFDocument({ size: 'LETTER', margin: 40 })
  // Se recogen los datos desde ya: con varias páginas, esperar al final bloquea.
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  const qrImage = invoice.dian
    && await generateQR(invoice.dian.qr ?? `https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=${invoice.dian.cufe}`)
  let logo = companyLogo(invoice.company)
  try {
    if (logo) addWatermark(doc, logo)
  } catch {
    logo = null // archivo dañado o con extensión equivocada
  }

  const template = style === 'dian' ? dianTemplate : modernTemplate
  template(doc, invoice, logo, qrImage)
  doc.end()
  return finished
}
