import { withholdingBase } from '../../lib/aiu.js'
import { toBusinessDay } from '../../lib/dates.js'
import { lineTax } from '../../lib/tax.js'
import { withholdingAmounts, withholdingPercents } from '../../lib/withholdings.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { format2276 } from '../payroll/income.service.js'
import { payrollThirds } from './payroll.js'
import { DIAN, loadParties } from './parties.js'
import {
  CONCEPTS, FORMATS, FORMAT_YEAR, SMALL_BALANCE_UVT, SMALL_PAYMENT_UVT, UVT, allowedFormats, conceptOf, defaultConcept, formatOf,
  isAdvanceIncome, isAdvanceIva, isConsumption, isIva, isMunicipal, isTax, isWithheldIncome, isWithheldIva, parseConcept
} from './rules.js'

// Información exógena: qué se reporta de cada tercero en el año.
//
// Las ventas, compras, notas, pagos y retenciones salen de sus documentos,
// tengan o no comprobante. De la contabilidad salen los comprobantes hechos a
// mano (gastos, honorarios, arriendos...) y los saldos que no son de facturas.

const NONE = '' // llave de lo que no tiene tercero
const DOCUMENT_SOURCES = ['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'PAYMENT', 'PURCHASE', 'PURCHASE_PAYMENT', 'PURCHASE_RETURN']
const n = (value) => Number(value ?? 0)

export function parseOptions(query) {
  const year = Number(query.year)
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error('Escribe el año gravable')
  const uvt = Number(query.uvt || UVT[year])
  if (!uvt) throw new Error(`Escribe el valor de la UVT de ${year}`)
  if (!Number.isFinite(uvt) || uvt < 1000 || uvt > 1000000) throw new Error('El valor de la UVT no es válido')
  const flag = (value) => (value === undefined || value === '' ? null : value === 'true')
  return { year, uvt, skipSales: flag(query.skipSales), skipPurchases: flag(query.skipPurchases) }
}

/** Suma valores por formato, concepto y tercero. */
function createLedger() {
  const formats = Object.fromEntries(FORMATS.map((f) => [f.code, new Map()]))
  return {
    formats,
    add(format, concept, key, values) {
      const id = `${concept}|${key ?? NONE}`
      const row = formats[format].get(id) ?? { concept, key: key ?? NONE }
      for (const [name, value] of Object.entries(values)) row[name] = round2((row[name] ?? 0) + value)
      formats[format].set(id, row)
    }
  }
}

async function loadData(db, year) {
  // Con margen a los lados: el día de cada documento se decide en hora de Colombia.
  const from = new Date(`${year}-01-01T00:00:00Z`)
  const until = new Date(`${year + 1}-01-02T00:00:00Z`)
  const upTo = { lt: until }
  const day = (date) => toBusinessDay(date.toISOString())
  const inYear = (date) => day(date).startsWith(String(year))
  const notAfter = (date) => day(date) <= `${year}-12-31`

  const [invoices, purchases, supports, entries, accounts, settings, balances, income, posted, payroll] = await Promise.all([
    db.invoice.findMany({
      // Devuelta completa con una nota también queda anulada, pero sí fue venta.
      where: { OR: [{ status: { not: 'CANCELLED' } }, { creditNotes: { some: {} } }], orderDate: upTo },
      select: {
        id: true, orderPrefix: true, orderId: true, orderDate: true, orderReceiverNit: true, orderReceiverName: true, openingBalanceId: true, status: true, aiu: true,
        orderTotalAfterTax: true, orderTotalTax: true, consumptionTax: true, orderTotalDesc: true, orderTotalAmountDue: true, withheldAmount: true,
        retencion: true, reteica: true, reteiva: true,
        creditNotes: { select: { amount: true, tax: true, consumptionTax: true, createdAt: true } },
        debitNotes: { select: { amount: true, tax: true, consumptionTax: true, createdAt: true } },
        payments: { select: { amount: true, createdAt: true } },
        details: { select: { orderItemQuantity: true, orderItemPrice: true, orderItemDesc: true, product: { select: { type: true } } } }
      }
    }),
    db.purchase.findMany({
      where: { status: { not: 'CANCELLED' }, date: upTo },
      select: { id: true, supplierNit: true, supplierName: true, date: true, subtotal: true, tax: true, consumptionTax: true, total: true, retefuente: true, reteica: true, reteiva: true, withheld: true, openingBalanceId: true, kind: true, category: true,
        details: { select: { id: true, accountId: true, total: true, taxKind: true, taxPercent: true } },
        returns: { where: { status: 'ACTIVE' }, select: { date: true, subtotal: true, tax: true, consumptionTax: true, total: true, retefuente: true, reteica: true, reteiva: true, lines: { select: { detailId: true, total: true, tax: true } } } },
        payments: { where: { voidedAt: null }, select: { amount: true, createdAt: true } }
      }
    }),
    db.supportDocument.findMany({
      // El que respalda una compra no se cuenta otra vez.
      where: { status: { not: 'CANCELLED' }, purchaseId: null, date: upTo },
      select: {
        id: true, supplierNit: true, supplierName: true, date: true, subtotal: true, tax: true, retefuente: true, reteica: true, reteiva: true, expenseAccountId: true,
        details: { select: { product: { select: { type: true } } } },
        adjustments: { where: { status: 'ACTIVE' }, select: { subtotal: true, tax: true, retefuente: true, reteiva: true, createdAt: true } }
      }
    }),
    db.journalEntry.findMany({
      where: { status: 'POSTED', source: 'MANUAL', date: upTo },
      select: {
        id: true, type: true, number: true, date: true,
        lines: {
          select: {
            debit: true, credit: true, accountId: true, otherThirdPartyName: true, otherThirdPartyNit: true,
            customer: { select: { nit: true, name: true } }, supplier: { select: { nit: true, name: true } }
          }
        }
      }
    }),
    db.account.findMany({ orderBy: { code: 'asc' } }),
    db.accountingSettings.findFirst(),
    // Saldos de activo y pasivo que no son manuales. La cartera y las cuentas
    // por pagar de facturas se calculan con sus documentos, no desde aquí. Los
    // comprobantes de Nómina van sin tercero (nadie ve sueldos en Contabilidad).
    db.$queryRaw`
      SELECT l."accountId", COALESCE(c.nit, s.nit, l."otherThirdPartyNit") AS nit, COALESCE(c.name, s.name, l."otherThirdPartyName") AS name,
             SUM(l.debit - l.credit)::float8 AS value, COALESCE(SUM(l.debit - l.credit) FILTER (WHERE e.source = 'OPENING'), 0)::float8 AS opening
      FROM "JournalEntryLine" l
      JOIN "JournalEntry" e ON e.id = l."journalEntryId" AND e.status = 'POSTED' AND e.source NOT IN ('MANUAL', 'PAYROLL') AND e.date < ${until}
      JOIN "Account" a ON a.id = l."accountId" AND (a.code LIKE '13%' OR a.code LIKE '2%')
      LEFT JOIN "Customer" c ON c.id = l."customerId"
      LEFT JOIN "Supplier" s ON s.id = l."supplierId"
      WHERE NOT (e.source::text = ANY(${DOCUMENT_SOURCES}) AND l.description IN ('Cartera', 'Aplicación a cartera', 'Proveedores', 'Aplicación a cuentas por pagar'))
        AND NOT (e.source = 'OPENING' AND (l."customerId" IS NOT NULL OR l."supplierId" IS NOT NULL))
        AND (e.date AT TIME ZONE 'UTC')::date <= make_date(${year}::int, 12, 31)
      GROUP BY 1, 2, 3`,
    db.$queryRaw`
      SELECT COALESCE(SUM(l.credit - l.debit), 0)::float8 AS value FROM "JournalEntryLine" l
      JOIN "JournalEntry" e ON e.id = l."journalEntryId" AND e.status = 'POSTED' AND e.source <> 'CLOSING'
      JOIN "Account" a ON a.id = l."accountId" AND a.code LIKE '4%'
      WHERE EXTRACT(YEAR FROM e.date AT TIME ZONE 'UTC')::int = ${year}::int`,
    db.journalEntry.findMany({ where: { status: 'POSTED', source: { in: ['INVOICE', 'PURCHASE', 'SUPPORT_DOCUMENT'] }, date: { gte: from, ...upTo } }, select: { source: true, sourceId: true } }),
    db.journalEntry.count({ where: { status: 'POSTED', source: 'PAYROLL', date: { gte: from, ...upTo } } })
  ])
  return { invoices, purchases, supports, entries, accounts: new Map(accounts.map((a) => [a.id, a])), settings, balances, ledgerIncome: income[0].value, posted: new Set(posted.map((p) => `${p.source} ${p.sourceId}`)), inYear, notAfter, payroll: payroll > 0 }
}

/* ───────────── Ventas ───────────── */

const netOf = (note) => ({ tax: n(note.tax), consumption: n(note.consumptionTax), net: round2(n(note.amount) - n(note.tax)) })

/** Lo que el cliente retuvo en la factura, y cuánto de eso devolvieron sus notas. */
function withheldOf(invoice, net) {
  const amounts = withholdingAmounts(withholdingPercents(invoice), { base: withholdingBase(invoice.aiu, net), tax: n(invoice.orderTotalTax) - n(invoice.consumptionTax) })
  const credited = invoice.creditNotes.reduce((sum, note) => sum + n(note.amount), 0)
  // Con porcentaje pero sin valor descontado: facturas de antes de que las
  // retenciones bajaran el saldo, si no es que una nota las devolvió todas.
  if (!n(invoice.withheldAmount) && !credited) return { amounts: null, returned: 0, credited, unapplied: amounts.total > 0 }
  return { amounts, returned: Math.max(0, round2(amounts.total - n(invoice.withheldAmount))), credited, unapplied: false }
}

function addSales(ledger, parties, data, review) {
  const receivable = new Map()
  let unapplied = 0
  for (const invoice of data.invoices) {
    if (!data.notAfter(invoice.orderDate)) continue
    const key = parties.see(invoice.orderReceiverNit, invoice.orderReceiverName)
    const tax = n(invoice.orderTotalTax)
    const net = round2(n(invoice.orderTotalAfterTax) - tax - n(invoice.orderTotalDesc))
    const held = withheldOf(invoice, net)
    // Qué parte de lo retenido devolvió una nota: en proporción a su valor.
    const heldBy = (note) => (held.credited > 0 ? (held.returned * n(note.amount)) / held.credited : 0)

    if (!invoice.openingBalanceId) {
      if (data.inYear(invoice.orderDate)) {
        ledger.add('1007', '4001', key, { income: net, returns: 0 })
        const consumption = n(invoice.consumptionTax)
        if (tax > 0) ledger.add('1006', '', key, { iva: round2(tax - consumption), ivaReturns: 0, consumption })
        if (held.unapplied) unapplied++
        if (held.amounts) addWithheld(ledger, key, invoice, net, held.amounts, 1)
      }
    }
    for (const note of invoice.creditNotes.filter((x) => data.inYear(x.createdAt))) {
      const { tax: noteTax, consumption, net: noteNet } = netOf(note)
      if (!invoice.openingBalanceId) ledger.add('1007', '4001', key, { income: 0, returns: noteNet })
      const iva = round2(noteTax - consumption)
      if (iva > 0) ledger.add('1005', '', key, { iva: 0, ivaReturns: iva })
      if (consumption > 0) ledger.add('1006', '', key, { iva: 0, ivaReturns: 0, consumption: -consumption })
      if (held.amounts?.total > 0 && !invoice.openingBalanceId) addWithheld(ledger, key, invoice, net, held.amounts, -heldBy(note) / held.amounts.total)
    }
    for (const note of invoice.debitNotes.filter((x) => data.inYear(x.createdAt))) {
      const { tax: noteTax, consumption, net: noteNet } = netOf(note)
      ledger.add('1007', '4001', key, { income: noteNet, returns: 0 })
      if (noteTax > 0) ledger.add('1006', '', key, { iva: round2(noteTax - consumption), ivaReturns: 0, consumption })
    }

    // Lo que debía el 31 de diciembre: lo de hoy, sin lo que pasó después.
    const late = (list) => list.filter((x) => !data.notAfter(x.createdAt))
    const due = n(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax)
      + late(invoice.creditNotes).reduce((sum, x) => sum + n(x.amount) - heldBy(x), 0)
      - late(invoice.debitNotes).reduce((sum, x) => sum + n(x.amount), 0)
    const paid = invoice.payments.filter((p) => data.notAfter(p.createdAt)).reduce((sum, p) => sum + n(p.amount), 0)
    receivable.set(key ?? NONE, round2((receivable.get(key ?? NONE) ?? 0) + due - paid))
  }
  for (const [key, value] of receivable) ledger.add('1008', '1315', key || null, { balance: value })
  if (unapplied) {
    review.push({ level: 'warning', title: 'Facturas con porcentaje de retención que no descontó el saldo', detail: `Son ${unapplied}, hechas antes de que Bi360 descontara las retenciones. No van en el formato 1003: si tu cliente sí retuvo, agrégalas con su certificado.`, href: '/' })
  }
}

function addWithheld(ledger, key, invoice, net, amounts, factor) {
  const lineNet = (d) => n(d.orderItemQuantity) * n(d.orderItemPrice) - n(d.orderItemDesc)
  const all = invoice.details.reduce((sum, d) => sum + lineNet(d), 0)
  const services = all > 0 ? invoice.details.filter((d) => d.product?.type === 'SERVICE').reduce((sum, d) => sum + lineNet(d), 0) / all : 0
  const base = withholdingBase(invoice.aiu, net)
  if (amounts.retefuente > 0) {
    for (const [concept, share] of [['1302', 1 - services], ['1303', services]]) {
      if (share > 1e-9) ledger.add('1003', concept, key, { base: base * share * factor, withheld: amounts.retefuente * share * factor })
    }
  }
  if (amounts.reteiva > 0) ledger.add('1003', '1309', key, { base: (n(invoice.orderTotalTax) - n(invoice.consumptionTax)) * factor, withheld: amounts.reteiva * factor })
}

/* ───────────── Compras ───────────── */

// El IVA que la empresa no descuenta es parte del costo; el consumo, siempre.
function addCost(ledger, key, concept, { net, iva, consumption = 0 }, toCost) {
  ledger.add('1001', concept, key, { deductible: net, ivaCost: toCost ? iva : 0 })
  if (consumption > 0) ledger.add('1001', '5066', key, { deductible: consumption })
  if (iva > 0 && !toCost) ledger.add('1005', '', key, { iva, ivaReturns: 0 })
}

function addSupport(ledger, key, concept, { net, iva, retefuente, reteiva }, { toCost, abroad }) {
  ledger.add('1001', concept.slice(0, 4), key, {
    [concept.endsWith('N') ? 'nonDeductible' : 'deductible']: net, ivaCost: toCost ? iva : 0, withheldIncome: retefuente, [abroad ? 'withheldIvaForeign' : 'withheldIva']: reteiva
  })
  if (iva > 0 && !toCost) ledger.add('1005', '', key, { iva, ivaReturns: 0 })
}

// Un gasto puede ir a varias cuentas: cada renglón se reporta con el concepto de la suya.
const BY_CATEGORY = { SERVICES: '5004', FEES: '5002', RENT: '5005', UTILITIES: '5004' }
function expenseRows(purchase, data) {
  const fallback = BY_CATEGORY[purchase.category] ?? '5016'
  return purchase.details.map((d) => {
    const account = data.accounts.get(d.accountId || data.settings?.supportExpenseAccountId)
    // Sin cuenta escogida en el renglón, la clase de gasto dice más que la cuenta general.
    const own = account && d.accountId && conceptOf(account)
    return { ...d, concept: own && own !== 'NONE' && formatOf(own.slice(0, 4)) === '1001' ? own : fallback }
  })
}

/** Un gasto, o con `sign` -1 lo que devolvió el proveedor. */
function addExpense(ledger, key, rows, held, { toCost, abroad, sign = 1 }) {
  for (const { concept, net, tax, taxKind } of rows) {
    const code = concept.slice(0, 4)
    ledger.add('1001', code, key, { [concept.endsWith('N') ? 'nonDeductible' : 'deductible']: sign * net, ivaCost: toCost && taxKind === 'IVA' ? sign * tax : 0 })
    if (taxKind === 'INC' && tax > 0) ledger.add('1001', '5066', key, { deductible: sign * tax })
  }
  const iva = round2(rows.filter((r) => r.taxKind === 'IVA').reduce((sum, r) => sum + r.tax, 0))
  if (iva > 0 && !toCost) ledger.add(sign > 0 ? '1005' : '1006', '', key, sign > 0 ? { iva, ivaReturns: 0 } : { iva: 0, ivaReturns: iva, consumption: 0 })
  if (held.retefuente > 0 || held.reteiva > 0) {
    const main = [...rows].sort((a, b) => b.net - a.net)[0].concept.slice(0, 4)
    ledger.add('1001', main, key, { withheldIncome: sign * held.retefuente, [abroad ? 'withheldIvaForeign' : 'withheldIva']: sign * held.reteiva })
  }
}

/** Devoluciones y rebajas del año: bajan la compra; el IVA que se devuelve se reporta aparte. */
function addReturns(ledger, key, purchase, rows, data, how) {
  const byDetail = new Map(rows.map((r) => [r.id, r]))
  for (const note of purchase.returns.filter((x) => data.inYear(x.date))) {
    const lines = note.lines.map((l) => ({ concept: byDetail.get(l.detailId).concept, taxKind: byDetail.get(l.detailId).taxKind, net: n(l.total), tax: n(l.tax) }))
    addExpense(ledger, key, lines, { retefuente: n(note.retefuente), reteiva: n(note.reteiva) }, { ...how, sign: -1 })
  }
}

function addPurchases(ledger, parties, data, review, manualExpenses) {
  const toCost = Boolean(data.settings?.purchaseTaxToCost)
  for (const purchase of data.purchases) {
    if (!data.notAfter(purchase.date)) continue
    const key = parties.see(purchase.supplierNit, purchase.supplierName)
    const how = { toCost, abroad: Boolean(key) && parties.livesAbroad(key) }
    const isExpense = purchase.kind === 'EXPENSE'
    const rows = isExpense ? expenseRows(purchase, data) : purchase.details.map((d) => ({ ...d, concept: '5007' }))
    if (isExpense && data.inYear(purchase.date)) {
      const iva = round2(n(purchase.tax) - n(purchase.consumptionTax))
      addExpense(ledger, key, rows.map((r) => ({ ...r, net: n(r.total), tax: lineTax(n(r.total), r.taxPercent ?? 0) })), withholdingAmounts(purchase, { base: n(purchase.subtotal), tax: iva }), how)
    } else if (!purchase.openingBalanceId && data.inYear(purchase.date)) {
      const consumption = n(purchase.consumptionTax)
      const iva = round2(n(purchase.tax) - consumption)
      addCost(ledger, key, '5007', { net: n(purchase.subtotal), iva, consumption }, toCost)
      if (n(purchase.withheld) > 0) {
        const { retefuente, reteiva } = withholdingAmounts(purchase, { base: n(purchase.subtotal), tax: iva })
        ledger.add('1001', '5007', key, { withheldIncome: retefuente, [key && parties.livesAbroad(key) ? 'withheldIvaForeign' : 'withheldIva']: reteiva })
      }
    }
    addReturns(ledger, key, purchase, rows, data, how)
    const paid = purchase.payments.filter((p) => data.notAfter(p.createdAt)).reduce((sum, p) => sum + n(p.amount), 0)
    const returned = purchase.returns.filter((x) => data.notAfter(x.date)).reduce((sum, x) => sum + n(x.total) - n(x.retefuente) - n(x.reteica) - n(x.reteiva), 0)
    ledger.add('1009', '2201', key, { balance: round2(n(purchase.total) - n(purchase.withheld) - returned - paid) })
  }

  let repeated = 0
  for (const doc of data.supports) {
    const notes = doc.adjustments.filter((a) => data.inYear(a.createdAt))
    const isThisYear = data.inYear(doc.date)
    if (!isThisYear && !notes.length) continue
    const key = parties.see(doc.supplierNit, doc.supplierName)
    // Sin comprobante propio, alguien pudo hacerlo a mano: entonces ya está contado.
    const same = !isThisYear || data.posted.has(`SUPPORT_DOCUMENT ${doc.id}`) ? -1 : manualExpenses.findIndex((e) => e.key === key && key && [n(doc.subtotal), n(doc.subtotal) + n(doc.tax)].some((value) => Math.abs(value - e.value) <= 1))
    if (same >= 0) { manualExpenses.splice(same, 1); repeated++; continue }
    const goods = doc.details.length > 0 && doc.details.every((d) => d.product && d.product.type !== 'SERVICE')
    const chosen = doc.expenseAccountId && data.accounts.get(doc.expenseAccountId)
    const own = chosen && conceptOf(chosen)
    const concept = own && own !== 'NONE' && formatOf(own.slice(0, 4)) === '1001' ? own : goods ? '5007' : '5004'
    const how = { toCost, abroad: Boolean(key) && parties.livesAbroad(key) }
    if (isThisYear) addSupport(ledger, key, concept, { net: n(doc.subtotal), iva: n(doc.tax), ...withholdingAmounts(doc, { base: n(doc.subtotal), tax: n(doc.tax) }) }, how)
    // La nota del mismo año baja la compra; el IVA que se devuelve se reporta aparte.
    for (const note of notes) {
      addSupport(ledger, key, concept, { net: -n(note.subtotal), iva: toCost ? -n(note.tax) : 0, retefuente: -n(note.retefuente), reteiva: -n(note.reteiva) }, how)
      if (!toCost && n(note.tax) > 0) ledger.add('1006', '', key, { iva: 0, ivaReturns: n(note.tax), consumption: 0 })
    }
  }
  if (repeated) review.push({ level: 'info', title: 'Documentos soporte que ya tenían comprobante', detail: `${repeated === 1 ? 'Uno coincide' : `${repeated} coinciden`} en tercero y valor con un comprobante manual. Cada pago se cuenta una sola vez.`, href: '/documento-soporte' })
}

/* ───────────── Comprobantes manuales y saldos ───────────── */

const ENTRY_TYPES = { DIARIO: 'Diario', INGRESO: 'Ingreso', EGRESO: 'Egreso', AJUSTE: 'Ajuste', CIERRE: 'Cierre' }
const STOCK = /^(14|15|16|17|61|62|71|72|73)/

function readEntries(parties, data) {
  return data.entries.filter((e) => data.notAfter(e.date)).map((entry) => {
    const lines = entry.lines.map((l) => {
      const account = data.accounts.get(l.accountId)
      const name = l.customer?.name ?? l.supplier?.name ?? l.otherThirdPartyName
      return { account, debit: n(l.debit), credit: n(l.credit), key: parties.see(l.customer?.nit ?? l.supplier?.nit ?? l.otherThirdPartyNit, name) }
    })
    // Si solo hay un tercero en el comprobante, las líneas sin tercero son de él.
    const keys = new Set(lines.map((l) => l.key).filter(Boolean))
    if (keys.size === 1) for (const line of lines) line.key ??= [...keys][0]
    return {
      ...entry, lines, isInYear: data.inYear(entry.date),
      isSale: lines.some((l) => l.account.code.startsWith('41')),
      isPurchase: lines.some((l) => /^(14|62)/.test(l.account.code) && l.debit > 0) && !lines.some((l) => STOCK.test(l.account.code) && l.credit > 0)
    }
  })
}

/** Si las ventas o compras de Bi360 no hacen comprobante, los manuales son de esas mismas. */
function duplicates(entries, data, options) {
  const missing = (list, source) => list.some((d) => !d.openingBalanceId && data.inYear(d.orderDate ?? d.date) && !data.posted.has(`${source} ${d.id}`))
  const sales = entries.filter((e) => e.isInYear && e.isSale).length
  const purchases = entries.filter((e) => e.isInYear && e.isPurchase).length
  return {
    sales, purchases,
    skipSales: options.skipSales ?? (sales > 0 && missing(data.invoices, 'INVOICE')),
    skipPurchases: options.skipPurchases ?? (purchases > 0 && missing(data.purchases, 'PURCHASE'))
  }
}

function addEntries(ledger, entries, data, manual, loose) {
  const expenses = []
  const { accountsReceivableAccountId: receivable, accountsPayableAccountId: payable } = data.settings ?? {}
  const balances = new Map()

  for (const entry of entries) {
    const lose = (account, value) => {
      const before = loose.get(account.id) ?? { value: 0, entries: new Set() }
      loose.set(account.id, { account, value: round2(before.value + Math.abs(value)), entries: before.entries.add(`${ENTRY_TYPES[entry.type] ?? entry.type} ${entry.number}`) })
    }
    const skipped = (entry.isSale && manual.skipSales) || (entry.isPurchase && manual.skipPurchases)
    for (const l of entry.lines) {
      if (!/^(13|2)/.test(l.account.code) || skipped) continue
      if ((l.account.id === receivable && manual.skipSales) || (l.account.id === payable && manual.skipPurchases)) continue
      const id = `${l.account.id}|${l.key ?? NONE}`
      balances.set(id, { account: l.account, key: l.key, value: round2((balances.get(id)?.value ?? 0) + l.debit - l.credit) })
    }
    if (!entry.isInYear || skipped) continue

    // Traslados, costo de ventas, depreciaciones y amortizaciones no son pagos.
    const isInternal = entry.lines.some((l) => STOCK.test(l.account.code) && l.credit > 0)
    const isCost = !isInternal && entry.lines.some((l) => /^(14|15|16|17|5|6|7)/.test(l.account.code) && l.debit > 0)
    const isIncome = entry.lines.some((l) => l.account.code[0] === '4' && l.credit > 0)
    let main = null
    for (const l of entry.lines) {
      const { account, key } = l
      const concept = conceptOf(account)
      if (concept === 'NONE') continue
      const format = formatOf(concept.slice(0, 4))
      if (format === '1001' && !isInternal) {
        const value = STOCK.test(account.code) ? l.debit : l.debit - l.credit
        if (!value) continue
        if (!key) { lose(account, value); continue }
        ledger.add('1001', concept.slice(0, 4), key, { [concept.endsWith('N') ? 'nonDeductible' : 'deductible']: value })
        expenses.push({ key, value })
        if (!main || value > main.value) main = { concept: concept.slice(0, 4), value }
      } else if (format === '1007') {
        if (!key) { lose(account, l.credit - l.debit); continue }
        ledger.add('1007', concept, key, { income: l.credit, returns: l.debit })
      }
    }
    for (const { account, key, debit, credit } of entry.lines) {
      const is = (test) => test(account)
      if (is(isIva) && isCost && debit > 0) {
        if (key) ledger.add('1005', '', key, { iva: debit, ivaReturns: 0 })
        else lose(account, debit)
      } else if ((is(isIva) || is(isConsumption)) && isIncome && credit > 0) {
        if (!key) lose(account, credit)
        else ledger.add('1006', '', key, { iva: is(isIva) ? credit : 0, ivaReturns: 0, consumption: is(isIva) ? 0 : credit })
      } else if ((is(isWithheldIncome) || is(isWithheldIva)) && credit > 0) {
        if (!key) lose(account, credit)
        else ledger.add('1001', main?.concept ?? '5007', key, { [is(isWithheldIva) ? 'withheldIva' : 'withheldIncome']: credit })
      } else if ((is(isAdvanceIncome) || is(isAdvanceIva)) && debit > 0) {
        if (!key) lose(account, debit)
        else ledger.add('1003', is(isAdvanceIva) ? '1309' : '1308', key, { base: 0, withheld: debit })
      }
    }
  }
  return { expenses, balances }
}

function addBalances(ledger, parties, data, balances, loose, payroll) {
  for (const row of data.balances) {
    const account = data.accounts.get(row.accountId)
    // Lo retenido en un documento soporte lleva al vendedor, pero se le debe a la DIAN.
    const key = isWithheldIncome(account) || isWithheldIva(account) ? null : parties.see(row.nit, row.name)
    const id = `${account.id}|${key ?? NONE}`
    balances.set(id, { account, key, value: round2((balances.get(id)?.value ?? 0) + row.value) })
  }
  for (const { accountId, key, value } of payroll?.moves ?? []) {
    const id = `${accountId}|${key ?? NONE}`
    balances.set(id, { account: data.accounts.get(accountId), key, value: round2((balances.get(id)?.value ?? 0) + value) })
  }
  for (const { concept, key, value } of payroll?.contributions ?? []) ledger.add('1001', concept, key, { deductible: value })
  for (const { account, key: known, value } of balances.values()) {
    const concept = conceptOf(account)
    if (concept === 'NONE' || Math.abs(value) < 0.5) continue
    const format = formatOf(concept)
    if (format !== '1008' && format !== '1009') continue
    // Los impuestos nacionales se le deben a la DIAN; los municipales, a cada municipio.
    const key = known ?? (isTax(account) && !isMunicipal(account) ? parties.see(DIAN) : null)
    if (!key) {
      const before = loose.get(account.id) ?? { value: 0, entries: new Set() }
      loose.set(account.id, { ...before, account, value: round2(before.value + Math.abs(value)) })
      continue
    }
    const natural = format === '1008' ? value : -value
    ledger.add(format, concept, key, { balance: concept === '1318' ? Math.abs(value) : natural })
  }
}

/** Un cliente con saldo a favor es una deuda de la empresa, y al revés. */
function reclassify(ledger) {
  for (const [from, to, concept] of [['1008', '1009', '2206'], ['1009', '1008', '1317']]) {
    for (const [id, row] of ledger.formats[from]) {
      if (row.balance >= 0) continue
      ledger.formats[from].delete(id)
      ledger.add(to, concept, row.key || null, { balance: -row.balance })
    }
  }
}

/* ───────────── Filas ───────────── */

function buildRows(format, ledger, parties, uvt, review) {
  const moneyKeys = format.columns.filter((c) => c.type === 'money').map((c) => c.key)
  const clean = (row) => Object.fromEntries(moneyKeys.map((k) => [k, Math.round(row[k] ?? 0)]))
  const source = [...ledger.formats[format.code].values()]
  const smallLimit = { 1001: SMALL_PAYMENT_UVT, 1008: SMALL_BALANCE_UVT, 1009: SMALL_BALANCE_UVT }[format.code] * uvt || 0

  const total = new Map()
  const withheld = new Set()
  for (const row of source) {
    total.set(row.key, (total.get(row.key) ?? 0) + (row.balance ?? (row.deductible ?? 0) + (row.nonDeductible ?? 0)))
    if ((row.withheldIncome ?? 0) + (row.withheldIva ?? 0) > 0) withheld.add(row.key)
  }
  const isSmall = (key) => smallLimit > 0 && total.get(key) < smallLimit && !withheld.has(key)

  const rows = new Map()
  const negatives = []
  for (const row of source) {
    const values = clean(row)
    if (moneyKeys.every((k) => values[k] === 0)) continue
    if (moneyKeys.some((k) => values[k] < 0)) { negatives.push(row.key ? parties.describe(row.key).name : 'Cuantías menores'); for (const k of moneyKeys) values[k] = Math.max(0, values[k]) }
    const grouped = !row.key || isSmall(row.key)
    const id = `${row.concept}|${grouped ? NONE : row.key}`
    const current = rows.get(id)
    if (current) { for (const k of moneyKeys) current.values[k] += values[k]; continue }
    const who = grouped ? null : parties.describe(row.key)
    rows.set(id, {
      key: grouped ? null : row.key, values,
      fields: who?.fields ?? parties.grouped(undefined, format.code === '1005' ? 'CONSUMIDOR FINAL' : undefined)
    })
    rows.get(id).concept = row.concept
  }
  if (negatives.length) {
    review.push({ level: 'warning', title: `Valores negativos en el formato ${format.code}`, detail: `Quedaron en 0 porque la DIAN no recibe negativos: ${[...new Set(negatives)].slice(0, 8).join(', ')}.`, href: '/contabilidad/comprobantes' })
  }
  return [...rows.values()]
    .filter((r) => moneyKeys.some((k) => r.values[k] > 0))
    .sort((a, b) => a.concept.localeCompare(b.concept) || (a.key === null) - (b.key === null) || (a.fields.company || a.fields.lastName1).localeCompare(b.fields.company || b.fields.lastName1))
    .map((r) => ({ concept: r.concept, ...r.fields, ...r.values }))
}

function reviewParties(ledger, reported, parties) {
  const people = [...reported].map((key) => ({ key, ...parties.describe(key) })).filter((p) => p.key !== DIAN)
  const entry = (p) => ({ name: p.name || p.key, id: p.key, missing: p.missing, kind: p.kind, recordId: p.recordId })
  return {
    incomplete: people.filter((p) => p.missing.length).map(entry).sort((a, b) => a.name.localeCompare(b.name)),
    persons: people.filter((p) => p.isPerson).length, foreign: people.filter((p) => p.isForeign).map((p) => p.name)
  }
}

export async function buildExogena(db, options) {
  const { year, uvt } = options
  const [data, parties] = [await loadData(db, year), await loadParties(db)]
  const ledger = createLedger()
  const review = []
  const loose = new Map() // cuentas con movimientos sin tercero

  const entries = readEntries(parties, data)
  const manual = duplicates(entries, data, options)
  addSales(ledger, parties, data, review)
  const { expenses, balances } = addEntries(ledger, entries, data, manual, loose)
  addPurchases(ledger, parties, data, review, expenses)
  const payroll = data.payroll ? await payrollThirds(db, { year, parties, accounts: data.accounts, openings: data.balances, seesPayroll: options.seesPayroll }) : null
  addBalances(ledger, parties, data, balances, loose, payroll)
  reclassify(ledger)

  // Un pago o una deuda siempre tiene dueño: sin documento no se puede reportar.
  const unknownSuppliers = ['1001', '1005', '1009'].some((f) => [...ledger.formats[f].values()].some((r) => !r.key && (r.deductible > 0 || r.iva > 0 || (f === '1009' && r.balance > 0))))
  if (unknownSuppliers) review.push({ level: 'warning', title: 'Compras sin el documento del proveedor', detail: 'Quedaron en «Cuantías menores». Escribe el NIT o la cédula en la compra o en el documento soporte para reportarlas a su nombre.', href: '/compras' })

  const formats = FORMATS.map((f) => {
    const rows = buildRows(f, ledger, parties, uvt, review)
    const totals = Object.fromEntries(f.columns.filter((c) => c.type === 'money').map((c) => [c.key, rows.reduce((sum, r) => sum + r[c.key], 0)]))
    return { ...f, rows, totals }
  })
  const reported = new Set(formats.flatMap((f) => f.rows.map((r) => r.id)).filter((id) => id !== '222222222'))
  const people = reviewParties(ledger, reported, parties)

  let labor = null
  if (data.payroll && !options.seesPayroll) review.push({ level: 'warning', title: 'Formato 2276 y datos de la nómina', detail: 'El 2276, los aportes (1001) y las deudas laborales (1009) dejan ver los sueldos: los ve y los descarga quien tiene permiso de ver la nómina. Este archivo no los trae.' })
  else if (data.payroll) {
    const { missing, unpaid, opening, ...format } = await format2276(db, year)
    labor = missing
    if (format.rows.length) formats.push(format)
    if (unpaid) review.push({ level: 'warning', title: 'Nóminas sin el pago registrado', detail: 'El 2276 va por la fecha de pago. En las que no tienen pago se tomó la fecha programada: registra los pagos.', href: '/nomina/pagos' })
    if (opening.length) review.push({ level: 'warning', title: 'Pagos anteriores a Bi360', detail: `Empezaron a liquidarse en Bi360 a mitad de año: ${opening.slice(0, 8).join(', ')}. Escribe lo que les pagaron antes en Nómina → Certificados 220.`, href: '/nomina/certificados' })
    const lacking = payroll.entities.filter((e) => !e.nit)
    if (lacking.length) review.push({ level: 'warning', title: 'Falta el NIT de entidades de la nómina', detail: `Sin el NIT, sus aportes no salen en los formatos: ${lacking.map((e) => e.name).join(', ')}. Escríbelo más abajo.` })
    if (payroll.unnamed.length) review.push({ level: 'warning', title: 'Descuentos de nómina sin el NIT de a quién se le giran', detail: `Lo que se les debe no salió en el formato 1009: ${payroll.unnamed.join(', ')}. Escríbelo en Nómina → Descuentos fijos.`, href: '/nomina/descuentos' })
    review.push({ level: 'info', title: 'Aportes y deudas de la nómina', detail: 'El 1001 lleva los aportes completos, con la parte que se le descuenta al trabajador. El 1009 lleva lo que se debía al 31 de diciembre a cada persona y entidad.' })
  }

  // El ICA es del municipio, no de quien lo retuvo: Bi360 no sabe el NIT de cada alcaldía.
  const lost = [...loose.values()].filter((l) => l.value >= 1)
  const municipal = lost.filter((l) => isTax(l.account) && isMunicipal(l.account))
  if (municipal.length) review.push({ level: 'warning', title: 'Impuestos del municipio', detail: `Van a nombre de la alcaldía, y Bi360 no sabe su NIT. Agrégalos en el archivo: ${municipal.map((l) => `${l.account.code} ${l.account.name}, $${Math.round(l.value).toLocaleString('es-CO')}`).join('; ')}.` })

  const income = formats.find((f) => f.code === '1007').totals
  const declared = round2(income.income - income.returns)
  const accounted = round2(data.ledgerIncome)
  if (year !== FORMAT_YEAR) review.unshift({ level: 'warning', title: `Los formatos son los del año gravable ${FORMAT_YEAR}`, detail: `Confirma con tu contador si las versiones y los conceptos de ${year} son los mismos.` })
  if (people.foreign.length) review.push({ level: 'warning', title: 'Terceros del exterior', detail: `El código de su país no sale en el archivo: escríbelo antes de cargarlo. ${people.foreign.slice(0, 8).join(', ')}.` })
  if (people.persons) review.push({ level: 'info', title: 'Nombres y apellidos', detail: `Hay ${people.persons === 1 ? 'una persona natural' : `${people.persons} personas naturales`}. Bi360 separa el nombre tomando las dos últimas palabras como apellidos: revísalo en el archivo.` })
  if (formats.find((f) => f.code === '1003').rows.some((r) => r.base === 0)) review.push({ level: 'warning', title: 'Retenciones sin base', detail: 'Las que registraste en un comprobante no dicen sobre qué valor se calcularon. Escribe la base con el certificado del cliente.', href: '/contabilidad/comprobantes' })

  return {
    year, uvt, generatedAt: new Date(), company: { name: parties.company?.businessName, nit: parties.company?.nit },
    options: { manualSales: manual.sales, manualPurchases: manual.purchases, skipSales: manual.skipSales, skipPurchases: manual.skipPurchases },
    formats, review, incomplete: [...people.incomplete, ...(labor ?? [])],
    payrollEntities: options.seesPayroll ? payroll?.entities ?? [] : [],
    withoutParty: lost.filter((l) => !municipal.includes(l)).map(({ account, value, entries: from }) => ({ code: account.code, name: account.name, value, entries: [...from] })).sort((a, b) => b.value - a.value),
    check: { declared, accounted, difference: round2(declared - accounted) }
  }
}

/* ───────────── Cuentas y conceptos ───────────── */

export async function listConcepts(db) {
  const accounts = await db.account.findMany({ where: { allowsEntries: true }, orderBy: { code: 'asc' } })
  return {
    concepts: Object.entries(CONCEPTS).map(([format, list]) => ({ format, list: Object.entries(list).map(([code, name]) => ({ code, name })) })),
    accounts: accounts.filter((a) => allowedFormats(a.code).length).map((a) => ({
      id: a.id, code: a.code, name: a.name, active: a.active, formats: allowedFormats(a.code), concept: conceptOf(a), suggested: defaultConcept(a), chosen: Boolean(a.exogenaConcept)
    }))
  }
}

export async function setConcept(db, accountId, value) {
  const account = await db.account.findUnique({ where: { id: String(accountId) } })
  if (!account) throw new Error('Esa cuenta no existe')
  const concept = parseConcept(account, value)
  await db.account.update({ where: { id: account.id }, data: { exogenaConcept: concept === defaultConcept(account) ? null : concept } })
  return listConcepts(db)
}
