import ExcelJS from 'exceljs'
import { SECTIONS, MAX_ROWS, emptyData, normalizeText } from './sections.js'

const BLUE = 'FF0F5EA8'
const FORMATS = { money: '#,##0.00', quantity: '#,##0.##', integer: '0', date: 'dd/mm/yyyy', text: '@', code: '@', option: '@' }

const GUIDE = [
  ['Cómo llenar esta plantilla', 'title'],
  ['1. Elige una fecha de corte (por ejemplo, el último día del mes) y saca de tu programa anterior todos los saldos a ESA fecha.'],
  ['2. Llena las hojas que necesites. Las que no uses, déjalas vacías.'],
  ['3. No cambies los nombres de las hojas ni los títulos de las columnas. Los que tienen * son obligatorios.'],
  ['4. Sube el archivo en Saldos Iniciales. El programa te muestra lo que falte antes de guardar cualquier cosa.'],
  [''],
  ['Cómo cuadra', 'title'],
  ['El total de débitos debe ser igual al de créditos: Activos = Pasivos + Patrimonio.'],
  ['Clientes, Proveedores, Inventario, Bancos y Activos fijos se toman de su propia hoja. Si también los escribes en Cuentas contables, los dos totales deben ser iguales.'],
  ['Caja, impuestos, préstamos, nómina y patrimonio van en la hoja Cuentas contables.'],
  [''],
  ['Ejemplos', 'title'],
  ['Cuentas contables:  110505 | Caja General | Débito 500.000        310505 | Capital | Crédito 20.000.000'],
  ['Por cobrar:  900123456 | Ferretería El Tornillo | FE-1520 | 15/11/2026 | 15/12/2026 | 1.250.000'],
  ['Inventario:  CAB-001 | Cable 3x14 | Cantidad 120,5 | Costo 3.200 | Precio 4.500 | Permite decimales: SI'],
  ['Consecutivos:  FE | Último número usado 1520 | Desde 1 | Hasta 5000   (la próxima factura será FE-1521)']
]

export async function buildTemplate({ accounts, warehouses }) {
  const workbook = new ExcelJS.Workbook()
  const guide = workbook.addWorksheet('Instrucciones')
  guide.getColumn(1).width = 130
  for (const [text, style] of GUIDE) {
    const row = guide.addRow([text])
    row.getCell(1).alignment = { wrapText: true, vertical: 'top' }
    if (style) row.font = { bold: true, size: 13, color: { argb: BLUE } }
  }

  for (const section of SECTIONS) {
    const sheet = workbook.addWorksheet(section.title, { views: [{ state: 'frozen', ySplit: 1 }] })
    section.columns.forEach((column, i) => {
      const col = sheet.getColumn(i + 1)
      col.width = column.width
      col.numFmt = FORMATS[column.type]
      const cell = sheet.getCell(1, i + 1)
      cell.value = column.label + (column.required ? ' *' : '')
      cell.numFmt = '@'
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } }
      if (column.hint) cell.note = column.hint

      const options = column.options ?? (column.key === 'warehouse' ? warehouses.map((w) => w.name) : null)
      const list = options?.join(',')
      if (list && list.length < 250 && !options.some((o) => /[",]/.test(o))) {
        sheet.dataValidations.add(`${col.letter}2:${col.letter}2000`, {
          type: 'list', allowBlank: true, formulae: [`"${list}"`], showErrorMessage: column.type === 'option'
        })
      }
    })
    if (section.key === 'accounts') accounts.forEach((a) => sheet.addRow([a.code, a.name]))
  }
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

export function cellValue(cell) {
  let v = cell.value
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('error' in v) return '#ERROR'
    if ('richText' in v) v = v.richText.map((t) => t.text).join('')
    else if ('formula' in v || 'sharedFormula' in v) v = v.result ?? null
    else if ('text' in v) v = typeof v.text === 'object' ? v.text?.richText?.map((t) => t.text).join('') : v.text
    if (v && typeof v === 'object' && !(v instanceof Date)) return '#ERROR'
  }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '#ERROR' : v.toISOString().slice(0, 10)
  if (typeof v === 'string') return v.trim() || null
  if (typeof v === 'boolean') return v ? 'SI' : 'NO'
  return v ?? null
}

// Busca la fila de títulos en las primeras 10 y ubica cada columna por su nombre.
function locateColumns(sheet, section) {
  const wanted = new Map(section.columns.map((c) => [normalizeText(c.label), c]))
  let best = { row: 0, columns: new Map() }
  for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
    const columns = new Map()
    sheet.getRow(r).eachCell((cell, i) => {
      const column = wanted.get(normalizeText(cellValue(cell)))
      if (column && !columns.has(column.key)) columns.set(column.key, i)
    })
    if (columns.size > best.columns.size) best = { row: r, columns }
  }
  return best
}

export async function readWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(buffer)
  } catch {
    throw new Error('No se pudo leer el archivo. Debe ser un Excel .xlsx (si es .xls o .csv, ábrelo en Excel y guárdalo como .xlsx)')
  }

  const data = emptyData()
  let recognized = 0
  for (const section of SECTIONS) {
    const sheet = workbook.worksheets.find((s) => normalizeText(s.name) === normalizeText(section.title))
    if (!sheet) continue
    recognized++

    const { row: headerRow, columns } = locateColumns(sheet, section)
    const missing = section.columns.filter((c) => c.required && !columns.has(c.key))
    if (missing.length > 0) {
      throw new Error(`En la hoja "${section.title}" falta la columna: ${missing.map((c) => c.label).join(', ')}`)
    }

    sheet.eachRow((row, number) => {
      if (number <= headerRow) return
      const values = {}
      for (const [key, i] of columns) {
        const v = cellValue(row.getCell(i))
        if (v !== null) values[key] = v
      }
      if (Object.keys(values).length === 0) return
      // La plantilla trae el plan de cuentas completo: las que quedaron sin valor no se cargan.
      if (section.key === 'accounts' && !Number(values.debit ?? 0) && !Number(values.credit ?? 0)
        && typeof (values.debit ?? 0) === 'number' && typeof (values.credit ?? 0) === 'number') return
      data[section.key].push(values)
    })
    if (data[section.key].length > MAX_ROWS) throw new Error(`La hoja "${section.title}" tiene más de ${MAX_ROWS} filas`)
  }

  if (recognized === 0) throw new Error('El archivo no tiene las hojas de la plantilla. Descarga la plantilla y pasa allí tus saldos')
  if (Object.values(data).every((rows) => rows.length === 0)) throw new Error('La plantilla está vacía')
  return data
}
