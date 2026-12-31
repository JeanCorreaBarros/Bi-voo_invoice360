import ExcelJS from 'exceljs'
import { priceIn } from '../../lib/priceList.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { readForeignFile } from '../openingBalances/foreignFile.js'
import { NAMES, detectDecimal, headerLabels, matchColumns, toNumber } from '../openingBalances/foreignMapping.js'
import { MAX_ROWS, normalizeText } from '../openingBalances/sections.js'
import { isBlank } from '../openingBalances/values.js'
import { VISIBLE } from '../products/product.service.js'

export const ROUNDING = [0, 10, 50, 100, 500, 1000]
const COUNTS = { _count: { select: { items: true, customers: { where: { active: true } } } } }
const text = (value, max) => String(value ?? '').trim().slice(0, max)

const present = ({ _count, ...list }) => ({ ...list, percent: Number(list.percent), itemCount: _count.items, customerCount: _count.customers })

export const listPriceLists = async (db) => (await db.priceList.findMany({ include: COUNTS, orderBy: [{ active: 'desc' }, { name: 'asc' }] })).map(present)

async function getRow(db, id) {
  const list = await db.priceList.findUnique({ where: { id: String(id) }, include: COUNTS })
  if (!list) throw new Error('Esa lista de precios no existe')
  return list
}

function readPrice(value, name) {
  const price = Number(value)
  if (!Number.isFinite(price) || price < 0 || price > 999999999999) throw new Error(`El precio de «${name}» no es válido`)
  return round2(price)
}

async function readList(db, body, id) {
  const name = text(body.name, 80)
  if (!name) throw new Error('Escribe el nombre de la lista')
  if (normalizeText(name) === 'general') throw new Error('«General» es el precio normal de cada producto: usa otro nombre')
  const percent = Number(body.percent || 0)
  if (!Number.isFinite(percent) || percent <= -100 || percent > 1000) throw new Error('El porcentaje debe estar entre -99 y 1000')
  const rounding = Number(body.rounding || 0)
  if (!ROUNDING.includes(rounding)) throw new Error('Elige un redondeo de la lista')
  const same = await db.priceList.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, NOT: { id: id ?? '' } } })
  if (same) throw new Error(`Ya existe la lista «${same.name}»`)
  return { name, description: text(body.description, 200) || null, percent: round2(percent), rounding }
}

export async function createPriceList(db, body, userId) {
  return present(await db.priceList.create({ data: { ...await readList(db, body), userId }, include: COUNTS }))
}

export async function updatePriceList(db, id, body) {
  await getRow(db, id)
  return present(await db.priceList.update({ where: { id }, data: await readList(db, body, id), include: COUNTS }))
}

export async function setPriceListActive(db, id, active) {
  await getRow(db, id)
  return present(await db.priceList.update({ where: { id }, data: { active: Boolean(active) }, include: COUNTS }))
}

export async function deletePriceList(db, id) {
  const list = await getRow(db, id)
  const used = await db.customer.count({ where: { priceListId: id } })
  if (used) throw new Error(`${used === 1 ? 'Un cliente tiene' : `${used} clientes tienen`} la lista «${list.name}». Cámbiasela primero, o desactívala`)
  return db.priceList.delete({ where: { id } })
}

const PRODUCT = { id: true, name: true, sku: true, type: true, price: true, cost: true, taxKind: true, taxPercent: true }
const products = (db) => db.product.findMany({ where: { active: true, ...VISIBLE }, select: PRODUCT, orderBy: { name: 'asc' } })
const writtenPrices = async (db, id) => new Map((await db.priceListItem.findMany({ where: { priceListId: id } })).map((i) => [i.productId, Number(i.price)]))

/** La lista con todos los productos: precio general, precio escrito y el que queda. */
export async function getPriceList(db, id) {
  const list = await getRow(db, id)
  const [all, written] = [await products(db), await writtenPrices(db, id)]
  return { ...present(list), products: all.map((p) => ({ ...p, written: written.get(p.id) ?? null, final: priceIn(list, written.get(p.id), p.price) })) }
}

/** Lo que necesita quien vende: el precio de cada producto en esa lista. */
export async function pricesOf(db, id) {
  const list = await getRow(db, id)
  if (!list.active) throw new Error(`La lista «${list.name}» está desactivada`)
  const [all, written] = [await products(db), await writtenPrices(db, id)]
  return { id: list.id, name: list.name, prices: Object.fromEntries(all.map((p) => [p.id, priceIn(list, written.get(p.id), p.price)])) }
}

