import { voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { moneyAccount, payableKey, postEntry } from './accounts.js'
import { CONTRIBUTIONS, DEDUCTIONS } from './concepts.js'
import { TX, amount, fullName, loadSettings, lockPayroll, num, show } from './common.js'
import { dayOf, toDate } from './calendar.js'
import { readMoney } from './money.js'
import { runName } from './run.service.js'

// Lo que la nómina deja por pagar: a cada persona, la planilla de aportes, el
// fondo de cesantías y a quien se le gira lo descontado.

const THIRD = ['LIBRANZA', 'EMBARGO', 'VOLUNTARY', 'OTHER', 'DISCOUNT']
const KINDS = { WAGES: 'Pago a empleados', CONTRIBUTIONS: 'Planilla de aportes', SEVERANCE: 'Consignación de cesantías', THIRD: 'Giro de descuentos' }
const LIVE = { voidedAt: null }
const pay2 = (v) => Math.round(v * 100) / 100

async function contributionsDue(db, month) {
  const [lines, paid] = await Promise.all([
    db.payrollLine.findMany({ where: { code: { in: Object.keys(CONTRIBUTIONS) }, slip: { ...(month ? { month } : {}), run: { status: 'APPROVED' } } }, select: { code: true, amount: true, slip: { select: { month: true, person: true } } } }),
    db.payrollPayment.findMany({ where: { kind: 'CONTRIBUTIONS', ...LIVE, ...(month ? { month } : {}) }, select: { month: true, detail: true } })
  ])
  const months = new Map()
  const of = (m) => months.get(m) ?? months.set(m, { month: m, codes: {} }).get(m)
  for (const l of lines) { const c = of(l.slip.month).codes; c[l.code] = pay2((c[l.code] ?? 0) + num(l.amount)) }
  for (const p of paid) { const c = of(p.month).codes; for (const [code, value] of Object.entries(p.detail ?? {})) c[code] = pay2((c[code] ?? 0) - num(value)) }
  return [...months.values()].map((m) => ({ ...m, total: pay2(Object.values(m.codes).reduce((t, v) => t + v, 0)) }))
}

async function thirdDue(db) {
  const [lines, paid] = await Promise.all([
    db.payrollLine.findMany({ where: { side: 'DEDUCT', code: { in: THIRD }, slip: { run: { status: 'APPROVED' } } }, select: { code: true, name: true, amount: true, deduction: { select: { beneficiary: true, beneficiaryNit: true } } } }),
    db.payrollPayment.findMany({ where: { kind: 'THIRD', ...LIVE }, select: { target: true, amount: true } })
  ])
  const targets = new Map()
  for (const l of lines) {
    const who = l.deduction?.beneficiary || l.name
    const key = `${l.code}|${who}`.slice(0, 200)
    const row = targets.get(key) ?? { target: key, code: l.code, name: who, concept: DEDUCTIONS[l.code] ?? 'Otro descuento', nit: l.deduction?.beneficiaryNit ?? null, total: 0 }
    row.total = pay2(row.total + num(l.amount))
    targets.set(key, row)
  }
  for (const p of paid) if (targets.has(p.target)) targets.get(p.target).total = pay2(targets.get(p.target).total - num(p.amount))
  return [...targets.values()].filter((t) => t.total > 0)
}

async function severanceDue(db) {
  const runs = await db.payrollRun.findMany({ where: { kind: 'SEVERANCE', status: 'APPROVED' }, include: { slips: { include: { lines: { where: { side: 'FUND' } } } } }, orderBy: { toDate: 'desc' } })
  const paid = await db.payrollPayment.findMany({ where: { kind: 'SEVERANCE', ...LIVE }, select: { runId: true } })
  return runs.filter((r) => !paid.some((p) => p.runId === r.id)).map((r) => {
    const funds = new Map()
    for (const s of r.slips) for (const l of s.lines) { const f = s.person.severanceFund || 'Sin fondo escrito'; funds.set(f, (funds.get(f) ?? 0) + num(l.amount)) }
    return { runId: r.id, name: runName(r), total: [...funds.values()].reduce((t, v) => t + v, 0), funds: [...funds].map(([name, value]) => ({ name, value })), limit: `${Number(dayOf(r.toDate).slice(0, 4)) + 1}-02-14` }
  }).filter((r) => r.total > 0)
}

export async function listPending(db) {
  const [runs, contributions, severance, third, banks] = await Promise.all([
    db.payrollRun.findMany({ where: { status: 'APPROVED', slips: { some: { paymentId: null, net: { gt: 0 } } } }, include: { slips: { where: { paymentId: null, net: { gt: 0 } }, orderBy: { id: 'asc' } } }, orderBy: { payDate: 'desc' } }),
    contributionsDue(db), severanceDue(db), thirdDue(db),
    db.bankAccount.findMany({ where: { active: true }, select: { id: true, bankName: true, accountNumber: true }, orderBy: { bankName: 'asc' } })
  ])
  return {
    wages: runs.map((r) => ({ runId: r.id, number: r.number, name: runName(r), payDay: dayOf(r.payDate), total: r.slips.reduce((t, s) => t + num(s.net), 0), slips: r.slips.map((s) => ({ id: s.id, name: s.person.name, document: s.person.document, net: num(s.net), bank: s.person.bankAccount ? `${s.person.bankName ?? 'Banco'} ${s.person.bankAccount}` : null })) })),
    contributions: contributions.filter((m) => m.total !== 0).sort((a, b) => b.month.localeCompare(a.month)).map((m) => ({ ...m, rows: grouped(m.codes) })),
    severance, third, banks: banks.map((b) => ({ id: b.id, name: `${b.bankName} ${b.accountNumber}` }))
  }
}
/** Salud (trabajador + empresa), pensión, etc., como se ven en la planilla. */
function grouped(codes) {
  const rows = new Map()
  for (const [code, value] of Object.entries(codes)) if (value) rows.set(CONTRIBUTIONS[code], pay2((rows.get(CONTRIBUTIONS[code]) ?? 0) + value))
  return [...rows].map(([name, value]) => ({ name, value }))
}

const viewPayment = (p, runs, users, banks) => ({
  id: p.id, kind: p.kind, kindName: KINDS[p.kind], day: dayOf(p.date), amount: num(p.amount), extra: num(p.extra), method: p.method, bank: banks.get(p.bankAccountId) ?? null, reference: p.reference, voidedAt: p.voidedAt, user: users.get(p.userId) ?? null, runId: p.runId,
  about: p.kind === 'CONTRIBUTIONS' ? `Aportes de ${p.month.split('-').reverse().join('/')}` : p.kind === 'THIRD' ? p.target.split('|').slice(1).join('|') : runs.get(p.runId) ?? '', people: p._count?.slips ?? 0
})
export async function listPayments(db, { page = 1 } = {}) {
  const take = 20
  const [rows, total] = await Promise.all([
    db.payrollPayment.findMany({ orderBy: [{ date: 'desc' }, { id: 'desc' }], take, skip: (Math.max(1, Number(page) || 1) - 1) * take, include: { _count: { select: { slips: true } } } }), db.payrollPayment.count()
  ])
  const [runs, users, banks] = await Promise.all([
    db.payrollRun.findMany({ where: { id: { in: rows.map((r) => r.runId).filter(Boolean) } } }), db.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter(Boolean) } }, select: { id: true, name: true } }),
    db.bankAccount.findMany({ select: { id: true, bankName: true, accountNumber: true } })
  ])
  const maps = [new Map(runs.map((r) => [r.id, runName(r)])), new Map(users.map((u) => [u.id, u.name])), new Map(banks.map((b) => [b.id, `${b.bankName} ${b.accountNumber}`]))]
  return { data: rows.map((p) => viewPayment(p, ...maps)), meta: { total, pages: Math.max(1, Math.ceil(total / take)) } }
}

