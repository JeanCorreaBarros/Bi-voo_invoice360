import ExcelJS from 'exceljs'
import { readForeignFile } from '../openingBalances/foreignFile.js'
import { NAMES, detectDecimal, headerLabels, matchColumns, toNumber } from '../openingBalances/foreignMapping.js'
import { MAX_ROWS, normalizeText } from '../openingBalances/sections.js'
import { convert, isBlank } from '../openingBalances/values.js'
import { hasFraction } from '../../lib/quantity.js'
import { recordInitialStock } from '../../lib/stockConsumption.js'
import { SERVICE_FIELDS } from './product.service.js'
import { productTax } from '../../lib/tax.js'

// Importa artículos al catálogo desde Excel o CSV. A diferencia de Saldos
// Iniciales, no pide fecha de corte ni toca la contabilidad: crea artículos y,
// si se pide, actualiza los datos de los que ya existen (nunca su existencia).

const TYPES = { producto: 'PRODUCT', servicio: 'SERVICE', 'materia prima': 'RAW_MATERIAL', 'producto terminado': 'FINISHED_PRODUCT' }
const TAX_KINDS = { iva: 'IVA', consumo: 'INC', 'impuesto al consumo': 'INC', 'impoconsumo': 'INC', inc: 'INC' }
const YES_NO = { si: true, s: true, x: true, no: false, n: false }

export const FIELDS = [
  { key: 'sku', label: 'SKU', type: 'text', required: true, width: 18 },
  { key: 'name', label: 'Nombre', type: 'text', width: 40 },
  { key: 'price', label: 'Precio de venta', type: 'money', width: 16 },
  { key: 'cost', label: 'Costo unitario', type: 'money', width: 16 },
  { key: 'taxPercent', label: 'Impuesto %', type: 'quantity', width: 13 },
  { key: 'taxKind', label: 'Tipo de impuesto', type: 'option', options: ['IVA', 'Consumo'], width: 17 },
  { key: 'stock', label: 'Existencia inicial', type: 'quantity', width: 16 },
  { key: 'unit', label: 'Unidad', type: 'text', width: 10 },
  { key: 'category', label: 'Categoría', type: 'text', width: 20 },
  { key: 'brand', label: 'Marca', type: 'text', width: 18 },
  { key: 'barcode', label: 'Código de barras', type: 'text', width: 20 },
  { key: 'minStock', label: 'Stock mínimo', type: 'quantity', width: 14 },
  { key: 'maxStock', label: 'Stock máximo', type: 'quantity', width: 14 },
  { key: 'allowsDecimals', label: 'Permite decimales', type: 'option', options: ['NO', 'SI'], width: 18 },
  { key: 'type', label: 'Tipo', type: 'option', options: ['Producto', 'Servicio', 'Materia prima', 'Producto terminado'], width: 18 },
  { key: 'description', label: 'Descripción', type: 'text', width: 40 }
]
const COLUMN_NAMES = {
  ...NAMES.inventory,
  stock: NAMES.inventory.quantity,
  name: ['nombre del articulo', 'nombre articulo', ...NAMES.inventory.name],
  price: [...NAMES.inventory.price, 'pvp', 'precio publico', 'valor'],
  taxPercent: ['iva', 'iva porcentaje', 'porcentaje iva', 'porcentaje de iva', 'tarifa iva', 'impuesto', 'tarifa'],
  taxKind: ['tipo de impuesto', 'tipo impuesto', 'clase de impuesto'],
  brand: ['marca', 'fabricante'],
  barcode: ['codigo de barras', 'codigo barras', 'ean', 'barras'],
  minStock: ['stock minimo', 'minimo', 'existencia minima', 'cantidad minima'],
  maxStock: ['stock maximo', 'maximo', 'existencia maxima', 'cantidad maxima'],
  description: ['descripcion larga', 'detalle', 'observaciones']
}
// Lo que se puede actualizar en un artículo que ya existe.
const UPDATABLE = ['name', 'price', 'cost', 'taxPercent', 'taxKind', 'unit', 'category', 'brand', 'barcode', 'minStock', 'maxStock', 'allowsDecimals', 'type', 'description']
const TX_OPTIONS = { maxWait: 15000, timeout: 180000 }

