import ExcelJS from 'exceljs'
import { cellValue } from './excel.js'

// Lee un archivo exportado por cualquier programa y lo entrega como hojas de
// filas y celdas, sin interpretar nada: [{ name, rows: [[celda, ...], ...] }].
// Admite .xlsx, .csv/.txt y los ".xls" que en realidad son una tabla web.

export const MAX_FILE_ROWS = 60000

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

export function parseCsv(text, delimiter) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const endCell = () => { row.push(cell.trim() || null); cell = '' }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (ch === '"' && cell.trim() === '') { quoted = true; cell = '' }
    else if (ch === delimiter) endCell()
    else if (ch === '\n') { endCell(); rows.push(row); row = [] }
    else if (ch !== '\r') cell += ch
  }
  if (cell || row.length) { endCell(); rows.push(row) }
  return rows
}

// La coma va de última: en Colombia suele ser el decimal, no el separador.
function detectDelimiter(text) {
  const sample = text.split('\n').slice(0, 60).join('\n')
  for (const delimiter of ['\t', ';', '|', ',']) {
    const rows = parseCsv(sample, delimiter).filter((r) => r.some((c) => c !== null))
    if (rows.length && rows.filter((r) => r.length >= 2).length >= rows.length / 2) return delimiter
  }
  return ';'
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ' }
const fromCode = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
const decodeEntities = (s) => s
  .replace(/&#(\d{1,7});/g, (_, n) => fromCode(Number(n)))
  .replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => fromCode(parseInt(n, 16)))
  .replace(/&([a-zA-Z]{2,8});/g, (all, name) => ENTITIES[name] ?? all)

// Se parte por etiquetas en vez de buscar pares: así un archivo mal cerrado no traba el servidor.
function parseHtml(text) {
  return text.split(/<tr\b/i).slice(1).map((piece) => {
    const row = []
    for (const part of piece.split(/<\/tr/i)[0].split(/<t[dh]\b/i).slice(1)) {
      const open = part.indexOf('>')
      const content = part.slice(open + 1).split(/<\/t[dh]/i)[0].replace(/<[^<>]*>/g, ' ')
      row.push(decodeEntities(content).replace(/\s+/g, ' ').trim() || null)
      const span = Math.min(50, Number(/colspan\s*=\s*["']?(\d+)/i.exec(part.slice(0, open))?.[1] ?? 1))
      for (let i = 1; i < span; i++) row.push(null)
    }
    return row
  })
}

async function readXlsx(buffer) {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  return workbook.worksheets.filter((s) => s.state === 'visible' || s.state === undefined).map((sheet) => {
    const rows = []
    sheet.eachRow((row, number) => {
      if (number > MAX_FILE_ROWS) return
      const cells = []
      // Una celda combinada repite su valor en todas: se toma solo la primera.
      row.eachCell((cell, i) => { cells[i - 1] = cell.isMerged && cell.master !== cell ? null : cellValue(cell) })
      rows[number - 1] = Array.from(cells, (c) => c ?? null)
    })
    return { name: sheet.name, rows: Array.from(rows, (r) => r ?? []), total: sheet.rowCount }
  })
}

export async function readForeignFile(buffer) {
  let sheets
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) {
    try {
      sheets = await readXlsx(buffer)
    } catch {
      throw new Error('No se pudo leer el archivo de Excel. Ábrelo, guárdalo de nuevo como .xlsx y súbelo otra vez')
    }
  } else if (buffer[0] === 0xd0 && buffer[1] === 0xcf) {
    throw new Error('Es un Excel antiguo (.xls) o tiene contraseña. Ábrelo en Excel, guárdalo como .xlsx sin contraseña y súbelo otra vez')
  } else if (buffer.subarray(0, 4).toString('latin1') === '%PDF') {
    throw new Error('Es un PDF. En tu programa anterior exporta el reporte a Excel o CSV')
  } else {
    const text = decodeText(buffer).replace(/^\ufeff/, '')
    if (text.includes('\u0000')) throw new Error('No se reconoce el archivo. Sube un Excel (.xlsx) o un CSV')
    if (/<table\b/i.test(text)) sheets = [{ name: 'Hoja 1', rows: parseHtml(text) }]
    else if (/^\s*<\?xml/i.test(text)) throw new Error('No se reconoce el formato. Ábrelo en Excel, guárdalo como .xlsx y súbelo otra vez')
    else sheets = [{ name: 'Hoja 1', rows: parseCsv(text, detectDelimiter(text)) }]
  }

  sheets = sheets.filter((s) => s.rows.some((r) => r.some((c) => c !== null)))
  if (sheets.length === 0) throw new Error('El archivo está vacío')
  for (const s of sheets) {
    if ((s.total ?? s.rows.length) > MAX_FILE_ROWS) throw new Error(`La hoja "${s.name}" tiene más de ${MAX_FILE_ROWS} filas`)
  }
  return sheets.map(({ name, rows }) => ({ name, rows }))
}
