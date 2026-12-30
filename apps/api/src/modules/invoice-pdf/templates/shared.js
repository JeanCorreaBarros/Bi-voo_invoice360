import { aiuSummary, withholdingBase } from '../../../lib/aiu.js'
import { formatDay } from '../../../lib/dates.js'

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

/** Código QR, CUFE y autorización: solo cuando de verdad existe ante la DIAN. */
export function dianFooter(doc, invoice, qrImage, pageWidth) {
  doc.font('Helvetica').fontSize(8)
  if (invoice.resolutionInfo) doc.text(invoice.resolutionInfo, 40, 711, { width: pageWidth - 80, lineBreak: false })
  if (invoice.dian) {
    doc.image(qrImage, 40, 620, { width: 85 })
    doc.text(`Factura electrónica DIAN No. ${invoice.dian.number}${invoice.dian.validated ? ` · Validada por la DIAN el ${invoice.dian.validated}` : ''}`, 40, 722, { width: pageWidth - 80 })
    doc.text(`CUFE: ${invoice.dian.cufe}`, 40, 733, { width: pageWidth - 80, lineBreak: false })
  } else {
    doc.text('Documento interno de cobro. No ha sido transmitido a la DIAN.', 40, 722, { width: pageWidth - 80, lineBreak: false })
  }
}