/** Guarda precios escritos. Un precio vacío vuelve al porcentaje de la lista. */
export async function savePrices(db, id, items) {
  const list = await getRow(db, id)
  if (!Array.isArray(items) || !items.length) throw new Error('No hay precios por guardar')
  if (items.length > MAX_ROWS) throw new Error(`Son más de ${MAX_ROWS} precios: súbelos por partes`)
  const known = new Map((await db.product.findMany({ where: { id: { in: items.map((i) => String(i.productId)) }, ...VISIBLE }, select: { id: true, name: true } })).map((p) => [p.id, p]))
  const rows = items.map((i) => {
    const product = known.get(String(i.productId))
    if (!product) throw new Error('Uno de los productos no existe')
    return { priceListId: list.id, productId: product.id, price: isBlank(i.price) ? null : readPrice(i.price, product.name) }
  })
  await db.$transaction([
    db.priceListItem.deleteMany({ where: { priceListId: list.id, productId: { in: rows.map((r) => r.productId) } } }),
    db.priceListItem.createMany({ data: rows.filter((r) => r.price !== null) }),
    db.priceList.update({ where: { id: list.id }, data: { updatedAt: new Date() } })
  ])
  return getPriceList(db, id)
}

/* ───────────── Excel ───────────── */

const COLUMNS = [
  { key: 'sku', label: 'SKU', type: 'text', required: true, width: 20 },
  { key: 'name', label: 'Producto', type: 'text', width: 44 },
  { key: 'general', label: 'Precio general', type: 'money', width: 18 },
  { key: 'price', label: 'Precio en esta lista', type: 'money', width: 22 }
]
const COLUMN_NAMES = {
  sku: NAMES.inventory.sku ?? ['sku', 'codigo', 'referencia'],
  name: NAMES.inventory.name,
  general: ['precio general', 'precio normal', 'precio publico'],
  price: ['precio en esta lista', 'precio de la lista', 'precio lista', 'precio nuevo', 'nuevo precio', 'precio mayorista', 'precio distribuidor', ...NAMES.inventory.price]
}

export async function buildWorkbook(db, id) {
  const list = await getPriceList(db, id)
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Precios', { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = COLUMNS.map((c) => ({ header: c.label, key: c.key, width: c.width, style: { numFmt: c.type === 'money' ? '#,##0.00' : '@' } }))
  sheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5EA8' } }
  })
  for (const p of list.products) sheet.addRow({ sku: p.sku, name: p.name, general: p.price, price: p.written })
  return { name: list.name, buffer: Buffer.from(await workbook.xlsx.writeBuffer()) }
}

function locate(sheets) {
  let best = null
  for (const { rows } of sheets) {
    for (let r = 0; r < Math.min(30, rows.length); r++) {
      const { mapping, score } = matchColumns(COLUMNS, COLUMN_NAMES, headerLabels(rows, r).map(normalizeText))
      if ('sku' in mapping && 'price' in mapping && (!best || score > best.score)) best = { rows, headerRow: r, mapping, score }
    }
  }
  if (!best) throw new Error('El archivo debe tener una columna con el SKU y otra con el precio de la lista. Descarga la plantilla y llénala')
  return best
}

/** Lee el archivo y dice qué cambiaría. No guarda nada. */
export async function reviewPrices(db, id, buffer) {
  const list = await getPriceList(db, id)
  const { rows, headerRow, mapping } = locate(await readForeignFile(buffer))
  const body = rows.map((cells, i) => ({ cells, line: i + 1 })).slice(headerRow + 1).filter((r) => r.cells.some((c) => !isBlank(c)))
  if (body.length > MAX_ROWS) throw new Error(`Son más de ${MAX_ROWS} filas: divide el archivo`)
  const decimal = detectDecimal(body.map((r) => r.cells[mapping.price]))
  const bySku = new Map(list.products.map((p) => [p.sku.trim().toUpperCase(), p]))
  const seen = new Map()
  const errors = []
  const changes = []
  let same = 0
  for (const { cells, line } of body) {
    const sku = String(cells[mapping.sku] ?? '').trim()
    const fail = (message) => errors.push({ line, sku, message })
    if (!sku) { fail('No tiene SKU'); continue }
    const product = bySku.get(sku.toUpperCase())
    if (!product) { fail('Ese SKU no está en el catálogo, o está inactivo'); continue }
    if (seen.has(product.id)) { fail(`Está repetido: ya salió en la fila ${seen.get(product.id)}`); continue }
    seen.set(product.id, line)
    const raw = cells[mapping.price]
    let price = null
    if (!isBlank(raw)) {
      price = toNumber(raw, decimal)
      if (price === null || !Number.isFinite(price) || price < 0) { fail(`«${raw}» no es un precio válido`); continue }
      price = round2(price)
    }
    if (price === product.written) same++
    else changes.push({ productId: product.id, sku: product.sku, name: product.name, general: product.price, before: product.final, price })
  }
  return { errors, changes, same }
}

/** Guarda los precios de las filas buenas. `expected` evita guardar algo distinto a lo que se vio. */
export async function importPrices(db, id, buffer, expected) {
  const { changes } = await reviewPrices(db, id, buffer)
  if (!changes.length) throw new Error('El archivo no cambia ningún precio')
  if (changes.length !== Number(expected)) throw new Error('El catálogo cambió desde que revisaste el archivo. Revísalo de nuevo')
  await savePrices(db, id, changes)
  return { saved: changes.length }
}
