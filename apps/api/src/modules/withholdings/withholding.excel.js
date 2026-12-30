import ExcelJS from 'exceljs'
import { formatDay } from '../../lib/dates.js'

const MONEY = '#,##0.00'
const HELD = [
  ['Base de retención en la fuente', 'retefuenteBase'], ['Retención en la fuente', 'retefuente'],
  ['Base de reteICA', 'reteicaBase'], ['ReteICA', 'reteica'], ['IVA base del reteIVA', 'reteivaBase'], ['ReteIVA', 'reteiva'], ['Total retenido', 'total']
]

export function withholdingWorkbook(report) {
  const workbook = new ExcelJS.Workbook()
  const people = workbook.addWorksheet('Por proveedor')
  people.columns = [
    { header: 'Proveedor', key: 'name', width: 36 }, { header: 'Documento', key: 'nit', width: 18 },
    ...HELD.map(([header, key]) => ({ header, key, width: 20, style: { numFmt: MONEY } }))
  ]
  report.suppliers.forEach((s) => people.addRow(s))
  people.addRow({ name: `Total del ${formatDay(report.from)} al ${formatDay(report.to)}`, ...report.totals }).font = { bold: true }

  const documents = workbook.addWorksheet('Por documento')
  documents.columns = [
    { header: 'Fecha', key: 'day', width: 13 }, { header: 'Documento', key: 'code', width: 26 }, { header: 'Proveedor', key: 'name', width: 36 }, { header: 'NIT o cédula', key: 'nit', width: 18 },
    { header: 'Concepto', key: 'concept', width: 26 }, { header: 'Valor sin IVA', key: 'base', width: 17, style: { numFmt: MONEY } }, { header: 'IVA', key: 'tax', width: 15, style: { numFmt: MONEY } },
    ...[['Retención en la fuente', 'retefuente'], ['ReteICA', 'reteica'], ['ReteIVA', 'reteiva']].flatMap(([name, key]) => [
      { header: `${name} (%)`, key: `${key}Percent`, width: 24 }, { header: name, key, width: 22, style: { numFmt: MONEY } }
    ])
  ]
  for (const d of report.documents) {
    documents.addRow({
      day: formatDay(d.day), code: d.code, name: d.supplierName, nit: d.supplierNit, concept: d.concept, base: d.base, tax: d.tax, ...d.amounts,
      ...Object.fromEntries(Object.entries(d.percents).map(([key, value]) => [`${key}Percent`, value]))
    })
  }
  for (const sheet of [people, documents]) sheet.getRow(1).font = { bold: true }
  return workbook
}
