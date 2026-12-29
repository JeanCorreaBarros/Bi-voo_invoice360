import { SECTIONS, SECTION_BY_KEY, MAX_ROWS, normalizeText } from './sections.js'
import { isBlank, nitBase, parseNumber } from './values.js'
import { round2 } from '../accounting/journalEntry.service.js'

// Pasa el reporte de otro programa a las filas de una sección de Saldos
// Iniciales. Aquí solo se traduce: la validación es la misma de siempre
// (validate.js), así que lo que no se entienda llega tal cual y sale como error.

// Datos que los reportes traen de otra forma y se convierten al pasar.
const EXTRA_FIELDS = {
  accounts: [{ key: 'balance', label: 'Saldo en una sola columna', type: 'money' }],
  receivables: [{ key: 'prefix', label: 'Prefijo (si viene aparte)', type: 'text' }],
  payables: [{ key: 'prefix', label: 'Prefijo (si viene aparte)', type: 'text' }],
  inventory: [{ key: 'totalValue', label: 'Costo total', type: 'money' }]
}
const KEY_FIELD = { accounts: 'code', receivables: 'number', payables: 'number', inventory: 'sku', banks: 'accountNumber', assets: 'code', numbering: 'prefix' }
export const CUTOFF = '@corte'

export const fieldsOf = (section) => [
  ...SECTION_BY_KEY[section].columns.map((c) =>
    section === 'accounts' ? { ...c, required: c.key === 'code' } : c),
  ...(EXTRA_FIELDS[section] ?? [])
]

