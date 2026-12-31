import { endOfRange, formatDay, toBusinessDay } from '../../lib/dates.js'
import { round2 } from './journalEntry.service.js'
import { getBalanceSheet } from './report.service.js'

// Los dos estados financieros que explican qué cambió entre dos fechas. Salen
// de los mismos comprobantes que el Balance General y se comparan con él: si
// algo no cuadra, el reporte lo dice en vez de esconderlo.
//
// Ambos devuelven `rows` listas para pantalla, PDF y Excel:
// { kind: 'section' | 'row' | 'total', code?, label, values: [n, …] }

const NOMINAL = ['INCOME', 'EXPENSE', 'COST']
const CASH = '11'
// Cuentas que guardan depreciación, amortización y provisiones: cambian la utilidad sin mover plata.
const isContra = (account) => /^(129|139[89]|149[89]|159[2-9]|169[89])/.test(account.code)
const isLongTerm = (account) => /^(12|15|16)/.test(account.code) && !isContra(account)
const isFinancing = (account) => account.type === 'EQUITY' ? !account.code.startsWith('38') : /^(21|2355)/.test(account.code)
const isValuation = (account) => /^(19|38)/.test(account.code)

function readRange({ from, to } = {}) {
  const until = toBusinessDay(to || undefined)
  const since = toBusinessDay(from || `${until.slice(0, 4)}-01-01`)
  if (since > until) throw new Error('La fecha inicial no puede ser después de la final')
  return { from: since, to: until }
}

const creditOf = (line) => Number(line.credit) - Number(line.debit)

/**
 * Los renglones de los comprobantes del periodo, y los saldos con los que
 * empezó. Los saldos iniciales que se cargaron al estrenar Bi360 no son un
 * movimiento: hacen parte de con qué se empezó, aunque caigan en el periodo.
 */
async function loadPeriod(db, { from, to }) {
  const alive = { status: { not: 'VOID' } }
  const before = { ...alive, OR: [{ date: { lt: new Date(from) } }, { source: 'OPENING', date: { lte: endOfRange(to) } }] }
  const [accounts, opening, lines] = await Promise.all([
    db.account.findMany({ select: { id: true, code: true, name: true, type: true } }),
    db.journalEntryLine.groupBy({ by: ['accountId'], where: { journalEntry: before }, _sum: { debit: true, credit: true } }),
    db.journalEntryLine.findMany({
      where: { journalEntry: { ...alive, source: { not: 'OPENING' }, date: { gte: new Date(from), lte: endOfRange(to) } } },
      select: { accountId: true, debit: true, credit: true, journalEntryId: true, journalEntry: { select: { source: true } } }
    })
  ])
  const byId = new Map(accounts.map((a) => [a.id, a]))
  return {
    accounts,
    opening: opening.map((o) => ({ account: byId.get(o.accountId), credit: Number(o._sum.credit ?? 0) - Number(o._sum.debit ?? 0) })),
    lines: lines.map((l) => ({ account: byId.get(l.accountId), credit: creditOf(l), entry: l.journalEntryId, closing: l.journalEntry.source === 'CLOSING' }))
  }
}

const total = (lines) => round2(lines.reduce((sum, l) => sum + l.credit, 0))
const row = (label, value, code) => ({ kind: 'row', code: code ?? null, label, values: [round2(value)] })
const totalRow = (label, value) => ({ kind: 'total', code: null, label, values: [round2(value)] })
const section = (label) => ({ kind: 'section', code: null, label, values: [] })
const present = (rows) => rows.filter((r) => r.values.some((v) => Math.abs(v) >= 0.005))

function byAccount(lines) {
  const sums = new Map()
  for (const l of lines) sums.set(l.account, (sums.get(l.account) ?? 0) + l.credit)
  return [...sums].sort(([a], [b]) => a.code.localeCompare(b.code))
}

/* ───────────── Flujo de efectivo (método indirecto) ───────────── */

