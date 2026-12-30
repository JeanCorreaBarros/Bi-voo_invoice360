import ExcelJS from 'exceljs'
import { CONCEPTS } from './rules.js'

const HEAD = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF5' } }

function sheetOf(workbook, name, columns) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = columns
  const head = sheet.getRow(1)
  head.font = { bold: true }
  head.fill = HEAD
  head.alignment = { wrapText: true, vertical: 'middle' }
  return sheet
}

/** Una hoja por formato, con las columnas listas para pasar al prevalidador, y lo que falta por revisar. */
export async function exogenaWorkbook(data) {
  const workbook = new ExcelJS.Workbook()
  const summary = sheetOf(workbook, 'Resumen', [
    { header: 'Formato', key: 'code', width: 10 }, { header: 'Versión', key: 'version', width: 9 }, { header: 'Nombre', key: 'name', width: 44 },
    { header: 'Registros', key: 'count', width: 11 }, { header: 'Valor', key: 'label', width: 40 }, { header: 'Total', key: 'total', width: 20 }
  ])
  for (const f of data.formats) {
    f.columns.filter((c) => c.type === 'money').forEach((c, i) => {
      if (i > 0 && !f.totals[c.key]) return
      summary.addRow({ ...(i === 0 ? { code: f.code, version: f.version, name: f.name, count: f.rows.length } : {}), label: c.label, total: f.totals[c.key] })
    })
  }
  summary.getColumn('total').numFmt = '#,##0'
  summary.addRow({})
  for (const [label, value] of [['Empresa', data.company.name], ['NIT', data.company.nit], ['Año gravable', data.year], ['UVT', data.uvt]]) summary.addRow({ code: label, name: value })

  for (const f of data.formats) {
    const sheet = sheetOf(workbook, f.code, f.columns.map((c) => ({ header: c.label, key: c.key, width: c.type === 'money' ? 18 : c.key === 'company' || c.key === 'address' ? 32 : 15 })))
    // Códigos y documentos como texto: en número se perderían los ceros.
    for (const c of f.columns) sheet.getColumn(c.key).numFmt = c.type === 'money' ? '0' : '@'
    f.rows.forEach((r) => sheet.addRow(r))
  }

  const review = sheetOf(workbook, 'Por revisar', [{ header: 'Tema', key: 'title', width: 46 }, { header: 'Detalle', key: 'detail', width: 110 }])
  data.review.forEach((r) => review.addRow({ title: r.title, detail: r.detail }))
  data.withoutParty.forEach((r) => review.addRow({ title: 'Movimientos sin tercero: no se reportaron', detail: `${r.code} ${r.name}: $${Math.round(r.value).toLocaleString('es-CO')}${r.entries.length ? `. Comprobantes: ${r.entries.join(', ')}` : ''}` }))
  data.incomplete.forEach((p) => review.addRow({ title: 'Datos que faltan', detail: `${p.name} (${p.id}): ${p.missing.join(', ')}` }))

  const concepts = sheetOf(workbook, 'Conceptos', [{ header: 'Formato', key: 'format', width: 10 }, { header: 'Concepto', key: 'code', width: 10 }, { header: 'Nombre', key: 'name', width: 60 }])
  for (const [format, list] of Object.entries(CONCEPTS)) for (const [code, name] of Object.entries(list)) concepts.addRow({ format, code, name })
  return workbook
}