// Nombres con que suelen venir las columnas, del más preciso al más general.
const NIT = ['nit', 'identificacion', 'nit tercero', 'identificacion tercero', 'numero identificacion', 'nit cc', 'cedula', 'documento identidad', 'id tercero']
const CONTACT = {
  phone: ['telefono', 'celular', 'tel', 'movil'], email: ['correo', 'correo electronico', 'email', 'e mail'], address: ['direccion']
}
const DOCUMENT = {
  nit: NIT,
  prefix: ['prefijo'],
  number: ['factura', 'numero factura', 'no factura', 'nro factura', 'factura numero', 'numero de factura', 'documento cruce', 'numero documento', 'numero de documento', 'no documento', 'comprobante', 'documento', 'consecutivo', 'numero', 'doc'],
  date: ['fecha', 'fecha factura', 'fecha documento', 'fecha elaboracion', 'fecha emision', 'fecha de creacion', 'fecha creacion', 'emision', 'creacion'],
  dueDate: ['vencimiento', 'fecha vencimiento', 'fecha de vencimiento', 'vence', 'fecha vence'],
  balance: ['saldo pendiente', 'saldo', 'saldo factura', 'saldo total', 'valor pendiente', 'saldo por pagar', 'saldo por cobrar', 'por cobrar', 'por pagar', 'total saldo', 'total adeudado', 'total cartera', 'total'],
  ...CONTACT
}
export const NAMES = {
  accounts: {
    code: ['codigo cuenta contable', 'codigo contable', 'codigo cuenta', 'cuenta contable', 'codigo puc', 'puc', 'cuenta', 'codigo', 'cod cuenta'],
    name: ['nombre cuenta contable', 'nombre de la cuenta', 'nombre cuenta', 'descripcion cuenta', 'descripcion de la cuenta', 'descripcion', 'denominacion', 'nombre'],
    balance: ['saldo final', 'nuevo saldo', 'saldo actual', 'saldo a la fecha', 'saldo'],
    debit: ['saldo debito', 'saldo final debito', 'saldo debitos', 'debito', 'debitos', 'debe'],
    credit: ['saldo credito', 'saldo final credito', 'saldo creditos', 'credito', 'creditos', 'haber'],
    nit: NIT,
    thirdName: ['nombre tercero', 'nombre del tercero', 'tercero', 'razon social', 'nombre o razon social']
  },
  receivables: { ...DOCUMENT, name: ['cliente', 'nombre cliente', 'nombre del cliente', 'nombre tercero', 'nombre del tercero', 'tercero', 'razon social', 'nombre'] },
  payables: { ...DOCUMENT, name: ['proveedor', 'nombre proveedor', 'nombre del proveedor', 'nombre tercero', 'nombre del tercero', 'tercero', 'razon social', 'nombre'] },
  inventory: {
    sku: ['sku', 'codigo producto', 'codigo del producto', 'codigo articulo', 'codigo inventario', 'referencia', 'codigo', 'cod', 'ref'],
    name: ['producto', 'nombre producto', 'nombre del producto', 'producto servicio', 'articulo', 'item', 'nombre', 'descripcion'],
    quantity: ['cantidad', 'existencia', 'existencias', 'cantidad disponible', 'cantidad actual', 'saldo cantidades', 'saldo cantidad', 'stock', 'saldo final cantidad', 'unidades', 'saldo'],
    cost: ['costo unitario', 'costo promedio', 'costo promedio unitario', 'valor unitario', 'costo inicial', 'costo'],
    totalValue: ['costo total', 'valor total', 'valor inventario', 'valor del inventario', 'saldo valores', 'saldo valor', 'total'],
    price: ['precio de venta', 'precio venta', 'precio', 'precio base', 'precio 1', 'precio venta 1', 'lista general'],
    warehouse: ['bodega', 'nombre bodega', 'almacen', 'ubicacion'],
    unit: ['unidad', 'unidad de medida', 'unidad medida', 'und', 'um'],
    category: ['categoria', 'grupo', 'linea', 'grupo inventario', 'categoria inventario'],
    batch: ['lote', 'numero lote'],
    expiryDate: ['vence', 'fecha vencimiento', 'vencimiento']
  },
  banks: {
    bankName: ['banco', 'nombre banco', 'entidad', 'nombre'], accountNumber: ['numero de cuenta', 'numero cuenta', 'no cuenta', 'cuenta bancaria'],
    accountType: ['tipo de cuenta', 'tipo cuenta', 'tipo'], balance: ['saldo', 'saldo final', 'saldo actual', 'nuevo saldo'], accountCode: ['cuenta contable', 'codigo contable']
  },
  assets: {
    code: ['codigo', 'placa', 'codigo activo', 'referencia'], name: ['activo', 'nombre activo', 'nombre', 'descripcion', 'activo fijo'],
    accountCode: ['cuenta contable', 'cuenta', 'codigo contable'], purchaseDate: ['fecha de compra', 'fecha compra', 'fecha adquisicion', 'fecha de adquisicion', 'fecha'],
    cost: ['costo', 'valor compra', 'valor de compra', 'costo historico', 'costo adquisicion', 'valor'],
    lifeMonths: ['vida util meses', 'vida util', 'meses'], accumulated: ['depreciacion acumulada', 'depreciacion']
  },
  numbering: {
    prefix: ['prefijo'], lastNumber: ['ultimo numero usado', 'ultimo numero', 'consecutivo actual', 'numero actual', 'consecutivo'],
    fromNumber: ['autorizado desde', 'desde', 'numero inicial', 'rango inicial'], toNumber: ['autorizado hasta', 'hasta', 'numero final', 'rango final']
  }
}
// Palabras del título o del nombre del archivo que dicen de qué es el reporte.
const TITLES = {
  accounts: /balance|saldos contables|cuentas contables|libro mayor/, receivables: /cobrar|cartera|clientes/, payables: /pagar|proveedor/,
  inventory: /inventario|existencias|productos|kardex/, banks: /banco|bancaria/, assets: /activos? fijos?|propiedad planta/, numbering: /consecutivo|resolucion|numeracion/
}
// Movimientos y saldos de otro momento: nunca son el saldo a la fecha de corte.
const NOT_FINAL = /\b(movimientos?|mov|anterior|inicial|iniciales)\b/

const suggestMapping = (section, labels) => matchColumns(fieldsOf(section), NAMES[section], labels, section)