export async function getCashFlow(db, query) {
  const range = readRange(query)
  const [{ accounts, opening, lines: all }, balance] = await Promise.all([loadPeriod(db, range), getBalanceSheet(db, { asOf: range.to })])
  // El cierre solo pasa la utilidad al patrimonio.
  const lines = all.filter((l) => !l.closing)

  const entries = new Map()
  for (const line of lines) entries.set(line.entry, [...(entries.get(line.entry) ?? []), line])
  const buckets = { income: [], cash: [], adjust: [], working: [], investing: [], financing: [] }
  let saleResult = 0
  let nonCash = 0
  for (const entry of entries.values()) {
    // Al vender o dar de baja un activo, lo que se recibe es de inversión: su
    // depreciación y la ganancia o pérdida salen de operación.
    const disposal = entry.some((l) => isLongTerm(l.account) && l.credit > 0)
    const movesCash = entry.some((l) => l.account.code.startsWith(CASH))
    for (const line of entry) {
      const { account } = line
      if (account.code.startsWith(CASH)) buckets.cash.push(line)
      else if (NOMINAL.includes(account.type)) {
        buckets.income.push(line)
        if (disposal) saleResult += line.credit
      } else if (isContra(account) ? !disposal : isValuation(account)) buckets.adjust.push(line)
      else if (isLongTerm(account) || isContra(account)) {
        buckets.investing.push(line)
        if (!movesCash) nonCash += line.credit
      } else if (isFinancing(account)) {
        buckets.financing.push(line)
        if (!movesCash) nonCash += line.credit
      } else buckets.working.push(line)
    }
  }

  const groups = new Map(accounts.filter((a) => a.code.length === 2).map((a) => [a.code, a.name]))
  const working = new Map()
  for (const l of buckets.working) {
    const code = l.account.code.slice(0, 2)
    working.set(code, (working.get(code) ?? 0) + l.credit)
  }
  const netIncome = total(buckets.income)
  const operating = round2(netIncome - saleResult + total(buckets.adjust) + total(buckets.working))
  const investing = round2(total(buckets.investing) + saleResult)
  const financing = total(buckets.financing)
  const change = round2(operating + investing + financing)
  const start = round2(-total(opening.filter((o) => o.account.code.startsWith(CASH))))
  const end = round2(start + change)
  const inBalance = round2(balance.assets.filter((a) => a.code.startsWith(CASH)).reduce((s, a) => s + a.balance, 0))

  return {
    ...range,
    title: 'Estado de Flujo de Efectivo',
    subtitle: `Del ${formatDay(range.from)} al ${formatDay(range.to)}. Método indirecto`,
    columns: ['Valor'],
    rows: [
      section('Actividades de operación'),
      row(netIncome < 0 ? 'Pérdida del periodo' : 'Utilidad del periodo', netIncome),
      ...present([
        ...byAccount(buckets.adjust).map(([a, v]) => row(`${a.name} (no mueve efectivo)`, v, a.code)),
        row('Resultado en venta o baja de activos', -saleResult),
        ...[...working].sort(([a], [b]) => a.localeCompare(b)).map(([code, v]) => row(`Cambio en ${groups.get(code) ?? `grupo ${code}`}`, v, code))
      ]),
      totalRow('Efectivo neto de operación', operating),
      section('Actividades de inversión'),
      ...present([
        ...byAccount(buckets.investing).map(([a, v]) => row(a.name, v, a.code)),
        row('Resultado en venta o baja de activos', saleResult)
      ]),
      totalRow('Efectivo neto de inversión', investing),
      section('Actividades de financiación'),
      ...present(byAccount(buckets.financing).map(([a, v]) => row(a.name, v, a.code))),
      totalRow('Efectivo neto de financiación', financing),
      section('Efectivo'),
      totalRow(change < 0 ? 'Disminución del efectivo' : 'Aumento del efectivo', change),
      row(`Efectivo al empezar (${formatDay(range.from)})`, start),
      totalRow(`Efectivo al terminar (${formatDay(range.to)})`, end)
    ],
    summary: { operating, investing, financing, change, start, end },
    notes: Math.abs(round2(nonCash)) >= 0.01
      ? [`Hubo movimientos de inversión o financiación sin entrada ni salida de dinero, como comprar un activo a crédito (neto: $${Math.abs(round2(nonCash)).toLocaleString('es-CO')}). Su contrapartida aparece en los cambios de operación.`]
      : [],
    difference: round2(end - inBalance)
  }
}

/* ───────────── Cambios en el patrimonio ───────────── */

export async function getEquityChanges(db, query) {
  const range = readRange(query)
  const [{ opening, lines }, balance] = await Promise.all([loadPeriod(db, range), getBalanceSheet(db, { asOf: range.to })])

  const items = new Map()
  const at = (key, code, label) => items.get(key) ?? items.set(key, { code, label, start: 0, up: 0, down: 0 }).get(key)
  const move = (item, value) => { if (value > 0) item.up += value; else item.down += value }

  for (const o of opening) if (o.account.type === 'EQUITY') at(o.account.id, o.account.code, o.account.name).start += o.credit
  for (const l of lines) if (l.account.type === 'EQUITY') move(at(l.account.id, l.account.code, l.account.name), l.credit)

  // La utilidad que todavía no se ha pasado a una cuenta de patrimonio con el cierre.
  const result = { code: null, label: 'Resultado del ejercicio sin cerrar', up: 0, down: 0, start: opening.filter((o) => NOMINAL.includes(o.account.type)).reduce((s, o) => s + o.credit, 0) }
  const nominal = lines.filter((l) => NOMINAL.includes(l.account.type))
  const netIncome = total(nominal.filter((l) => !l.closing))
  move(result, netIncome)
  move(result, total(nominal.filter((l) => l.closing)))

  const rows = [...[...items.values()].sort((a, b) => a.code.localeCompare(b.code)), result]
    .map((i) => ({ kind: 'row', code: i.code, label: i.label, values: [i.start, i.up, i.down, i.start + i.up + i.down].map(round2) }))
  const sums = [0, 1, 2, 3].map((c) => round2(rows.reduce((s, r) => s + r.values[c], 0)))

  return {
    ...range,
    title: 'Estado de Cambios en el Patrimonio',
    subtitle: `Del ${formatDay(range.from)} al ${formatDay(range.to)}`,
    columns: ['Saldo inicial', 'Aumentos', 'Disminuciones', 'Saldo final'],
    rows: [...present(rows), { kind: 'total', code: null, label: 'Total patrimonio', values: sums }],
    summary: { start: sums[0], end: sums[3], netIncome },
    notes: [],
    difference: round2(sums[3] - balance.totalEquity)
  }
}