export async function pay(db, body, userId, withAccounting) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    if (!Object.hasOwn(KINDS, body.kind ?? '')) throw new Error('Elige qué vas a pagar')
    const { day, ...money } = await readMoney(tx, body)
    const data = { ...money, kind: body.kind, date: toDate(day), userId }
    const moves = []
    let description
    let slipIds = []

    if (body.kind === 'WAGES') {
      const wanted = [...new Set((body.slipIds ?? []).map(Number))]
      const slips = await tx.payrollSlip.findMany({ where: { id: { in: wanted }, runId: Number(body.runId) || 0, run: { status: 'APPROVED' } }, include: { run: true } })
      if (!slips.length || slips.length !== wanted.length) throw new Error('Elige a quién le vas a pagar')
      if (slips.some((s) => s.paymentId)) throw new Error('A alguno ya se le pagó: actualiza la página')
      data.runId = slips[0].runId
      data.amount = slips.reduce((t, s) => t + num(s.net), 0)
      if (data.amount <= 0) throw new Error('No hay nada por pagar')
      slipIds = wanted
      moves.push(['wagesPayable', data.amount])
      description = `Pago de ${runName(slips[0].run).toLowerCase()}`
    } else if (body.kind === 'CONTRIBUTIONS') {
      const due = (await contributionsDue(tx, String(body.month ?? ''))).find((m) => m.month === body.month)
      if (!due || due.total <= 0) throw new Error('No hay aportes por pagar en ese mes')
      const total = amount(body.total ?? due.total, 'lo que pagaste en la planilla', { min: 1 })
      data.extra = pay2(total - due.total)
      // La planilla redondea hacia arriba y puede cobrar mora; menos de lo debido es un error.
      if (data.extra < -100) throw new Error(`La planilla no puede ser menor que los aportes de la nómina ($${due.total.toLocaleString('es-CO')})`)
      Object.assign(data, { month: due.month, amount: total, detail: due.codes })
      for (const [code, value] of Object.entries(due.codes)) moves.push([payableKey(code), value])
      moves.push(['adjustment', data.extra, null, 'Redondeo o mora de la planilla'])
      description = `Pago de aportes de ${due.month.split('-').reverse().join('/')}`
    } else if (body.kind === 'SEVERANCE') {
      const due = (await severanceDue(tx)).find((r) => r.runId === Number(body.runId))
      if (!due) throw new Error('Esas cesantías ya se consignaron')
      Object.assign(data, { runId: due.runId, amount: due.total })
      moves.push(['severancePayable', due.total])
      description = `Consignación de cesantías: ${due.name.toLowerCase()}`
    } else {
      const due = (await thirdDue(tx)).find((t) => t.target === body.target)
      if (!due) throw new Error('Eso ya se giró')
      Object.assign(data, { target: due.target, amount: due.total })
      moves.push([payableKey(due.code), due.total])
      description = `Giro de descuentos de nómina a ${due.name}`
    }

    const payment = await tx.payrollPayment.create({ data })
    if (slipIds.length) await tx.payrollSlip.updateMany({ where: { id: { in: slipIds } }, data: { paymentId: payment.id } })
    const settings = await loadSettings(tx)
    if (withAccounting && settings.postEntries) {
      moves.push([{ accountId: await moneyAccount(tx, money.method, money.bankAccountId) }, -num(data.amount), null, 'Salida de dinero'])
      await postEntry(tx, { settings, moves, date: day, userId, type: 'EGRESO', sourceId: `pay-${payment.id}`, description })
    }
    return { id: payment.id, amount: num(payment.amount) }
  }, TX)
}