/** Propone qué columna es cada campo según su título. */
export function matchColumns(fields, namesByKey, labels, section) {
  const candidates = []
  for (const field of fields) {
    const names = [normalizeText(field.label), ...(namesByKey[field.key] ?? [])]
    labels.forEach((label, index) => {
      if (!label || (field.type === 'money' && NOT_FINAL.test(label))) return
      let score = 0
      names.forEach((name, i) => {
        if (label === name) score = Math.max(score, 200 - i)
        else if (name.length > 3 && ` ${label} `.includes(` ${name} `)) score = Math.max(score, 100 - i - Math.min(40, label.length - name.length))
      })
      if (score) candidates.push({ key: field.key, index, score })
    })
  }
  const mapping = {}
  const used = new Set()
  let score = 0
  for (const c of candidates.sort((a, b) => b.score - a.score || a.index - b.index)) {
    if (c.key in mapping || used.has(c.index)) continue
    mapping[c.key] = c.index
    used.add(c.index)
    score += c.score
  }
  if (section === 'accounts' && 'balance' in mapping) {
    // "Débitos" y "Créditos" junto a un saldo son movimientos del periodo.
    const isBalance = (key) => key in mapping && labels[mapping[key]].includes('saldo')
    if (isBalance('debit') && isBalance('credit')) delete mapping.balance
    else { delete mapping.debit; delete mapping.credit }
  }
  return { mapping, score }
}

const isComplete = (section, mapping) =>
  fieldsOf(section).every((f) => !f.required || f.key in mapping)
  && (section !== 'accounts' || 'balance' in mapping || 'debit' in mapping || 'credit' in mapping)

// Títulos de una fila. Si hay dos pisos de títulos ("Saldo final" sobre
// "Débito | Crédito") se unen para poder distinguirlos.
export function headerLabels(rows, headerRow) {
  const own = rows[headerRow] ?? []
  const above = rows[headerRow - 1] ?? []
  const width = Math.max(own.length, ...rows.slice(headerRow + 1, headerRow + 30).map((r) => r.length))
  const count = new Map()
  own.forEach((v) => count.set(normalizeText(v), (count.get(normalizeText(v)) ?? 0) + 1))
  let group = null
  return Array.from({ length: width }, (_, i) => {
    if (!isBlank(above[i])) group = String(above[i])
    if (isBlank(own[i])) return ''
    const label = String(own[i]).replace(/\s+/g, ' ').trim()
    return count.get(normalizeText(label)) > 1 && group ? `${group} ${label}` : label
  })
}

function describe(rows, headerRow, hintText) {
  const labels = headerLabels(rows, headerRow)
  const normalized = labels.map(normalizeText)
  const options = SECTIONS.map(({ key }) => {
    const { mapping, score } = suggestMapping(key, normalized)
    return {
      section: key, mapping,
      rank: score + (isComplete(key, mapping) ? 400 : 0) + (TITLES[key].test(hintText) ? 300 : 0)
    }
  }).sort((a, b) => b.rank - a.rank)
  return { labels, options }
}

/** Propone, para cada hoja, dónde están los títulos, qué trae y qué columna es cada dato. */
export function analyzeSheets(sheets, fileName = '', forced = {}) {
  return sheets.map(({ name, rows }, sheetIndex) => {
    let best = null
    // La persona puede corregir la fila de títulos: entonces solo se mira esa.
    const fixed = forced.sheet === sheetIndex && forced.headerRow >= 1 && forced.headerRow <= rows.length ? forced.headerRow - 1 : null
    const limit = fixed === null ? Math.min(30, rows.length) : fixed + 1
    for (let r = fixed ?? 0; r < limit; r++) {
      const filled = rows[r].filter((c) => typeof c === 'string').length
      if (filled < 2) continue
      const title = normalizeText([fileName, name, ...rows.slice(0, r).flat().filter((c) => typeof c === 'string')].join(' '))
      const { options } = describe(rows, r, title)
      const matched = Object.keys(options[0].mapping).length
      if (matched && (!best || options[0].rank > best.rank)) best = { headerRow: r, rank: options[0].rank, section: options[0].section, options }
    }
    const headerRow = fixed ?? best?.headerRow ?? Math.max(0, rows.findIndex((r) => r.filter((c) => c !== null).length >= 2))
    const labels = headerLabels(rows, headerRow)
    return {
      name,
      headerRow: headerRow + 1,
      rowCount: rows.slice(headerRow + 1).filter((r) => r.some((c) => c !== null)).length,
      section: best?.section ?? null,
      columns: labels.map((label, index) => ({
        index, label: label || `Columna ${index + 1}`,
        samples: rows.slice(headerRow + 1).map((r) => r[index]).filter((v) => !isBlank(v)).slice(0, 3).map(String)
      })),
      mappings: Object.fromEntries(SECTIONS.map(({ key }) => [key, suggestMapping(key, labels.map(normalizeText)).mapping]))
    }
  })
}

