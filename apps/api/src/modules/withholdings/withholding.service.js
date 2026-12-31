import { toBusinessDay } from '../../lib/dates.js'
import { withholdingAmounts, withholdingPercents } from '../../lib/withholdings.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { documentKey } from '../exogena/parties.js'

// Lo que la empresa le retuvo a sus proveedores, en compras y documentos
// soporte: el resumen del mes para declarar y el certificado de cada uno.

export const KINDS = { retefuente: 'Retención en la fuente', reteica: 'ReteICA', reteiva: 'ReteIVA' }
const KEYS = Object.keys(KINDS)
const DAY = /^\d{4}-\d{2}-\d{2}$/
const n = (value) => Number(value ?? 0)

/* ───────────── Porcentajes sugeridos ───────────── */

const EMPTY = { retefuente: 0, reteica: 0, reteiva: 0, retefuenteBase: 0, reteicaBase: 0, reteivaBase: 0 }

// En gastos el porcentaje cambia según lo que se paga; el reteIVA es el mismo de las compras.
const EXPENSE_KINDS = { SERVICES: 'Servicios', FEES: 'Honorarios', RENT: 'Arriendo' }
const EXPENSE_FIELDS = ['retefuente', 'retefuenteBase', 'reteica', 'reteicaBase']

export async function getWithholdingSettings(db) {
  const saved = await db.withholdingSettings.findFirst()
  return {
    ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, n(saved?.[key])])),
    expenses: Object.fromEntries(Object.keys(EXPENSE_KINDS).map((kind) => [kind, Object.fromEntries(EXPENSE_FIELDS.map((key) => [key, n(saved?.expenses?.[kind]?.[key])]))]))
  }
}

function readExpenseSettings(body) {
  return Object.fromEntries(Object.entries(EXPENSE_KINDS).map(([kind, name]) => {
    const given = body?.[kind] ?? {}
    const { retefuente, reteica } = withholdingPercents({ reteFuentePercent: given.retefuente || 0, reteIcaPercent: given.reteica || 0 })
    const row = { retefuente, reteica }
    for (const key of ['retefuente', 'reteica']) {
      const base = Number(given[`${key}Base`] || 0)
      if (!Number.isFinite(base) || base < 0 || base > 1e11) throw new Error(`La base mínima de ${KINDS[key]} en ${name} no es válida`)
      row[`${key}Base`] = round2(base)
    }
    return [kind, row]
  }))
}

export async function saveWithholdingSettings(db, body) {
  const given = (key) => (body[key] === '' ? 0 : body[key])
  const data = withholdingPercents({ reteFuentePercent: given('retefuente') ?? 0, reteIcaPercent: given('reteica') ?? 0, reteIvaPercent: given('reteiva') ?? 0 })
  for (const key of KEYS) {
    const base = Number(given(`${key}Base`) ?? 0)
    if (!Number.isFinite(base) || base < 0 || base > 1e11) throw new Error(`La base mínima de ${KINDS[key]} no es válida`)
    data[`${key}Base`] = round2(base)
  }
  // Quien no manda los de gastos no los cambia.
  if (body.expenses !== undefined) data.expenses = readExpenseSettings(body.expenses)
  const saved = await db.withholdingSettings.findFirst()
  if (saved) await db.withholdingSettings.update({ where: { id: saved.id }, data })
  else await db.withholdingSettings.create({ data })
  return getWithholdingSettings(db)
}

/** Porcentajes propios de un proveedor. Vacío: los de la empresa. */
export function supplierWithholdings(body) {
  const data = {}
  for (const key of KEYS) {
    if (body[key] === undefined) continue
    const value = body[key]
    if (value === null || String(value).trim() === '') { data[key] = null; continue }
    const percent = Number(value)
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error(`${KINDS[key]}: escribe un porcentaje entre 0 y 100, o déjalo vacío`)
    data[key] = percent
  }
  return data
}

/* ───────────── Lo retenido en un periodo ───────────── */

