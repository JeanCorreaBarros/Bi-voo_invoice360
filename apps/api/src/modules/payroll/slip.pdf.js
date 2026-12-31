import PDFDocument from 'pdfkit'
import { formatDay } from '../../lib/dates.js'
import { splitNit, verificationDigit } from '../../lib/parties.js'
import { addWatermark, companyLogo } from '../invoice-pdf/invoice-pdf.service.js'
import { show } from './common.js'

const BLUE = '#0E477B'
const LEFT = 50
const WIDTH = 512
const BOTTOM = 745
const money = (v) => `$${Number(v).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`
const count = (v) => Number(v).toLocaleString('es-CO', { maximumFractionDigits: 2 })
const DOCUMENTS = { 12: 'T.I.', 13: 'C.C.', 22: 'C.E.', 41: 'Pasaporte', 47: 'P.E.P.', 48: 'P.P.T.' }

export const quantityOf = (l) => (!l.quantity ? '' : `${count(l.quantity)} ${l.unit === 'HOUR' ? (l.quantity === 1 ? 'hora' : 'horas') : l.quantity === 1 ? 'día' : 'días'}`)

/** Desprendible de pago: uno por página (o más, si tiene muchos renglones). */
export function renderSlips(slips, company) {
  const doc = new PDFDocument({ size: 'LETTER', margin: LEFT, autoFirstPage: false })
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject)
  })
  let logo = companyLogo(company)
  for (const slip of slips) {
    doc.addPage()
    try { if (logo) addWatermark(doc, logo) } catch { logo = null }
    page(doc, slip, company, logo)
  }
  doc.end()
  return finished
}