/* ───────────── Números y fechas como los escribe cada programa ───────────── */

// ¿El decimal es coma o punto? Se decide con los valores que no dejan duda.
export function detectDecimal(values) {
  let comma = 0
  let dot = 0
  for (const v of values) {
    if (typeof v !== 'string') continue
    const s = v.replace(/[\s$()-]/g, '')
    if (!/^\d[\d.,]*$/.test(s)) continue
    const lastDot = s.lastIndexOf('.')
    const lastComma = s.lastIndexOf(',')
    if (lastDot >= 0 && lastComma >= 0) { if (lastDot > lastComma) dot++; else comma++; continue }
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null
    if (!sep) continue
    const parts = s.split(sep)
    const grouped = parts[0].length <= 3 && parts[0] !== '0' && parts.slice(1).every((p) => p.length === 3)
    if (parts.length > 2) { if (grouped) { if (sep === '.') comma++; else dot++ } }
    else if (!grouped) { if (sep === '.') dot++; else comma++ }
  }
  if (dot && !comma) return '.'
  if (comma && !dot) return ','
  return null
}

export function toNumber(value, decimal) {
  if (typeof value === 'number') return value
  let s = String(value).replace(/\b(cop|cr|db)\b/gi, '').trim()
  // Algunos programas escriben el signo al final: 1.250.000-
  if (/^[^-]*-$/.test(s)) s = `-${s.slice(0, -1)}`
  if (decimal) {
    const other = decimal === '.' ? ',' : '.'
    const plain = s.replace(/[\s$\u00a0]/g, '').replaceAll(other, '').replace(decimal, '.')
    const m = /^(\()?(-)?(\d+(?:\.\d+)?|\.\d+)(\))?$/.exec(plain)
    return m && Boolean(m[1]) === Boolean(m[4]) ? (m[1] || m[2] ? -1 : 1) * Number(m[3]) : null
  }
  return parseNumber(s)
}

const MONTHS = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 }
const pad = (n) => String(n).padStart(2, '0')

function dateParts(value) {
  const s = String(value).trim().toLowerCase()
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s].*)?$/.exec(s)
  if (m) return { y: +m[1], a: +m[2], b: +m[3], ymd: true }
  m = /^(\d{1,2})[-/. ](?:de )?([a-z]{3,10})\.?[-/. ](?:de )?(\d{4}|\d{2})$/.exec(s)
  if (m && MONTHS[m[2].slice(0, 3)]) return { y: +m[3], a: MONTHS[m[2].slice(0, 3)], b: +m[1], ymd: true }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:\s.*)?$/.exec(s)
  return m ? { y: +m[3], a: +m[1], b: +m[2], ymd: false } : null
}

// Mes primero solo si alguna fecha lo demuestra (11/25/2026) y ninguna lo niega.
export function detectMonthFirst(values) {
  let first = false
  for (const v of values) {
    const p = typeof v === 'string' ? dateParts(v) : null
    if (!p || p.ymd) continue
    if (p.a > 12) return false
    if (p.b > 12) first = true
  }
  return first
}

function toDate(value, monthFirst) {
  // Fecha que Excel dejó como número de serie (46356 = 30/11/2026).
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 20000 && value < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10) : value
  }
  const p = dateParts(value)
  if (!p) return value
  const y = p.y < 100 ? 2000 + p.y : p.y
  const [month, day] = p.ymd || monthFirst ? [p.a, p.b] : [p.b, p.a]
  const iso = `${y}-${pad(month)}-${pad(day)}`
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : value
}

