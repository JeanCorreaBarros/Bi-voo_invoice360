import ExcelJS from 'exceljs'
import PDFDocument from 'pdfkit'

const MARGIN = 40
const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fileName = (title) => title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_')
const companyLines = (company) => [company?.businessName, company?.nit && `NIT ${company.nit}${company.dv && !String(company.nit).includes('-') ? `-${company.dv}` : ''}`].filter(Boolean)

/** Cualquier estado que devuelva statement.service, con el nombre de la empresa y espacio para las firmas. */
export function sendStatementPdf(res, data, company) {
  const doc = new PDFDocument({ margin: MARGIN, size: 'LETTER', layout: data.columns.length > 1 ? 'landscape' : 'portrait' })
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename=${fileName(data.title)}.pdf`)
  doc.pipe(res)

  const width = doc.page.width - MARGIN * 2
  const valueWidth = 105
  const labelWidth = width - valueWidth * data.columns.length
  const room = (height) => { if (doc.y + height > doc.page.height - MARGIN) doc.addPage() }
  const line = (label, values, { bold = false, rule = false } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
    const height = Math.max(doc.heightOfString(label, { width: labelWidth - 10 }), 11)
    room(height + 6)
    const y = doc.y
    if (rule) doc.moveTo(MARGIN, y - 2).lineTo(MARGIN + width, y - 2).lineWidth(0.5).strokeColor('#9ca3af').stroke()
    doc.fillColor('#111827').text(label, MARGIN, y, { width: labelWidth - 10 })
    values.forEach((v, i) => doc.text(typeof v === 'number' ? money(v) : v, MARGIN + labelWidth + valueWidth * i, y, { width: valueWidth, align: 'right' }))
    doc.x = MARGIN
    doc.y = y + height + 5
  }

  const [name, nit] = companyLines(company)
  if (name) doc.font('Helvetica-Bold').fontSize(12).text(name, { align: 'center' })
  if (nit) doc.font('Helvetica').fontSize(9).text(nit, { align: 'center' })
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(15).text(data.title, { align: 'center' })
  doc.font('Helvetica').fontSize(9).text(`${data.subtitle}. Valores en pesos colombianos`, { align: 'center' }).moveDown(1.2)

  if (data.columns.length > 1) line('', data.columns, { bold: true })
  for (const r of data.rows) {
    if (r.kind === 'section') { doc.y += 6; room(40); line(r.label, [], { bold: true }) } else line(`${r.code ? `${r.code}  ` : ''}${r.label}`, r.values, { bold: r.kind === 'total', rule: r.kind === 'total' })
  }
  doc.font('Helvetica').fontSize(8).fillColor('#4b5563')
  for (const note of data.notes) { room(30); doc.moveDown(0.6).text(note, MARGIN, doc.y, { width }) }

  room(90)
  const y = doc.y + 55
  const half = width / 2
  ;['Representante legal', 'Contador público'].forEach((who, i) => {
    const x = MARGIN + half * i + 20
    doc.moveTo(x, y).lineTo(x + half - 40, y).lineWidth(0.5).strokeColor('#6b7280').stroke()
    doc.fillColor('#111827').fontSize(9).text(who, x, y + 5, { width: half - 40, align: 'center' })
  })
  doc.end()
}

export async function sendStatementExcel(res, data, company) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(data.title.replace('Estado de ', '').slice(0, 31))
  sheet.columns = [{ width: 12 }, { width: 58 }, ...data.columns.map(() => ({ width: 20, style: { numFmt: '#,##0.00' } }))]
  for (const text of [...companyLines(company), data.title, data.subtitle]) sheet.addRow([text]).font = { bold: true }
  sheet.addRow([])
  sheet.addRow(['Cuenta', 'Concepto', ...data.columns]).font = { bold: true }
  for (const r of data.rows) {
    const added = sheet.addRow([r.code ?? '', r.label, ...r.values])
    if (r.kind !== 'row') added.font = { bold: true }
  }
  for (const note of data.notes) { sheet.addRow([]); sheet.addRow([note]) }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename=${fileName(data.title)}.xlsx`)
  await workbook.xlsx.write(res)
  res.end()
}