function page(doc, { run, person, lines, ...slip }, company, logo) {
  const final = run.kind === 'FINAL'
  doc.rect(0, 0, doc.page.width, 64).fill(BLUE)
  doc.fillColor('white').font('Helvetica-Bold').fontSize(16).text(final ? 'Liquidación de contrato de trabajo' : run.kind === 'REGULAR' ? 'Desprendible de pago de nómina' : `Desprendible de pago: ${run.kindName.toLowerCase()}`, LEFT, 17, { width: WIDTH })
  doc.font('Helvetica').fontSize(10).text(`Número ${run.number}${run.status === 'DRAFT' ? ' · BORRADOR, todavía no está aprobado' : run.status === 'VOID' ? ' · ANULADO' : ''}`, LEFT, 40, { width: WIDTH }).fillColor('black')

  let y = 80
  const line = (value, { size = 10, bold = false, x = LEFT, width = WIDTH, align = 'left', gap = 3 } = {}) => {
    if (!value) return
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).text(value, x, y, { width, align })
    y = doc.y + gap
  }
  if (logo) doc.image(logo, LEFT, y, { fit: [90, 56] })
  const beside = logo ? { x: LEFT + 105, width: WIDTH - 105 } : {}
  const nit = splitNit(company?.nit)
  line(company?.businessName || company?.tradeName || 'Falta la razón social en Configuración', { ...beside, size: 13, bold: true })
  line(company?.nit && `NIT: ${nit.number}-${company.dv || nit.dv || verificationDigit(company.nit)}`, beside)
  line([company?.address, company?.city, company?.phone].filter(Boolean).join(' · '), beside)

  y = Math.max(y, 138) + 8
  const top = y
  y += 9
  const half = (WIDTH - 36) / 2
  const pairs = [
    ['Empleado', person.name, 'Documento', `${DOCUMENTS[person.documentType] ?? ''} ${person.document}`],
    ['Cargo', person.position, person.integral ? 'Salario integral' : 'Sueldo mensual', money(person.salary)],
    ['Contrato', person.contractType, 'Ingreso', show(person.startDay)],
    final ? ['Retiro', `${show(run.to)}. ${run.final?.reasonName ?? ''}`, 'Fecha de pago', show(run.payDay)] : ['Periodo', `${show(run.from)} al ${show(run.to)}`, 'Fecha de pago', show(run.payDay)],
    ['EPS', person.eps, 'Pensión', person.pensionFund],
    ['Se consigna en', person.bankAccount && `${person.bankName ?? 'Banco'} ${person.bankAccountType === 'CORRIENTE' ? 'corriente' : 'ahorros'} ${person.bankAccount}`, null, null]
  ]
  for (const [a, b, c, d] of pairs) {
    if (!b && !d) continue
    const start = y
    let bottom = y
    for (const [label, value, x] of [[a, b, LEFT + 12], [c, d, LEFT + 24 + half]]) {
      if (!value) continue
      doc.font('Helvetica').fontSize(9.5).fillColor('#4b5563').text(`${label}: `, x, start, { width: half, continued: true }).fillColor('black').font('Helvetica-Bold').text(value)
      bottom = Math.max(bottom, doc.y)
    }
    y = bottom + 4
  }
  y += 5
  doc.roundedRect(LEFT, top, WIDTH, y - top, 6).stroke('#d1d5db')
  y += 14

  const room = (height) => { if (y + height > BOTTOM) { doc.addPage(); y = 50 } }
  const table = (title, side, total, name) => {
    const rows = lines.filter((l) => l.side === side)
    if (!rows.length) return
    room(60)
    doc.rect(LEFT, y, WIDTH, 20).fill('#f3f4f6').fillColor('black').font('Helvetica-Bold').fontSize(10)
    doc.text(title, LEFT + 8, y + 5, { width: 280 }).text('Valor', LEFT + 390, y + 5, { width: 114, align: 'right' })
    y += 26
    for (const l of rows) {
      doc.font('Helvetica').fontSize(10)
      const height = doc.heightOfString(l.name, { width: 290 })
      room(height + 6)
      doc.text(l.name, LEFT + 8, y, { width: 290 }).fillColor('#4b5563').text(quantityOf(l) || (l.percent && side === 'DEDUCT' ? `${count(l.percent)}%` : ''), LEFT + 302, y, { width: 84, align: 'right' }).fillColor('black').text(money(l.amount), LEFT + 390, y, { width: 114, align: 'right' })
      y += height + 5
    }
    if (total !== undefined) {
      room(20)
      doc.moveTo(LEFT, y).lineTo(LEFT + WIDTH, y).stroke('#e5e7eb')
      y += 5
      doc.font('Helvetica-Bold').text(name, LEFT + 8, y, { width: 290 }).text(money(total), LEFT + 390, y, { width: 114, align: 'right' })
      y += 24
    } else y += 8
  }
  table('Lo que gana', 'EARN', slip.earned, 'Total ganado')
  table('Lo que se le descuenta', 'DEDUCT', slip.deducted, 'Total descontado')
  table('Se consigna en el fondo de cesantías', 'FUND')

  room(final ? 150 : 110)
  doc.roundedRect(LEFT, y, WIDTH, 32, 6).fill(BLUE)
  doc.fillColor('white').font('Helvetica-Bold').fontSize(13).text('Total que recibe', LEFT + 12, y + 10, { width: 250 }).text(money(slip.net), LEFT + 262, y + 10, { width: 238, align: 'right' }).fillColor('black')
  y += 44
  if (final) line('Con este pago quedan liquidados el sueldo y las prestaciones hasta la fecha de retiro. Los derechos ciertos del trabajador no se pierden por firmar este documento.', { size: 8.5, gap: 8 })
  y += 34
  for (const [x, label] of [[LEFT, final ? 'Firma del empleador' : 'Elaboró'], [LEFT + 282, 'Firma del trabajador']]) {
    doc.moveTo(x, y).lineTo(x + 230, y).stroke('#6b7280')
    doc.font('Helvetica').fontSize(9).text(label, x, y + 5, { width: 230 })
  }
  y += 22
  line(`Impreso el ${formatDay(new Date())}`, { size: 8 })
}