/* ───────────── Conversión ───────────── */

const isTotal = (v) => /^(sub ?total|total|gran total|totales)\b/.test(normalizeText(v))
const CREDIT_CLASS = /^[234]/
const pesos = (n) => `$${Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`

/**
 * options: { sign: 'auto'|'signed'|'natural', group6: bool, decimal: 'auto'|','|'.' }
 * Devuelve { rows, total, notes, skipped, skippedCount, used }. `skipped` explica cada
 * fila que no se trae, para que nada se quede por fuera en silencio.
 */
export function convertSheet(sheet, { section, headerRow, mapping, options = {}, cutoffDate, knownCodes = new Set() }) {
  if (!Object.hasOwn(SECTION_BY_KEY, section ?? '')) throw new Error('Elige qué trae el archivo')
  const header = Number(headerRow)
  if (!Number.isInteger(header) || header < 1 || header > sheet.rows.length) throw new Error('La fila de títulos no es válida')

  const fields = fieldsOf(section)
  const chosen = {}
  for (const f of fields) {
    const index = mapping?.[f.key]
    if (index === undefined || index === null || index === '') continue
    if (index === CUTOFF && f.key === 'date') { chosen[f.key] = CUTOFF; continue }
    if (!Number.isInteger(index) || index < 0 || index > 500) throw new Error(`La columna de "${f.label}" no es válida`)
    chosen[f.key] = index
  }
  const missing = fields.filter((f) => f.required && !(f.key in chosen)).map((f) => f.label)
  if (section === 'accounts' && !['balance', 'debit', 'credit'].some((k) => k in chosen)) missing.push('Saldo')
  if (missing.length) throw new Error(`Falta indicar la columna de: ${missing.join(', ')}`)

  const body = []
  sheet.rows.forEach((cells, i) => { if (i >= header && cells.some((c) => !isBlank(c))) body.push({ line: i + 1, cells }) })

  const ofType = (...types) => fields.filter((f) => types.includes(f.type) && Number.isInteger(chosen[f.key]))
  const numeric = ofType('money', 'quantity', 'integer')
  const dates = ofType('date')
  const decimal = [',', '.'].includes(options.decimal) ? options.decimal
    : detectDecimal(body.flatMap((r) => numeric.map((f) => r.cells[chosen[f.key]])))
  const monthFirst = detectMonthFirst(body.flatMap((r) => dates.map((f) => r.cells[chosen[f.key]])))

  const read = ({ line, cells }) => {
    const row = { line }
    for (const f of fields) {
      if (!(f.key in chosen)) continue
      const raw = chosen[f.key] === CUTOFF ? cutoffDate : cells[chosen[f.key]]
      if (isBlank(raw)) continue
      if (numeric.includes(f)) row[f.key] = toNumber(raw, decimal) ?? raw
      else if (f.type === 'date') row[f.key] = toDate(raw, monthFirst)
      else row[f.key] = String(raw).trim()
    }
    return row
  }

  const notes = []
  const skipped = []
  const skip = (row, reason) => skipped.push({ line: row.line, reason, text: sheet.rows[row.line - 1].filter((c) => !isBlank(c)).slice(0, 4).join(' · ').slice(0, 120) })
  const all = body.map(read)
  if (monthFirst) notes.push('Las fechas del archivo vienen con el mes primero (mes/día/año): ya se acomodaron')

  let result
  if (section === 'accounts') result = convertAccounts(all, { options, knownCodes, notes, skip })
  else result = convertRows(section, all, { chosen, notes, skip })

  if (result.rows.length > MAX_ROWS) throw new Error(`Son más de ${MAX_ROWS} filas: divide el archivo`)
  if (result.rows.length === 0) notes.push('No quedó ninguna fila para traer: revisa la fila de títulos y las columnas')
  return { ...result, notes, skipped: skipped.slice(0, 200), skippedCount: skipped.length, decimal }
}