const lock = (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(360361)`
const plain = (v) => (v !== null && typeof v === 'object' ? Number(v) : v ?? null)

export async function buildTemplate() {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Artículos', { views: [{ state: 'frozen', ySplit: 1 }] })
  FIELDS.forEach((f, i) => {
    const column = sheet.getColumn(i + 1)
    column.width = f.width
    column.numFmt = f.type === 'money' ? '#,##0.00' : f.type === 'quantity' ? '#,##0.##' : '@'
    const cell = sheet.getCell(1, i + 1)
    cell.value = f.label
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5EA8' } }
    if (f.options) {
      sheet.dataValidations.add(`${column.letter}2:${column.letter}2000`, {
        type: 'list', allowBlank: true, formulae: [`"${f.options.join(',')}"`], showErrorMessage: true
      })
    }
  })
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

// Dónde están los títulos y qué es cada columna. La persona puede corregirlo.
function locate(sheets, { sheet, headerRow, mapping } = {}) {
  const suggest = (rows, r) => matchColumns(FIELDS, COLUMN_NAMES, headerLabels(rows, r).map(normalizeText))
  let best = null
  sheets.forEach(({ rows }, index) => {
    if (Number.isInteger(sheet) && sheet !== index) return
    const fixed = Number.isInteger(headerRow) && headerRow >= 1 && headerRow <= rows.length ? headerRow - 1 : null
    for (let r = fixed ?? 0; r < (fixed === null ? Math.min(30, rows.length) : fixed + 1); r++) {
      const { mapping: found, score } = suggest(rows, r)
      const rank = score + ('sku' in found ? 300 : 0)
      if (!best || rank > best.rank) best = { sheet: index, headerRow: r, mapping: found, rank }
    }
  })
  if (!best) throw new Error('El archivo está vacío')
  // En la mayoría de listas la "Descripción" es el nombre del artículo.
  if (!('name' in best.mapping) && 'description' in best.mapping) {
    best.mapping.name = best.mapping.description
    delete best.mapping.description
  }
  if (mapping && Number.isInteger(sheet) && Number.isInteger(headerRow)) {
    best.mapping = {}
    for (const f of FIELDS) {
      const index = mapping[f.key]
      if (index === undefined || index === null || index === '') continue
      if (!Number.isInteger(index) || index < 0 || index > 500) throw new Error(`La columna de "${f.label}" no es válida`)
      best.mapping[f.key] = index
    }
  }
  return best
}

function readRow(cells, mapping, decimal) {
  const values = {}
  const errors = []
  for (const f of FIELDS) {
    if (!(f.key in mapping)) continue
    let raw = cells[mapping[f.key]]
    if (isBlank(raw)) continue
    if (f.type === 'money' || f.type === 'quantity') raw = toNumber(typeof raw === 'string' ? raw.replace('%', '') : raw, decimal) ?? raw
    try {
      let value = convert(f, raw)
      // En Excel una celda «19 %» llega como 0.19.
      if (f.key === 'taxPercent' && value > 0 && value < 1) value = Math.round(value * 10000) / 100
      if (typeof value === 'number' && value < 0) throw new Error('no puede ser negativo')
      if (f.key === 'taxPercent' && value > 100) throw new Error('debe estar entre 0 y 100')
      values[f.key] = value
    } catch (error) {
      errors.push(`${f.label}: ${error.message}`)
    }
  }
  for (const [key, options, label] of [['type', TYPES, 'Tipo'], ['taxKind', TAX_KINDS, 'Tipo de impuesto'], ['allowsDecimals', YES_NO, 'Permite decimales']]) {
    if (values[key] === undefined) continue
    const known = options[normalizeText(values[key])]
    if (known === undefined) errors.push(`${label}: "${values[key]}" no es una opción`)
    values[key] = known
  }
  // Consumo sin tarifa: 8 %, la de restaurantes y bares.
  if (values.taxKind === 'INC' && values.taxPercent === undefined) values.taxPercent = 8
  return { values, errors }
}

function checkTax(values, current, errors) {
  if (values.taxKind === undefined && values.taxPercent === undefined) return
  try { productTax(values.taxKind ?? current?.taxKind, values.taxPercent ?? current?.taxPercent) }
  catch (error) { errors.push(error.message) }
}

/** Compara el archivo con el catálogo. No guarda nada. */
export async function reviewFile(db, buffer, options = {}) {
  const sheets = await readForeignFile(buffer)
  const found = locate(sheets, options)
  const { rows } = sheets[found.sheet]
  const labels = headerLabels(rows, found.headerRow)
  const body = rows.map((cells, i) => ({ cells, line: i + 1 })).slice(found.headerRow + 1).filter((r) => r.cells.some((c) => !isBlank(c)))
  if (body.length > MAX_ROWS) throw new Error(`Son más de ${MAX_ROWS} filas: divide el archivo`)

  const layout = {
    sheets: sheets.map((s) => s.name),
    sheet: found.sheet,
    headerRow: found.headerRow + 1,
    mapping: found.mapping,
    fields: FIELDS.map(({ key, label, required }) => ({ key, label, required: Boolean(required) })),
    columns: labels.map((label, index) => ({
      index,
      label: label || `Columna ${index + 1}`,
      sample: String(body.find((r) => !isBlank(r.cells[index]))?.cells[index] ?? '').slice(0, 40)
    }))
  }
  if (!('sku' in found.mapping)) return { layout, items: [], needs: 'Indica qué columna es el SKU o código del artículo' }

  const numeric = FIELDS.filter((f) => ['money', 'quantity'].includes(f.type) && f.key in found.mapping)
  const decimal = detectDecimal(body.flatMap((r) => numeric.map((f) => r.cells[found.mapping[f.key]])))
  const { servicesOnly = false } = options
  const sells = (await db.companyProfile.findFirst({ select: { sells: true } }))?.sells
  const defaultType = servicesOnly || sells === 'SERVICES' ? 'SERVICE' : 'PRODUCT'
  const existing = new Map()
  const barcodes = new Map()
  const parents = new Set()
  for (const p of await db.product.findMany()) {
    if (p.parentId) parents.add(p.parentId)
    existing.set(p.sku.trim().toUpperCase(), p)
    if (p.barcode) barcodes.set(p.barcode.trim(), p)
  }

  const seen = new Map()
  const items = body.map(({ cells, line }) => {
    const { values, errors } = readRow(cells, found.mapping, decimal)
    const item = { line, sku: values.sku ?? '', name: values.name ?? '', errors, notes: [] }
    if (!values.sku) return { ...item, action: 'error', errors: ['No tiene SKU'] }

    const key = values.sku.toUpperCase()
    if (seen.has(key)) return { ...item, action: 'error', errors: [`El SKU está repetido en la fila ${seen.get(key)}`] }
    seen.set(key, line)

    const current = existing.get(key)
    if (current?.aiuConcept) return { ...item, action: 'error', errors: ['Ese SKU lo usa el programa para los contratos con AIU'] }
    checkTax(values, current, errors)
    const owner = values.barcode && (barcodes.get(values.barcode) ?? null)
    if (owner && owner !== current) errors.push(`El código de barras ya lo tiene ${owner.sku ?? `la fila ${owner.line}`}`)
    else if (values.barcode) barcodes.set(values.barcode, current ?? { line })

    if (!current) {
      if (!values.name) errors.push('Falta el nombre')
      if (values.price === undefined && !errors.some((e) => e.startsWith('Precio de venta'))) errors.push('Falta el precio de venta')
      const data = { type: defaultType, cost: 0, stock: 0, ...values }
      if (servicesOnly && data.type !== 'SERVICE') errors.push('El plan de tu empresa no incluye Inventario: solo servicios')
      if (data.type === 'SERVICE') {
        if (data.stock > 0) errors.push('Un servicio no lleva existencia')
        Object.assign(data, SERVICE_FIELDS)
      }
      if (!data.allowsDecimals && hasFraction(data.stock)) {
        if (values.allowsDecimals === false) errors.push('La existencia tiene decimales y el artículo no los permite')
        else { data.allowsDecimals = true; item.notes.push('Se activa «Permite decimales» porque la existencia los tiene') }
      }
      return errors.length ? { ...item, action: 'error' } : { ...item, action: 'create', data }
    }

    item.name = item.name || current.name
    const data = {}
    const changes = []
    const isService = (values.type ?? current.type) === 'SERVICE'
    if (servicesOnly && !isService) errors.push('El plan de tu empresa no incluye Inventario: solo servicios')
    if (values.type && values.type !== current.type) {
      if (current.type === 'KIT') errors.push('Es un kit: no se puede cambiar el tipo')
      else if (current.parentId || parents.has(current.id)) errors.push('Tiene variantes: no se puede cambiar el tipo')
      else if (isService && (current.tracksBatches || Number(current.stock) !== 0)) errors.push('Tiene existencia o lotes: cámbialo a servicio desde Editar')
    }
    for (const field of UPDATABLE) {
      const next = values[field]
      if (next === undefined || next === null || next === plain(current[field])) continue
      if (isService && ['minStock', 'maxStock'].includes(field)) continue
      data[field] = next
      changes.push({ field, label: FIELDS.find((f) => f.key === field).label, from: plain(current[field]), to: next })
    }
    if (data.allowsDecimals === false && hasFraction(plain(current.stock))) errors.push('Tiene existencia con decimales: no se puede quitar «Permite decimales»')
    if (values.stock !== undefined && values.stock !== plain(current.stock)) {
      item.notes.push(`La existencia no cambia (hay ${plain(current.stock)}): ajústala en Existencias`)
    }
    if (errors.length) return { ...item, action: 'error' }
    return { ...item, action: changes.length ? 'update' : 'same', id: current.id, data, changes }
  })
  return { layout, items }
}

const count = (items, action) => items.filter((i) => i.action === action).length

/** Vuelve a leer el archivo y guarda. `expected` evita guardar algo distinto a lo que se vio. */
export async function importFile(db, buffer, { options, updateExisting, expected, fileName }, user) {
  return db.$transaction(async (tx) => {
    await lock(tx)
    const { items } = await reviewFile(tx, buffer, options)
    if (count(items, 'create') !== expected?.create || count(items, 'update') !== expected?.update) {
      throw new Error('El catálogo cambió desde que revisaste el archivo. Revísalo de nuevo')
    }

    const changes = { created: [], updated: [] }
    for (const item of items) {
      if (item.action === 'create') {
        const product = await tx.product.create({ data: item.data })
        await recordInitialStock(tx, product, user.id)
        changes.created.push(product.id)
      } else if (item.action === 'update' && updateExisting) {
        await tx.product.update({ where: { id: item.id }, data: item.data })
        changes.updated.push({
          id: item.id, sku: item.sku,
          before: Object.fromEntries(item.changes.map((c) => [c.field, c.from])),
          after: Object.fromEntries(item.changes.map((c) => [c.field, c.to]))
        })
      }
    }
    if (changes.created.length + changes.updated.length === 0) throw new Error('No hay nada para importar')
    return save(tx, { fileName, changes, user })
  }, TX_OPTIONS)
}

const LIST = { id: true, fileName: true, createdCount: true, updatedCount: true, createdByName: true, createdAt: true, undoneAt: true, undoneByName: true }
const nameOf = async (tx, user) => (await tx.user.findUnique({ where: { id: user.id }, select: { name: true } }))?.name ?? null

const save = async (tx, { fileName, changes, user }) => tx.productImport.create({
  data: {
    fileName, changes, createdByName: await nameOf(tx, user),
    createdCount: changes.created.length, updatedCount: changes.updated.length
  },
  select: LIST
})

export const listImports = (db) => db.productImport.findMany({ select: LIST, orderBy: { id: 'desc' }, take: 100 })

/** Deja el catálogo como estaba, siempre que nada de lo importado se haya usado o cambiado. */
export async function undoImport(db, id, user) {
  return db.$transaction(async (tx) => {
    await lock(tx)
    const record = await tx.productImport.findUnique({ where: { id } })
    if (!record) throw new Error('Importación no encontrada')
    if (record.undoneAt) throw new Error('Esta importación ya se deshizo')
    const { created, updated } = record.changes
    if (updated.length && !user.permissions.includes('product.update')) throw new Error('No tienes permiso para editar productos')

    const used = await tx.product.findMany({
      where: {
        id: { in: created },
        OR: [
          { movements: { some: { reference: { not: 'INITIAL_STOCK' } } } }, { movements: { some: { reference: null } } },
          { batches: { some: {} } }, { invoicesDetails: { some: {} } }, { purchaseDetails: { some: {} } },
          { creditNoteDetails: { some: {} } }, { debitNoteDetails: { some: {} } }, { supportDocumentDetails: { some: {} } },
          { components: { some: {} } }, { partOfKits: { some: {} } }, { variants: { some: {} } },
          { stockTransfers: { some: {} } }, { priceHistory: { some: {} } }
        ]
      },
      select: { sku: true }
    })
    const current = new Map((await tx.product.findMany({ where: { id: { in: updated.map((u) => u.id) } } })).map((p) => [p.id, p]))
    const edited = updated.filter((u) => {
      const p = current.get(u.id)
      return !p || Object.entries(u.after).some(([k, v]) => plain(p[k]) !== v)
        || (u.before.allowsDecimals === false && hasFraction(plain(p.stock)))
    })
    const few = (list) => `${list.slice(0, 5).map((p) => p.sku).join(', ')}${list.length > 5 ? '…' : ''}`
    const reasons = []
    if (used.length) reasons.push(`${used.length} artículo(s) ya usados (${few(used)})`)
    if (edited.length) reasons.push(`${edited.length} artículo(s) editados después (${few(edited)})`)
    if (reasons.length) throw new Error(`No se puede deshacer porque ya hay ${reasons.join(' y ')}`)

    await tx.inventoryMovement.deleteMany({ where: { productId: { in: created } } })
    await tx.product.deleteMany({ where: { id: { in: created } } })
    for (const u of updated) await tx.product.update({ where: { id: u.id }, data: u.before })
    return tx.productImport.update({
      where: { id }, data: { undoneAt: new Date(), undoneByName: await nameOf(tx, user) }, select: LIST
    })
  }, TX_OPTIONS)
}
