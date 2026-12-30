import { aiuSummary, withholdingBase } from '../../../lib/aiu.js'
import { formatDay } from '../../../lib/dates.js'
import { taxQuality } from '../../../lib/parties.js'

export const formatDate = formatDay

export const formatMoney = (value) =>
  Number(value || 0).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Retenciones viejas guardan textos ("RTE00") en vez del porcentaje.
export const percent = (value) => Number(value) || 0

/** IVA y consumo por aparte, con la tarifa del consumo: la norma pide discriminarlo. */
export function taxRows(lines, { moneyOf = (l) => Number(l.orderItemIva || 0) } = {}) {
  let iva = 0
  const consumption = new Map()
  for (const line of lines) {
    if (line.taxKind === 'INC') consumption.set(line.taxPercent, (consumption.get(line.taxPercent) ?? 0) + moneyOf(line))
    else iva += moneyOf(line)
  }
  const rows = [...consumption].map(([rate, value]) => [`Consumo${rate ? ` ${rate} %` : ''}`, value])
  return { iva, rows: iva > 0 || rows.length === 0 ? [['IVA', iva], ...rows] : rows, totalLabel: rows.length ? 'Total con impuestos' : 'Total con IVA' }
}

/** Nota de los contratos con AIU: objeto y base del IVA. */
export function aiuLine(invoice) {
  if (!invoice.aiu) return null
  const taxable = invoice.details.filter((d) => d.taxKind === 'IVA').reduce((s, d) => s + Number(d.orderItemPrice) * Number(d.orderItemQuantity) - Number(d.orderItemDesc || 0), 0)
  return `Contrato: ${aiuSummary(invoice.aiu, taxable)}`
}

export function withheldOf(invoice, total, tax) {
  const base = withholdingBase(invoice.aiu, total)
  const of = (value, field) => Math.round(value * percent(invoice[field])) / 100
  return {
    retefuente: of(base, 'retencion'), reteica: of(base, 'reteica'), reteiva: of(tax, 'reteiva'), autoret: of(total, 'autoretencion')
  }
}

const ACCOUNT_TYPES = { AHORROS: 'Ahorros', CORRIENTE: 'Corriente', DEPOSITO: 'Depósito electrónico' }

/** Líneas de texto de una cuenta de cobro: las usan el PDF y el correo. */
export const accountLines = (a) => [
  `${a.bankName} · ${ACCOUNT_TYPES[a.accountType] ?? a.accountType} No. ${a.accountNumber}`,
  a.holderName && `Titular: ${a.holderName}${a.holderDocument ? ` · ${a.holderDocument}` : ''}`,
  a.paymentKey && `Llave: ${a.paymentKey}`
].filter(Boolean)

/** «Dónde pagar» y la nota al pie de la empresa. Devuelve dónde terminó. */
export function paymentBlock(doc, invoice, x, y, width) {
  const line = (text, { bold = false, gap = 2 } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9 : 8.5)
    doc.text(text, x, y, { width })
    y = doc.y + gap
  }
  if (invoice.paymentAccounts?.length) {
    line('PUEDES PAGAR EN', { bold: true, gap: 4 })
    for (const account of invoice.paymentAccounts) {
      accountLines(account).forEach((text) => line(text, { gap: 1 }))
      y += 4
    }
  }
  if (invoice.aiu) {
    line(aiuLine(invoice), { gap: 4 })
  }
  if (invoice.company?.invoiceFooter) {
    y += 2
    line(invoice.company.invoiceFooter)
  }
  doc.font('Helvetica')
  return y
}

/** Título del documento según lo que sea ante la DIAN. */
export const documentTitle = (invoice) => (!invoice.dian ? 'FACTURA DE VENTA' : invoice.dian.kind === 'POS_TICKET' ? 'TIQUETE POS ELECTRÓNICO' : 'FACTURA ELECTRÓNICA DE VENTA')

/** La DIAN pide el nombre del programa y el nombre y NIT de quien lo desarrolla. */
export const makerLine = (maker) => maker && `Software ${maker.softwareName}, desarrollado con el apoyo de ${maker.companyName}, NIT ${maker.nit}. Cada empresa responde por los documentos que expide.`

/** Datos de la empresa que vende, centrados. Lo que no esté escrito en Configuración no deja espacio. */
export function companyBlock(doc, company, x, y, width) {
  const line = (text, size = 8.5, bold = false) => {
    if (!text) return
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).text(text, x, y, { width, align: 'center' })
    y = doc.y + 0.5
  }
  if (!company) return
  line(company.tradeName || company.businessName, 12, true)
  if (company.tradeName && company.businessName !== company.tradeName) line(company.businessName, 9.5, true)
  line(company.nit && `NIT: ${company.nit}${company.dv ? `-${company.dv}` : ''}`)
  line(taxQuality(company))
  line([company.address, company.city].filter(Boolean).join(', '))
  line([company.phone && `Tel. ${company.phone}`, company.email].filter(Boolean).join(' · '))
}

/** «3,00 UND»: la norma pide la cantidad con su unidad de medida. */
export const quantityText = (item) => `${Number(item.orderItemQuantity || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 })}${item.product?.unit ? ` ${item.product.unit}` : ''}`

/** Código QR, CUFE y autorización: solo cuando de verdad existe ante la DIAN. */
export function dianFooter(doc, invoice, qrImage, pageWidth) {
  const { dian } = invoice
  doc.font('Helvetica').fontSize(8)
  if (dian) {
    doc.image(qrImage, 40, 622, { width: 85 })
    const ticket = dian.kind === 'POS_TICKET'
    doc.text([
      `${ticket ? 'Documento equivalente electrónico tiquete de máquina registradora con sistema P.O.S.' : 'Factura electrónica DIAN'} No. ${dian.number}`,
      dian.issued && `${ticket ? 'Expedido' : 'Expedida'} el ${dian.issued}`,
      dian.contingency ? 'Expedido en contingencia: se transmite a la DIAN cuando vuelva el servicio' : dian.validated && `${ticket ? 'Validado' : 'Validada'} por la DIAN el ${dian.validated}`,
      makerLine(invoice.maker)
    ].filter(Boolean).join('\n'), 135, 660, { width: pageWidth - 175 })
    doc.text(`${ticket ? 'CUDE' : 'CUFE'}: ${dian.cufe}`, 40, 733, { width: pageWidth - 80, lineBreak: false })
  } else {
    doc.text('Documento interno de cobro. No ha sido transmitido a la DIAN.', 40, 733, { width: pageWidth - 80, lineBreak: false })
  }
  if (invoice.resolutionInfo) doc.text(invoice.resolutionInfo, 40, 720, { width: pageWidth - 80, lineBreak: false })
}