export function parsePeriod({ from, to }) {
  if (!DAY.test(from ?? '') || !DAY.test(to ?? '')) throw new Error('Elige el periodo')
  toBusinessDay(from); toBusinessDay(to)
  if (from > to) throw new Error('La fecha inicial va antes que la final')
  return { from, to }
}

const GOODS = 'Compra de bienes'
const OTHER = 'Servicios y otros pagos'
const BY_CATEGORY = { SERVICES: 'Servicios', FEES: 'Honorarios', RENT: 'Arrendamientos' }
const conceptOfPurchase = (p) => (p.kind === 'EXPENSE' ? BY_CATEGORY[p.category] ?? OTHER : GOODS)

/** Cada documento con retención del periodo; las notas de ajuste restan. */
async function loadMovements(db, { from, to }) {
  // Con un día de margen: el día de cada documento se decide en hora de Colombia.
  const range = { gte: new Date(Date.parse(from) - 864e5), lt: new Date(Date.parse(to) + 2 * 864e5) }
  const dayOf = (date) => toBusinessDay(date.toISOString())
  const inside = (date) => dayOf(date) >= from && dayOf(date) <= to
  const withholds = { OR: KEYS.map((key) => ({ [key]: { gt: 0 } })) }

  const [purchases, returns, supports, notes] = await Promise.all([
    db.purchase.findMany({ where: { status: { not: 'CANCELLED' }, date: range, withheld: { gt: 0 } } }),
    // Una devolución deshace la retención en el mes en que se hizo.
    db.purchaseReturn.findMany({ where: { status: 'ACTIVE', date: range, ...withholds, purchase: { status: { not: 'CANCELLED' } } }, include: { purchase: true } }),
    // El que respalda una compra repite las retenciones de ella: no se cuenta otra vez.
    db.supportDocument.findMany({ where: { status: { not: 'CANCELLED' }, purchaseId: null, date: range, ...withholds }, include: { details: { include: { product: { select: { type: true } } } } } }),
    db.supportAdjustment.findMany({
      where: { status: 'ACTIVE', createdAt: range, ...withholds, supportDocument: { status: { not: 'CANCELLED' }, purchaseId: null } },
      include: { supportDocument: { include: { details: { include: { product: { select: { type: true } } } } } } }
    })
  ])
  const conceptOf = (doc) => (doc.details.length && doc.details.every((d) => d.product && d.product.type !== 'SERVICE') ? GOODS : OTHER)
  const codeOf = (doc) => (doc.number ? `${doc.prefix}-${doc.number}` : `Borrador ${doc.id}`)
  const movement = (doc, extra, { base, tax, sign = 1, amounts }) => ({
    supplierName: doc.supplierName, supplierNit: doc.supplierNit, ...extra,
    base: round2(sign * base), tax: round2(sign * tax),
    percents: Object.fromEntries(KEYS.map((key) => [key, n(doc[key])])),
    amounts: Object.fromEntries(KEYS.map((key) => [key, round2(sign * amounts[key])]))
  })
  return [
    ...purchases.map((p) => {
      const base = n(p.subtotal)
      const tax = round2(n(p.tax) - n(p.consumptionTax))
      return { date: p.date, row: movement(p, { kind: p.kind === 'EXPENSE' ? 'EXPENSE' : 'PURCHASE', id: p.id, code: p.invoiceNumber || `Compra ${p.id}`, concept: conceptOfPurchase(p) }, { base, tax, amounts: withholdingAmounts(p, { base, tax }) }) }
    }),
    ...returns.map((note) => {
      const p = note.purchase
      const amounts = Object.fromEntries(KEYS.map((key) => [key, n(note[key])]))
      return { date: note.date, row: movement(p, { kind: 'RETURN', id: p.id, code: `${note.kind === 'RETURN' ? 'Devolución' : 'Rebaja'} de ${p.invoiceNumber || `Compra ${p.id}`}`, concept: conceptOfPurchase(p) }, { base: n(note.subtotal), tax: round2(n(note.tax) - n(note.consumptionTax)), sign: -1, amounts }) }
    }),
    ...supports.map((d) => ({
      date: d.date, row: movement(d, { kind: 'SUPPORT', id: d.id, code: codeOf(d), concept: conceptOf(d) }, { base: d.subtotal, tax: d.tax, amounts: withholdingAmounts(d, { base: d.subtotal, tax: d.tax }) })
    })),
    ...notes.map((note) => {
      const doc = note.supportDocument
      return { date: note.createdAt, row: movement(doc, { kind: 'ADJUSTMENT', id: doc.id, code: `Nota de ajuste a ${codeOf(doc)}`, concept: conceptOf(doc) }, { base: note.subtotal, tax: note.tax, sign: -1, amounts: note }) }
    })
  ].filter((m) => inside(m.date)).map((m) => ({ ...m.row, day: dayOf(m.date) })).sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id)
}