function convertAccounts(all, { options, knownCodes, notes, skip }) {
  const names = new Map()
  const lines = []
  for (const row of all) {
    const m = /^([\d.\- ]*\d)\s*[-–:]?\s*(.*)$/.exec(row.code ?? '')
    const code = m?.[1].replace(/\D/g, '')
    if (!code) { skip(row, isTotal(row.code ?? row.name ?? row.nit) ? 'Es un total' : 'No tiene código de cuenta'); continue }
    const name = row.name ?? (m[2] || undefined)
    if (name && !names.has(code)) names.set(code, name)
    const single = row.balance !== undefined
    const parts = single ? [row.balance] : [row.debit ?? 0, row.credit ?? 0]
    const bad = parts.some((p) => typeof p !== 'number')
    lines.push({ ...row, code, name, single, bad, value: bad ? 0 : single ? parts[0] : parts[0] - parts[1] })
  }

  // Cuentas de grupo: las que tienen otras debajo. Su valor es la suma de ellas.
  const codes = [...new Set(lines.map((l) => l.code))].sort()
  const groups = new Set(codes.filter((c, i) => codes[i + 1]?.startsWith(c)))
  const byCode = new Map()
  for (const l of lines) byCode.set(l.code, [...(byCode.get(l.code) ?? []), l])

  const leaves = []
  for (const l of lines) {
    if (groups.has(l.code)) { skip(l, 'Cuenta de grupo: se traen sus subcuentas'); continue }
    const same = byCode.get(l.code)
    const withNit = same.filter((s) => s.nit)
    if (!l.nit && withNit.length) {
      const sum = withNit.reduce((s, x) => s + x.value, 0)
      if (Math.abs(sum - l.value) < 1) { skip(l, 'Total de la cuenta: se traen sus terceros'); continue }
    }
    leaves.push(l)
  }
  // Un grupo que no suma lo mismo que sus subcuentas avisa que falta algo.
  const codeSums = new Map()
  for (const l of leaves) codeSums.set(l.code, (codeSums.get(l.code) ?? 0) + l.value)
  const wrong = []
  for (const g of groups) {
    const own = byCode.get(g).filter((l) => !l.nit)
    if (own.length !== 1 || own[0].bad) continue
    let sum = 0
    for (const [code, value] of codeSums) if (code.startsWith(g)) sum += value
    if (Math.abs(sum - own[0].value) >= 1 && own[0].value !== 0) wrong.push(`${g} dice ${pesos(own[0].value)} y sus subcuentas suman ${pesos(sum)}`)
  }
  if (wrong.length) notes.push(`Hay cuentas de grupo que no coinciden con sus subcuentas: ${wrong.slice(0, 4).join('; ')}${wrong.length > 4 ? '…' : ''}`)

  // Una sola columna de saldo: ¿los créditos vienen en negativo, o todo en positivo según su naturaleza?
  const natural = (l) => (l.single && CREDIT_CLASS.test(l.code) ? -l.value : l.value)
  let sign = options.sign
  if (sign !== 'signed' && sign !== 'natural') {
    const signedSum = Math.abs(leaves.reduce((s, l) => s + l.value, 0))
    const naturalSum = Math.abs(leaves.reduce((s, l) => s + natural(l), 0))
    sign = naturalSum < signedSum ? 'natural' : 'signed'
  }

  const grouped = new Map()
  let joined = 0
  for (const l of leaves) {
    let code = l.code
    if (options.group6 !== false && code.length > 6 && !knownCodes.has(code)) { code = code.slice(0, 6); joined++ }
    if (l.bad) {
      grouped.set(`bad${l.line}`, { code, name: names.get(code) ?? l.name, debit: l.balance ?? l.debit, credit: l.credit, nit: l.nit, thirdName: l.thirdName })
      continue
    }
    const key = `${code}|${l.nit ? nitBase(l.nit) : ''}`
    const entry = grouped.get(key) ?? { code, name: names.get(code) ?? l.name, net: 0, nit: l.nit, thirdName: l.thirdName }
    entry.net += sign === 'natural' ? natural(l) : l.value
    grouped.set(key, entry)
  }
  if (joined) notes.push(`${joined} fila(s) tenían cuentas auxiliares de más de 6 cifras y se unieron en su cuenta de 6 cifras`)

  let zeros = 0
  let debit = 0
  let credit = 0
  const rows = []
  for (const { net, ...entry } of grouped.values()) {
    const row = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined))
    if (net !== undefined) {
      const value = round2(net)
      if (value === 0) { zeros++; continue }
      if (value > 0) { row.debit = value; debit = round2(debit + value) } else { row.credit = -value; credit = round2(credit - value) }
    }
    rows.push(row)
  }
  if (zeros) notes.push(`${zeros} cuenta(s) con saldo en cero no se traen`)
  const single = leaves.some((l) => l.single)
  if (!single && leaves.length) notes.push('Se usaron las columnas de débito y crédito: confirma que sean saldos a la fecha de corte y no los movimientos del periodo')
  return { rows, total: { debit, credit }, sign: single ? sign : null }
}