export function voidPayment(db, id, userId) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const payment = await tx.payrollPayment.findUnique({ where: { id } })
    if (!payment) throw new Error('Pago no encontrado')
    if (payment.voidedAt) throw new Error('Ese pago ya está anulado')
    await tx.payrollSlip.updateMany({ where: { paymentId: id }, data: { paymentId: null } })
    await voidEntriesOfDocument(tx, { source: 'PAYROLL', sourceId: `pay-${id}` })
    await tx.payrollPayment.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: userId } })
    return { id }
  }, TX)
}

/** Detalle de aportes de un mes por persona. */
export async function contributionReport(db, month) {
  if (!/^\d{4}-\d{2}$/.test(month ?? '')) throw new Error('Elige el mes')
  const slips = await db.payrollSlip.findMany({ where: { month, run: { status: 'APPROVED', kind: { in: ['REGULAR', 'FINAL'] } } }, include: { lines: { where: { code: { in: Object.keys(CONTRIBUTIONS) } } }, contract: { include: { employee: true } }, run: true }, orderBy: { id: 'asc' } })
  const people = new Map()
  for (const s of slips) {
    const row = people.get(s.contractId) ?? { name: fullName(s.contract.employee), documentType: s.contract.employee.documentType, document: s.contract.employee.document, eps: s.contract.eps, pensionFund: s.contract.pensionFund, familyFund: s.contract.familyFund, riskClass: s.contract.riskClass, days: 0, unpaidDays: 0, ibc: 0, codes: {}, total: 0 }
    row.days += num(s.basis.days); row.unpaidDays += num(s.basis.unpaidDays); row.ibc = num(s.basis.ibc)
    for (const l of s.lines) { row.codes[l.code] = pay2((row.codes[l.code] ?? 0) + num(l.amount)); row.total = pay2(row.total + num(l.amount)) }
    people.set(s.contractId, row)
  }
  return { month, people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')), label: show(`${month}-01`).slice(3) }
}