const add = (target, movement) => {
  for (const key of KEYS) {
    target[key] = round2((target[key] ?? 0) + movement.amounts[key])
    // La base del reteIVA es el IVA; la de las otras dos, el valor sin IVA.
    if (movement.percents[key] > 0) target[`${key}Base`] = round2((target[`${key}Base`] ?? 0) + (key === 'reteiva' ? movement.tax : movement.base))
    else target[`${key}Base`] ??= 0
  }
  target.total = round2(KEYS.reduce((sum, key) => sum + target[key], 0))
  return target
}
const keyOf = (m) => documentKey(m.supplierNit) || `nombre:${m.supplierName.trim().toLowerCase()}`

export async function withholdingReport(db, query) {
  const period = parsePeriod(query)
  const movements = await loadMovements(db, period)
  const suppliers = new Map()
  const totals = add({}, { amounts: { retefuente: 0, reteica: 0, reteiva: 0 }, percents: {} })
  for (const m of movements) {
    const key = keyOf(m)
    if (!suppliers.has(key)) suppliers.set(key, { key, name: m.supplierName, nit: m.supplierNit, documents: 0 })
    const row = suppliers.get(key)
    row.documents++
    add(row, m)
    add(totals, m)
  }
  return { ...period, totals, suppliers: [...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name)), documents: movements }
}

/** Lo que dice el certificado: una fila por concepto y porcentaje de cada retención. */
export async function certificateData(db, key, query) {
  const period = parsePeriod(query)
  const kinds = query.kind ? [String(query.kind)] : KEYS
  if (kinds.some((kind) => !Object.hasOwn(KINDS, kind))) throw new Error('Elige la retención del certificado')
  const mine = (await loadMovements(db, period)).filter((m) => keyOf(m) === key)
  const sections = kinds.map((kind) => {
    const rows = new Map()
    for (const m of mine) {
      if (!(m.percents[kind] > 0)) continue
      const id = `${m.concept}|${m.percents[kind]}`
      const row = rows.get(id) ?? { concept: m.concept, percent: m.percents[kind], base: 0, amount: 0 }
      row.base = round2(row.base + (kind === 'reteiva' ? m.tax : m.base))
      row.amount = round2(row.amount + m.amounts[kind])
      rows.set(id, row)
    }
    const list = [...rows.values()].filter((r) => r.base !== 0 || r.amount !== 0)
    return { kind, title: KINDS[kind], rows: list, total: round2(list.reduce((sum, r) => sum + r.amount, 0)) }
  }).filter((s) => s.rows.length)
  if (!sections.length) throw new Error('A este proveedor no se le retuvo en ese periodo')

  const nit = mine[0].supplierNit
  const supplier = (await db.supplier.findMany({ orderBy: { active: 'desc' } })).find((s) => documentKey(s.nit) === key)
  return { ...period, sections, supplier: { name: supplier?.name ?? mine[0].supplierName, nit: supplier?.nit ?? nit, dv: supplier?.dv, documentType: supplier?.documentType, address: [supplier?.address, supplier?.city].filter(Boolean).join(', ') }, company: await db.companyProfile.findFirst() }
}