function convertRows(section, all, { chosen, notes, skip }) {
  const isDocument = section === 'receivables' || section === 'payables'
  const key = KEY_FIELD[section]
  const rows = []
  let person = {}
  let inherited = 0
  let fileTotal = null
  let filledCost = 0

  for (const { line, ...row } of all) {
    const source = { line }
    if (isDocument) {
      // Una sola columna con "900123456 - Ferretería": se separa.
      if (chosen.nit === chosen.name && row.nit) {
        const m = /^(\d[\d.]*(?:-\d)?)\s*[-–:]?\s+(.+)$/.exec(row.nit)
        if (m) { row.nit = m[1]; row.name = m[2] }
      }
      if (row.prefix && row.number) row.number = `${row.prefix}-${row.number}`
      delete row.prefix
    }

    const amount = section === 'inventory' ? row.totalValue : row.balance
    if (isBlank(row[key]) || isTotal(row[key])) {
      const label = row[key] ?? row.nit ?? row.name
      const total = isTotal(label)
      if (total && typeof amount === 'number') fileTotal = amount
      // Reportes agrupados: el cliente va una vez y debajo sus facturas.
      else if (isDocument && !total && (row.nit || row.name)) person = { nit: row.nit, name: row.name }
      skip(source, total ? 'Es un total' : isDocument ? 'Encabezado o total del tercero: no tiene número de factura' : `No tiene ${fieldsOf(section).find((f) => f.key === key).label}`)
      continue
    }
    if (isDocument) {
      if (row.nit || row.name) person = { nit: row.nit ?? person.nit, name: row.name ?? (row.nit ? undefined : person.name) }
      else if (person.nit || person.name) { Object.assign(row, person); inherited++ }
      if (row.balance === 0) { skip(source, 'Saldo en cero'); continue }
    }
    if (section === 'inventory') {
      const { quantity, totalValue } = row
      if (row.cost === undefined && typeof totalValue === 'number' && typeof quantity === 'number' && quantity > 0) {
        row.cost = round2(totalValue / quantity)
        filledCost++
      }
      delete row.totalValue
    }
    for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k]
    rows.push(row)
  }

  const sum = (fn) => round2(rows.reduce((s, r) => { const v = fn(r); return s + (Number.isFinite(v) ? v : 0) }, 0))
  const total = section === 'inventory' ? sum((r) => round2(r.quantity * r.cost))
    : section === 'numbering' ? null : section === 'assets' ? sum((r) => r.cost) : sum((r) => r.balance)
  if (inherited) notes.push(`${inherited} factura(s) tomaron el tercero de la fila de arriba, porque el reporte viene agrupado`)
  if (filledCost) notes.push(`El costo unitario de ${filledCost} producto(s) se calculó dividiendo el costo total entre la cantidad`)
  if (fileTotal !== null && total !== null && Math.abs(fileTotal - total) >= 1) {
    notes.push(`El total que trae el archivo es ${pesos(fileTotal)} y lo que se va a traer suma ${pesos(total)}: revisa la diferencia de ${pesos(Math.abs(fileTotal - total))}`)
  }
  return { rows, total }
}
