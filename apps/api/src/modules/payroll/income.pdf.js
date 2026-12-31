import PDFDocument from 'pdfkit'
import { fullName, today } from './common.js'
import { BOXES, companyId, totalIncome } from './income.service.js'

// Formulario 220 hecho por computador: conserva el orden, los números de casilla
// y los textos del oficial. Lo del trabajador va en blanco para que lo llene.

const L = 30
const W = 552
const LINE = '#6b7280'
const SOFT = '#e8eef5'
const thousand = (v) => (Math.round(v / 1000) * 1000).toLocaleString('es-CO')

export function renderCertificates({ year, company, people }) {
  const doc = new PDFDocument({ size: 'LETTER', margin: 0, autoFirstPage: false })
  const chunks = []
  const finished = new Promise((resolve, reject) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject) })
  for (const p of people) { doc.addPage(); page(doc, year, company, p) }
  doc.end()
  return finished
}

function page(doc, year, company, { employee, boxes, from, to }) {
  let y = 22
  const box = (x, w, h, label, value, { align = 'left', size = 8, fill } = {}) => {
    if (fill) doc.rect(x, y, w, h).fill(fill)
    doc.lineWidth(0.5).rect(x, y, w, h).stroke(LINE).fillColor('#374151').font('Helvetica').fontSize(5.6).text(label, x + 2.5, y + 2, { width: w - 5, height: 7, ellipsis: true, lineBreak: false })
    if (value === null || value === undefined || value === '') return
    let fit = size
    doc.font('Helvetica-Bold').fontSize(fit)
    while (fit > 5 && doc.widthOfString(String(value)) > w - 6) doc.fontSize(fit -= 0.5)
    doc.fillColor('black').text(String(value), x + 3, y + h - fit - 2.5, { width: w - 6, align, lineBreak: false })
  }
  const row = (h, cells) => { let x = L; for (const [w, label, value, options] of cells) { box(x, w, h, label, value, options); x += w } y += h }

  doc.lineWidth(0.5).rect(L, y, W, 34).stroke(LINE)
  doc.fillColor('black').font('Helvetica-Bold').fontSize(10.5).text('Certificado de Ingresos y Retenciones por Rentas de Trabajo y de Pensiones', L + 10, y + 6, { lineBreak: false })
  doc.fontSize(9).text(`Año gravable ${year}`, L + 10, y + 20, { lineBreak: false })
  doc.fontSize(24).text('220', L + W - 70, y + 6, { width: 60, align: 'right' })
  y += 34
  row(18, [[W / 2, 'Antes de diligenciar este formulario lea cuidadosamente las instrucciones', ''], [W / 2, '4. Número de formulario', '']])

  const natural = company.personType === 'NATURAL'
  const { number, dv } = companyId(company)
  // El nombre de una persona natural está escrito seguido: va completo en la razón social.
  row(19, [[130, '5. Número de Identificación Tributaria (NIT)', number], [30, '6. DV.', dv], [98, '7. Primer apellido', ''], [98, '8. Segundo apellido', ''], [98, '9. Primer nombre', ''], [98, '10. Otros nombres', '']])
  row(19, [[W, natural ? '11. Razón social (nombre completo del retenedor)' : '11. Razón social', company.businessName]])
  row(19, [[74, '24. Tipo de documento', employee.documentType], [98, '25. Número de identificación', employee.document], [95, '26. Primer apellido', employee.lastName], [95, '27. Segundo apellido', employee.secondLastName], [95, '28. Primer nombre', employee.firstName], [95, '29. Otros nombres', employee.otherNames]])
  const date = (d) => d.split('-').join(' / ')
  row(19, [[100, '30. Período de la certificación DE:', date(from)], [90, '31. A:', date(to)], [90, '32. Fecha de expedición', date(today())], [152, '33. Lugar donde se practicó la retención', company.city], [50, '34. Cód. Dpto.', company.municipalityCode.slice(0, 2)], [70, '35. Cód. Municipio', company.municipalityCode.slice(2)]])

  const head = (cells) => {
    doc.rect(L, y, W, 11).fill(SOFT)
    let x = L
    for (const [w, label, align = 'center'] of cells) { doc.lineWidth(0.5).rect(x, y, w, 11).stroke(LINE).fillColor('black').font('Helvetica-Bold').fontSize(7).text(label, x + 3, y + 2.5, { width: w - 6, align, lineBreak: false }); x += w }
    y += 11
  }
  const NAME = W - 134
  const amountRow = (code, name, value, { bold = false, h = 11.2 } = {}) => {
    if (bold) doc.rect(L, y, W, h).fill(SOFT)
    doc.lineWidth(0.4).rect(L, y, NAME, h).stroke(LINE).rect(L + NAME, y, 24, h).stroke(LINE).rect(L + NAME + 24, y, 110, h).stroke(LINE)
    let size = 7
    doc.fillColor('black').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size)
    while (doc.widthOfString(name) > NAME - 8) doc.fontSize(size -= 0.25)
    doc.text(name, L + 4, y + (h - size) / 2 + 0.3, { lineBreak: false })
    doc.fontSize(7).text(String(code), L + NAME, y + 2.6, { width: 24, align: 'center', lineBreak: false })
    doc.font('Helvetica-Bold').fontSize(7.5).text(thousand(value), L + NAME + 26, y + 2.4, { width: 104, align: 'right', lineBreak: false })
    y += h
  }
  const rounded = Object.fromEntries(Object.entries(boxes).map(([k, v]) => [k, Math.round(v / 1000) * 1000]))
  head([[NAME, 'Concepto de los Ingresos'], [134, 'Valor']])
  for (let b = 36; b <= 51; b++) amountRow(b, BOXES[b], boxes[b])
  amountRow(52, 'Total de ingresos brutos (Sume 36 a 51)', totalIncome(rounded), { bold: true })
  head([[NAME, 'Concepto de los aportes'], [134, 'Valor']])
  for (let b = 53; b <= 59; b++) amountRow(b, BOXES[b], boxes[b])
  amountRow(60, BOXES[60], boxes[60], { bold: true })
  row(19, [[W, 'Nombre del pagador o agente retenedor', company.businessName]])

  head([[W, 'Datos a cargo del trabajador o pensionado']])
  const parts = [W - 268, 24, 110, 24, 110]
  head([[parts[0], 'Concepto de otros ingresos'], [134, 'Valor recibido'], [134, 'Valor retenido']])
  const blankRow = (cells, h = 11) => {
    let x = L
    for (const [w, label, options = {}] of cells) {
      doc.lineWidth(0.4).rect(x, y, w, h).stroke(LINE)
      if (label) doc.fillColor('black').font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(options.size ?? 7).text(label, x + 3, y + 2.6, { width: w - 6, align: options.align ?? 'left', lineBreak: false })
      x += w
    }
    y += h
  }
  const other = [['Arrendamientos', 61, 68], ['Honorarios, comisiones y servicios', 62, 69], ['Intereses y rendimientos financieros', 63, 70], ['Enajenación de activos fijos', 64, 71], ['Loterías, rifas, apuestas y similares', 65, 72], ['Otros', 66, 73]]
  for (const [name, a, b] of other) blankRow([[parts[0], name], [24, String(a), { align: 'center' }], [110, ''], [24, String(b), { align: 'center' }], [110, '']])
  blankRow([[parts[0], 'Totales: (Valor recibido: Sume 61 a 66), (Valor retenido: Sume 68 a 73)', { bold: true }], [24, '67', { align: 'center' }], [110, ''], [24, '74', { align: 'center' }], [110, '']])
  blankRow([[W - 134, 'Total retenciones año gravable (Sume 60 + 74)', { bold: true }], [24, '75', { align: 'center' }], [110, '']])
  head([[30, 'Item'], [W - 164, '76. Identificación de los bienes poseídos'], [134, '77. Valor patrimonial']])
  for (const i of [1, 2, 3]) blankRow([[30, String(i), { align: 'center' }], [W - 164, ''], [134, '']])
  blankRow([[W - 134, 'Deudas vigentes a 31 de diciembre', { bold: true }], [24, '78', { align: 'center' }], [110, '']])
  head([[W, 'Identificación del dependiente económico de acuerdo al parágrafo 2 del artículo 387 del Estatuto Tributario']])
  row(17, [[90, '79. Tipo documento', ''], [122, '80. No. Documento', ''], [220, '81. Apellidos y Nombres', ''], [120, '82. Parentesco', '']])

  const top = y
  doc.fillColor('black').font('Helvetica-Bold').fontSize(6.5).text('Certifico que durante el año gravable:', L + 4, y + 3)
  doc.font('Helvetica').fontSize(6.2)
  for (const t of ['1. Mi patrimonio bruto no excedió de 4.500 UVT.', '2. Mis ingresos brutos fueron inferiores a 1.400 UVT.', '3. No fui responsable del impuesto sobre las ventas a 31 de diciembre del año gravable.', '4. Mis consumos mediante tarjeta de crédito no excedieron la suma de 1.400 UVT.', '5. Que el total de mis compras y consumos no superó la suma de 1.400 UVT.', '6. Que el valor total de mis consignaciones bancarias, depósitos o inversiones financieras no excedió los 1.400 UVT.']) doc.text(t, L + 4, doc.y + 0.6, { width: 360 })
  doc.text('Por lo tanto, manifiesto que no estoy obligado a presentar declaración de renta y complementario por el año gravable.', L + 4, doc.y + 1.5, { width: 360 })
  y = doc.y + 3
  doc.lineWidth(0.5).rect(L, top, 370, y - top).stroke(LINE).rect(L + 370, top, W - 370, y - top).stroke(LINE)
  doc.fontSize(6).text('Firma del Trabajador o Pensionado', L + 374, top + 3)
  doc.fontSize(5.6).fillColor('#374151').text('Nota: este certificado sustituye para todos los efectos legales la declaración de Renta y Complementario para el trabajador o pensionado que cumpla con lo establecido en el artículo 1.6.1.13.2.7. del Decreto 1625 de 2016 Único Reglamentario en Materia Tributaria. Para aquellos trabajadores independientes contribuyentes del impuesto unificado deberán presentar la declaración anual consolidada del Régimen Simple de Tributación (SIMPLE).', L, y + 4, { width: W })
  doc.text('Certificado hecho por computador. No necesita la firma del empleador (artículo 10 del Decreto 836 de 1991, artículo 1.6.1.12.12 del Decreto 1625 de 2016). Valores aproximados al múltiplo de mil más cercano.', L, doc.y + 2, { width: W })
}

export const certificateName = (year, employee) => `certificado_220_${year}_${employee.document.replace(/[^\w-]/g, '')}`
export const subjectOf = (year, employee) => ({ subject: `Certificado de ingresos y retenciones ${year}`, lines: [`Hola, ${fullName(employee)}.`, `Adjunto va tu certificado de ingresos y retenciones del año ${year} (formulario 220). Te sirve para tu declaración de renta.`] })
