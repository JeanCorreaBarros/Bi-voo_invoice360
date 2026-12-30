import PDFDocument from 'pdfkit'
import { formatDay } from '../../lib/dates.js'
import { NIT, splitNit, verificationDigit } from '../../lib/parties.js'
import { addWatermark, companyLogo } from '../invoice-pdf/invoice-pdf.service.js'
import { formatMoney } from '../invoice-pdf/templates/shared.js'

const BLUE = '#0E477B'
const LEFT = 50
const WIDTH = 512
const BOTTOM = 740

const percentText = (value) => `${Number(value).toLocaleString('es-CO', { maximumFractionDigits: 4 })}%`
const idOf = ({ nit, dv, documentType }) => {
  const number = splitNit(nit)
  const digit = dv || number.dv || (documentType === NIT ? verificationDigit(nit) : null)
  return digit && number.number ? `${number.number}-${digit}` : nit || 'sin documento'
}

/** Certificado de retenciones: quién retuvo, a quién, por qué, cuánto y dónde se consignó. */
export function renderCertificate({ from, to, sections, supplier, company }) {
  const doc = new PDFDocument({ size: 'LETTER', margin: LEFT })
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject)
  })
  let logo = companyLogo(company)
  try { if (logo) addWatermark(doc, logo) } catch { logo = null }

  doc.rect(0, 0, doc.page.width, 64).fill(BLUE)
  const title = sections.length === 1 ? `Certificado de ${sections[0].title}` : 'Certificado de retenciones'
  doc.fillColor('white').font('Helvetica-Bold').fontSize(16).text(title, LEFT, 24, { width: WIDTH }).fillColor('black')

  let y = 82
  if (logo) doc.image(logo, LEFT, y, { fit: [90, 64] })
  const line = (text, { size = 10, bold = false, x = LEFT, width = WIDTH, align = 'left', gap = 3 } = {}) => {
    if (!text) return
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).text(text, x, y, { width, align })
    y = doc.y + gap
  }
  const beside = logo ? { x: LEFT + 105, width: WIDTH - 105 } : {}
  line('Agente retenedor', { ...beside, size: 9 })
  line(company?.businessName || company?.tradeName || 'Falta la razón social en Configuración', { ...beside, size: 13, bold: true })
  line(company && `NIT: ${idOf({ ...company, documentType: NIT })}`, beside)
  line([company?.address, company?.city].filter(Boolean).join(', '), beside)
  line([company?.phone, company?.email].filter(Boolean).join(' · '), beside)

  y = Math.max(y, 156) + 10
  const top = y
  y += 10
  const inBox = { x: LEFT + 12, width: WIDTH - 24 }
  line('Se le practicó la retención a', { ...inBox, size: 9 })
  line(supplier.name, { ...inBox, size: 12, bold: true })
  line([`Documento: ${idOf(supplier)}`, supplier.address].filter(Boolean).join('   '), inBox)
  y += 6
  doc.roundedRect(LEFT, top, WIDTH, y - top, 6).stroke('#d1d5db')
  y += 12
  line(`Periodo: del ${formatDay(from)} al ${formatDay(to)}. Año gravable ${from.slice(0, 4)}${from.slice(0, 4) === to.slice(0, 4) ? '' : ` a ${to.slice(0, 4)}`}.`, { gap: 12 })

  const columns = [[LEFT + 8, 210, 'left'], [LEFT + 222, 100, 'right'], [LEFT + 326, 60, 'right'], [LEFT + 390, 114, 'right']]
  const row = (values, bold) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
    values.forEach((value, i) => doc.text(value, columns[i][0], y, { width: columns[i][1], align: columns[i][2] }))
    y += 18
  }
  const room = (height) => { if (y + height > BOTTOM) { doc.addPage(); y = 50 } }
  for (const section of sections) {
    room(60 + section.rows.length * 18)
    line(section.title, { size: 12, bold: true, gap: 6 })
    doc.rect(LEFT, y, WIDTH, 20).fill('#f3f4f6').fillColor('black')
    y += 5
    row(['Concepto', section.kind === 'reteiva' ? 'IVA' : 'Valor sujeto', 'Tarifa', 'Valor retenido'], true)
    y += 2
    for (const r of section.rows) row([r.concept, `$${formatMoney(r.base)}`, percentText(r.percent), `$${formatMoney(r.amount)}`])
    doc.moveTo(LEFT, y - 3).lineTo(LEFT + WIDTH, y - 3).stroke('#e5e7eb')
    y += 3
    row([`Total ${section.title}`, '', '', `$${formatMoney(section.total)}`], true)
    y += 8
  }

  room(125)
  line(company?.city && `Ciudad donde se consignó lo retenido: ${company.city}`)
  line(`Expedido el ${formatDay(new Date())}`, { gap: 44 })
  doc.moveTo(LEFT, y).lineTo(LEFT + 230, y).stroke('#6b7280')
  y += 6
  line('Firma del agente retenedor', { size: 9 })
  if (company?.personType !== 'NATURAL') line('Las personas jurídicas pueden entregarlo impreso por computador, sin firma autógrafa (Decreto 836 de 1991, artículo 10).', { size: 8 })
  doc.end()
  return finished
}
