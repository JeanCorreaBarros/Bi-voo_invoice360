import PDFDocument from 'pdfkit'
import { aiuSummary } from '../../lib/aiu.js'
import { taxQuality } from '../../lib/parties.js'
import { formatDate, formatMoney, paymentBlock, taxRows } from '../invoice-pdf/templates/shared.js'
import { addWatermark, companyLogo } from '../invoice-pdf/invoice-pdf.service.js'
import { TYPES } from './salesDocument.service.js'

const BLUE = '#0E477B'
const LEFT = 40
const WIDTH = 532
const PAGE_END = 720

export const termText = (days) => (days ? `Crédito ${days} días` : 'Contado')

// «IVA 19%», «Cons. 8%» o una raya si no hace parte de la base (costo directo de un AIU).
const taxLabel = (line) => (line.taxKind === 'NONE' ? '—' : line.taxKind === 'INC' ? `Cons. ${line.taxPercent}%` : `IVA ${line.taxPercent}%`)

/** `withPrices: false` es la remisión que se entrega en bodega, sin valores. */
export async function renderDocumentPDF(document, company, accounts, { withPrices = true, title, dian, about, facts: moreFacts = [], partyTitle, withheld = [], netLabel, footnote } = {}) {
  // En el documento soporte la DIAN pide el código QR en todas las hojas.
  const everyPage = Boolean(dian?.everyPage)
  const BOTTOM = everyPage ? 640 : PAGE_END
  const doc = new PDFDocument({ size: 'LETTER', margin: LEFT, bufferPages: everyPage })
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject)
  })
  const isDelivery = document.type === 'DELIVERY_NOTE'

  let logo = companyLogo(company)
  try { if (logo) addWatermark(doc, logo) } catch { logo = null }

  doc.rect(0, 0, doc.page.width, 70).fill(BLUE)
  doc.fillColor('white').font('Helvetica-Bold').fontSize(18).text((title ?? TYPES[document.type].name).toUpperCase(), LEFT, 26)
  doc.text(document.code, LEFT, 26, { width: WIDTH, align: 'right' }).fillColor('black')

  if (logo) doc.image(logo, LEFT, 82, { fit: [100, 70] })
  let y = 84
  const centered = (value, size = 9, bold = false) => {
    if (!value) return
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).text(value, 150, y, { width: 270, align: 'center' })
    y = doc.y + 1
  }
  centered(company?.tradeName || company?.businessName, 12, true)
  if (company?.tradeName && company.businessName !== company.tradeName) centered(company.businessName, 10)
  centered(company?.nit && `NIT: ${company.nit}${company.dv ? `-${company.dv}` : ''}`)
  centered(taxQuality(company))
  centered([company?.address, company?.city].filter(Boolean).join(', '))
  centered([company?.phone, company?.email].filter(Boolean).join(' · '))

  doc.font('Helvetica').fontSize(9)
  const facts = [`Fecha: ${formatDate(document.date)}`]
  if (document.validUntil) facts.push(`Válida hasta: ${formatDate(document.validUntil)}`)
  if (withPrices && !title) facts.push(termText(document.paymentTermDays))
  if (document.source) facts.push(`Según ${document.source.code}`)
  if (document.seller) facts.push(`Vendedor: ${document.seller}`)
  facts.push(...moreFacts)
  let fy = 84
  for (const fact of facts) { doc.text(fact, 430, fy, { width: 142, align: 'right' }); fy = doc.y + 2 }

  // Cliente
  y = Math.max(y, fy, 158) + 8
  if (about) { doc.font('Helvetica-Bold').fontSize(9).text(about, LEFT, y, { width: WIDTH }); y = doc.y + 6 }
  const boxTop = y
  y += 9
  const row = (value, bold) => {
    if (!value) return
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9.5).text(value, LEFT + 10, y, { width: WIDTH - 20 })
    y = doc.y + 2
  }
  row(partyTitle ? `${partyTitle}: ${document.customerName}` : document.customerName, true)
  row([document.customerNit && `NIT o cédula: ${document.customerNit}`, document.customerPhone && `Teléfono: ${document.customerPhone}`].filter(Boolean).join('   '))
  row([document.customerAddress && `Dirección: ${document.customerAddress}`, document.customerEmail].filter(Boolean).join('   '))
  if (isDelivery) {
    row(document.deliveryAddress && `Entregar en: ${document.deliveryAddress}`)
    row(document.carrier && `Transporta: ${document.carrier}`)
  }
  y += 6
  doc.roundedRect(LEFT, boxTop, WIDTH, y - boxTop, 6).stroke('#d1d5db')
  y += 12

  // Productos
  const columns = withPrices
    ? [['Producto', 50, 200], ['Cant', 252, 48], ['Precio', 302, 72], ['Desc', 376, 62], ['Impuesto', 440, 50], ['Total', 492, 72]]
    : [['Producto', 50, 420], ['Cantidad', 472, 92]]
  const cells = (values, bold) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
    columns.forEach(([, x, width], i) => doc.text(values[i], x, y, { width, align: i ? 'right' : 'left' }))
  }
  const tableHeader = () => {
    doc.rect(LEFT, y, WIDTH, 22).fill('#f3f4f6').fillColor('black')
    y += 7; cells(columns.map((c) => c[0]), true); y += 21
  }
  const room = (height, header) => {
    if (y + height <= BOTTOM) return
    doc.addPage(); y = 50
    if (header) tableHeader()
  }
  tableHeader()
  for (const line of document.lines) {
    const name = [line.name, line.description].filter(Boolean).join('\n')
    doc.font('Helvetica').fontSize(9)
    const height = doc.heightOfString(name, { width: columns[0][2] })
    room(height, true)
    const quantity = line.quantity.toLocaleString('es-CO', { maximumFractionDigits: 2 })
    cells(withPrices
      ? [name, quantity, formatMoney(line.price), formatMoney(line.discount), taxLabel(line), formatMoney(line.total)]
      : [name, quantity])
    y += height + 7
  }
  doc.moveTo(LEFT, y).lineTo(LEFT + WIDTH, y).stroke('#e5e7eb')
  y += 14

  if (withPrices) {
    room(95)
    const total = (label, value, bold, sign = '') => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10)
      doc.text(label, 340, y, { width: 100 }).text(`${sign}$${formatMoney(value)}`, 440, y, { width: 124, align: 'right' })
      y += bold ? 20 : 15
    }
    total('Subtotal', document.subtotal)
    if (Number(document.discount) > 0) total('Descuentos', document.discount, false, '-')
    for (const [label, value] of taxRows(document.lines, { moneyOf: (l) => Number(l.tax) }).rows) total(label, value)
    total('Total', document.total, true)
    if (withheld.length) {
      room(20 + withheld.length * 15)
      for (const [label, value] of withheld) total(label, value, false, '-')
      doc.font('Helvetica-Bold').fontSize(10).text(netLabel, 300, y, { width: 140 })
        .text(`$${formatMoney(Number(document.total) - withheld.reduce((s, [, value]) => s + value, 0))}`, 440, y, { width: 124, align: 'right' })
      y += 18
    }
    y += 6
  }
  if (withPrices && document.aiu) {
    const taxable = document.lines.filter((l) => l.taxKind === 'IVA').reduce((s, l) => s + Number(l.price) * Number(l.quantity) - Number(l.discount), 0)
    const note = `Contrato con AIU: ${aiuSummary(document.aiu, taxable)}`
    doc.font('Helvetica').fontSize(9)
    room(doc.heightOfString(note, { width: WIDTH }) + 10)
    doc.text(note, LEFT, y, { width: WIDTH })
    y = doc.y + 10
  }
  if (dian && !everyPage) {
    room(130)
    doc.image(dian.qr, LEFT, y, { width: 90 })
    doc.font('Helvetica').fontSize(8).text(dian.lines.join('\n'), LEFT + 105, y + 8, { width: WIDTH - 105 })
    y += 102
  }
  if (document.note) {
    doc.font('Helvetica').fontSize(9)
    room(doc.heightOfString(document.note, { width: WIDTH }) + 14)
    doc.font('Helvetica-Bold').text('Notas', LEFT, y).font('Helvetica').text(document.note, LEFT, doc.y + 2, { width: WIDTH })
    y = doc.y + 12
  }
  if (isDelivery) {
    room(80)
    y += 45
    doc.moveTo(LEFT, y).lineTo(270, y).stroke('#6b7280').moveTo(340, y).lineTo(LEFT + WIDTH, y).stroke('#6b7280')
    doc.fontSize(9).text('Entrega', LEFT, y + 5).text('Recibe: nombre, cédula y fecha', 340, y + 5)
  } else if (document.type === 'PROFORMA') {
    room(40 + (accounts.length * 45))
    paymentBlock(doc, { company, paymentAccounts: accounts }, LEFT, y, WIDTH)
  }

  if (everyPage) {
    const { start, count } = doc.bufferedPageRange()
    for (let page = start; page < start + count; page++) {
      doc.switchToPage(page)
      // Sin margen de abajo, para que el pie no abra otra hoja.
      doc.page.margins.bottom = 0
      doc.moveTo(LEFT, 652).lineTo(LEFT + WIDTH, 652).stroke('#e5e7eb')
      doc.image(dian.qr, LEFT, 658, { width: 70 })
      doc.font('Helvetica').fontSize(8).fillColor('black').text(dian.lines.join('\n'), LEFT + 82, 666, { width: WIDTH - 82 })
      doc.text(`Hoja ${page - start + 1} de ${count}`, LEFT, 735, { width: WIDTH, align: 'right', lineBreak: false })
    }
  }
  doc.font('Helvetica').fontSize(8).fillColor('#4b5563')
  doc.text(dian ? '' : `${document.status === 'CANCELLED' ? 'ANULADA. ' : ''}${footnote ?? (title ? 'Documento interno. No ha sido transmitido a la DIAN.' : 'Este documento no es una factura.')}`, LEFT, 735, { width: WIDTH, lineBreak: false })
  doc.end()
  return finished
}
