import { voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { postEntry, runMoves } from './accounts.js'
import { CONTRACT_TYPES, END_REASONS, FREQUENCIES, NOVELTIES, RUN_KINDS } from './concepts.js'
import { TX, contractInclude, forEngine, fullName, isExonerated, loadBook, loadSettings, lockPayroll, num, pick, show, text, today } from './common.js'
import { addDays, dayOf, lastDay, maxDay, monthOf, parseDay, semesterOf, toDate } from './calendar.js'
import { liquidate, salaryAt } from './engine.js'
import { loadPast, provisionBalances, takenVacations } from './employee.service.js'

// Liquidaciones: se crean en borrador, se revisan y al aprobarlas quedan fijas.

const WAGES = ['REGULAR', 'FINAL']
const pesos = (v) => `$${Number(v).toLocaleString('es-CO')}`

export const runName = (run) => {
  const from = dayOf(run.fromDate); const to = dayOf(run.toDate)
  if (run.kind === 'PRIMA') return `Prima del ${to.slice(5, 7) === '06' ? 'primer' : 'segundo'} semestre de ${to.slice(0, 4)}`
  if (run.kind === 'SEVERANCE') return `Cesantías e intereses de ${to.slice(0, 4)}`
  if (run.kind === 'FINAL') return `Liquidación de contrato al ${show(to)}`
  return `Nómina ${FREQUENCIES[run.frequency].toLowerCase()} del ${show(from)} al ${show(to)}`
}
const viewRun = (r) => ({
  id: r.id, number: r.number, kind: r.kind, kindName: RUN_KINDS[r.kind], name: runName(r), frequency: r.frequency, from: dayOf(r.fromDate), to: dayOf(r.toDate), payDay: dayOf(r.payDate), status: r.status, note: r.note, final: r.final,
  earned: num(r.earned), deducted: num(r.deducted), net: num(r.net), employer: num(r.employer), provision: num(r.provision), approvedAt: r.approvedAt, voidedAt: r.voidedAt, createdAt: r.createdAt
})

export async function listRuns(db, { page = 1, kind, year } = {}) {
  const take = 20
  const where = {
    ...(Object.hasOwn(RUN_KINDS, kind ?? '') ? { kind } : {}),
    ...(/^\d{4}$/.test(year ?? '') ? { toDate: { gte: toDate(`${year}-01-01`), lte: toDate(`${year}-12-31`) } } : {})
  }
  const [rows, total] = await Promise.all([
    db.payrollRun.findMany({ where, orderBy: [{ toDate: 'desc' }, { id: 'desc' }], take, skip: (Math.max(1, Number(page) || 1) - 1) * take, include: { slips: { select: { net: true, paymentId: true, person: true } } } }),
    db.payrollRun.count({ where })
  ])
  return {
    data: rows.map((r) => ({
      ...viewRun(r), people: r.slips.length, person: r.kind === 'FINAL' ? r.slips[0]?.person?.name ?? null : null,
      pending: r.status === 'APPROVED' ? r.slips.filter((s) => !s.paymentId && num(s.net) > 0).reduce((t, s) => t + num(s.net), 0) : 0
    })),
    meta: { total, pages: Math.max(1, Math.ceil(total / take)) }
  }
}

/** A quién le toca esta liquidación. */
async function contractsFor(tx, run) {
  if (run.kind === 'FINAL') return tx.payrollContract.findMany({ where: { id: run.final.contractId }, include: contractInclude })
  // Quien ya tiene este pago en otra liquidación (o una nómina más nueva) no se repite.
  const done = await tx.payrollSlip.findMany({
    where: {
      runId: { not: run.id }, run: {
        ...(run.kind === 'REGULAR' ? { kind: { in: WAGES }, status: { not: 'VOID' }, toDate: { gte: run.fromDate } } : { kind: run.kind, status: { not: 'VOID' }, toDate: run.toDate })
      }
    }, select: { contractId: true }
  })
  return tx.payrollContract.findMany({
    where: {
      status: 'ACTIVE', startDate: { lte: run.toDate }, id: { notIn: done.map((d) => d.contractId) },
      ...(run.kind === 'REGULAR' ? { frequency: run.frequency, OR: [{ openingDate: null }, { openingDate: { lte: run.toDate } }] } : { integral: false, type: { not: 'STUDY' } })
    }, include: contractInclude, orderBy: [{ employee: { lastName: 'asc' } }, { id: 'asc' }]
  })
}

/** Calcula a todos los de una liquidación. No guarda nada. */
async function compute(tx, run) {
  const [settings, book, contracts] = await Promise.all([loadSettings(tx), loadBook(tx), contractsFor(tx, run)])
  const from = dayOf(run.fromDate); const to = dayOf(run.toDate); const payDay = dayOf(run.payDate)
  const month = monthOf(to)
  const exonerated = (await isExonerated(tx, settings, to)).value
  const included = contracts.filter((c) => !run.excluded.includes(c.id))
  const ids = included.map((c) => c.id)
  const [past, taken, novelties, deductions] = await Promise.all([
    loadPast(tx, ids), takenVacations(tx, ids),
    WAGES.includes(run.kind) ? tx.payrollNovelty.findMany({
      where: {
        contractId: { in: ids }, date: { lte: run.toDate },
        OR: [{ endDate: { gte: run.fromDate } }, { endDate: null, lines: { none: { slip: { run: { status: 'APPROVED' } } } } }]
      }, include: { _count: { select: { lines: { where: { slip: { run: { status: 'APPROVED' } } } } } } }, orderBy: [{ date: 'asc' }, { id: 'asc' }]
    }) : [],
    WAGES.includes(run.kind) ? tx.payrollDeduction.findMany({ where: { contractId: { in: ids }, active: true, startDate: { lte: run.toDate } }, include: { lines: { where: { slip: { run: { status: 'APPROVED' } } }, select: { amount: true } } } }) : []
  ])
  const semester = semesterOf(to)
  const slips = included.map((c) => {
    const history = past.get(c.id)
    const contract = { ...forEngine(c), ...(run.kind === 'FINAL' ? { endDay: to } : {}) }
    // Quien empieza a liquidarse en Bi360 a mitad del periodo.
    const start = run.kind === 'REGULAR' && contract.openingDay ? maxDay(from, contract.openingDay) : run.final?.noDays ? addDays(to, 1) : from
    const result = liquidate({
      kind: run.kind, run: { from: start, to, payDate: payDay, frequency: run.frequency }, contract, book, settings, exonerated,
      novelties: novelties.filter((v) => v.contractId === c.id).map((v) => ({ id: v.id, kind: v.kind, day: dayOf(v.date), endDay: dayOf(v.endDate), hours: num(v.hours), days: v._count.lines ? 0 : num(v.days), amount: num(v.amount), percent: num(v.percent), priorDays: v.priorDays, note: v.note })),
      deductions: deductions.filter((d) => d.contractId === c.id).map((d) => ({ id: d.id, kind: d.kind, name: d.name, mode: d.mode, installment: num(d.installment), balance: d.total === null ? null : Math.max(0, num(d.total) - d.lines.reduce((t, l) => t + num(l.amount), 0)) })).filter((d) => d.balance !== 0),
      prior: history.filter((p) => p.kind === 'REGULAR' && p.month === month).map((p) => p.basis), past: history, balances: provisionBalances(c, history), taken: taken.get(c.id) ?? 0,
      final: run.final && { ...run.final, primaPaid: history.some((p) => p.kind === 'PRIMA' && p.to === semester[1]) }
    })
    const rules = book.at(to)
    const salary = salaryAt(contract, to)
    const warnings = [...result.warnings]
    if (WAGES.includes(run.kind)) {
      const share = c.type === 'STUDY' ? 0.75 : Math.min(1, (contract.weeklyHours || rules.weeklyHours) / rules.weeklyHours) * (c.integral ? 13 : 1)
      if (salary < Math.floor(rules.minWage * share)) warnings.push(`Gana menos del mínimo de ${to.slice(0, 4)} (${pesos(rules.minWage)}): cámbiale el sueldo en Empleados`)
      if (run.kind === 'REGULAR' && c.endDate && dayOf(c.endDate) <= to) warnings.push(`Su contrato iba hasta el ${show(dayOf(c.endDate))}: liquida el retiro o cambia la fecha si se renovó`)
      if (!c.eps || (c.type !== 'STUDY' && (!c.familyFund || (!c.pensionFund && !c.pensionExempt)))) warnings.push('Faltan sus afiliaciones (EPS, pensión o caja)')
    }
    if (run.kind === 'REGULAR') {
      // Días que se saltaron entre la última nómina y esta.
      const last = history.filter((p) => p.regular).at(-1)?.to
      const since = last ? addDays(last, 1) : contract.openingDay ?? (contract.startDay >= addDays(from, -31) ? contract.startDay : from)
      if (since < from && !(since.slice(8) === '31' && addDays(since, 1) === from)) warnings.push(`No tiene nómina del ${show(since)} al ${show(addDays(from, -1))}`)
    }
    const e = c.employee
    return {
      contractId: c.id, contract: c, month, ...result, warnings, lines: result.lines.map((l) => ({ quantity: null, unit: null, percent: null, base: null, noveltyId: null, deductionId: null, ...l })),
      person: {
        name: fullName(e), documentType: e.documentType, document: e.document, position: c.position, contractType: CONTRACT_TYPES[c.type], salary, integral: c.integral, startDay: dayOf(c.startDate),
        eps: c.eps, pensionFund: c.pensionExempt ? null : c.pensionFund, severanceFund: c.severanceFund, bankName: e.bankName, bankAccountType: e.bankAccountType, bankAccount: e.bankAccount
      }
    }
  }).filter((s) => s.lines.length > 0 || run.kind === 'FINAL')
  const total = (key) => slips.reduce((t, s) => t + s[key], 0)
  return {
    slips, settings, skipped: contracts.filter((c) => run.excluded.includes(c.id)).map((c) => ({ contractId: c.id, name: fullName(c.employee) })),
    totals: { earned: total('earned'), deducted: total('deducted'), net: total('net'), employer: total('employer'), provision: total('provision') },
    rules: { ...pickRules(book.at(to)), exonerated }
  }
}
const pickRules = (r) => ({ day: r.day, minWage: r.minWage, transportAid: r.transportAid, uvt: r.uvt, weeklyHours: r.weeklyHours, sundayRate: r.sundayRate, exemptLimit: r.exemptLimit })

/** Vuelve a calcular un borrador y lo guarda: siempre muestra lo último. */
async function refresh(tx, run) {
  const result = await compute(tx, run)
  await tx.payrollSlip.deleteMany({ where: { runId: run.id } })
  for (const s of result.slips) {
    const { contract, lines, contractId, ...data } = s
    await tx.payrollSlip.create({ data: { ...data, runId: run.id, contractId, lines: { create: lines } } })
  }
  const saved = await tx.payrollRun.update({ where: { id: run.id }, data: { ...result.totals, rules: result.rules } })
  return { ...result, run: saved }
}

const slipInclude = { lines: { orderBy: { id: 'asc' } }, payment: { select: { id: true, date: true } } }
export const viewSlip = (s) => ({
  id: s.id, contractId: s.contractId, person: s.person, warnings: s.warnings, days: num(s.days), month: s.month, earned: num(s.earned), deducted: num(s.deducted), net: num(s.net), employer: num(s.employer), provision: num(s.provision),
  emailedAt: s.emailedAt, emailedTo: s.emailedTo, paymentId: s.paymentId, paidDay: s.payment ? dayOf(s.payment.date) : null,
  lines: s.lines.map((l) => ({ id: l.id, side: l.side, code: l.code, name: l.name, quantity: l.quantity === null ? null : num(l.quantity), unit: l.unit, percent: l.percent === null ? null : num(l.percent), base: l.base === null ? null : num(l.base), amount: num(l.amount), noveltyId: l.noveltyId }))
})

export async function getRun(db, id, withAccounting = false) {
  let run = await db.payrollRun.findUnique({ where: { id } })
  if (!run) throw new Error('Liquidación no encontrada')
  let skipped = []
  let problem = null
  if (run.status === 'DRAFT') {
    try {
      const result = await db.$transaction(async (tx) => {
        await lockPayroll(tx)
        const current = await tx.payrollRun.findUnique({ where: { id } })
        return current?.status === 'DRAFT' ? refresh(tx, current) : null
      }, TX)
      if (result) skipped = result.skipped
      run = await db.payrollRun.findUnique({ where: { id } })
    } catch (error) { if (error.code || error.name?.startsWith('Prisma')) throw error; problem = error.message }
  }
  const [slips, users, email] = await Promise.all([
    db.payrollSlip.findMany({ where: { runId: id }, include: { ...slipInclude, contract: { select: { employee: { select: { email: true } } } } } }),
    db.user.findMany({ where: { id: { in: [run.userId, run.approvedBy, run.voidedBy].filter(Boolean) } }, select: { id: true, name: true } }), db.emailSettings.count()
  ])
  const nameOf = (userId) => users.find((u) => u.id === userId)?.name ?? null
  const manual = run.status === 'DRAFT' && withAccounting && (await loadSettings(db)).postEntries ? await manualWages(db, monthOf(dayOf(run.toDate))) : []
  return {
    ...viewRun(run), rules: run.rules, createdBy: nameOf(run.userId), approvedBy: nameOf(run.approvedBy), voidedBy: nameOf(run.voidedBy), skipped, problem, manual, canEmail: email > 0,
    slips: slips.map((s) => ({ ...viewSlip(s), email: s.contract.employee.email })).sort((a, b) => a.person.name.localeCompare(b.person.name, 'es'))
  }
}

/** Sueldos que alguien ya contabilizó por otro lado en el mes: avisa antes de duplicarlos. */
async function manualWages(db, month) {
  const lines = await db.journalEntryLine.findMany({
    where: { debit: { gt: 0 }, account: { OR: ['5105', '5205', '7205'].map((code) => ({ code: { startsWith: code } })) }, journalEntry: { status: 'POSTED', source: { notIn: ['PAYROLL', 'CLOSING', 'OPENING'] }, date: { gte: toDate(`${month}-01`), lte: new Date(`${lastDay(month)}T23:59:59Z`) } } },
    select: { debit: true, journalEntry: { select: { id: true, type: true, number: true } } }
  })
  const entries = new Map()
  for (const l of lines) { const e = l.journalEntry; entries.set(e.id, { ...e, value: (entries.get(e.id)?.value ?? 0) + num(l.debit) }) }
  return [...entries.values()]
}

function periodOf(body) {
  const frequency = pick(body.frequency, FREQUENCIES, 'Elige si es quincenal o mensual')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month ?? '')) throw new Error('Elige el mes')
  if (body.month < '2025-01') throw new Error('Bi360 liquida nóminas desde enero de 2025')
  if (frequency === 'MONTHLY') return { frequency, from: `${body.month}-01`, to: lastDay(body.month) }
  if (![1, 2].includes(Number(body.half))) throw new Error('Elige la quincena')
  return Number(body.half) === 1 ? { frequency, from: `${body.month}-01`, to: `${body.month}-15` } : { frequency, from: `${body.month}-16`, to: lastDay(body.month) }
}

async function finalOf(tx, body) {
  const contract = await tx.payrollContract.findUnique({ where: { id: Number(body.contractId) || 0 }, include: { employee: true } })
  if (!contract) throw new Error('Elige el empleado')
  if (contract.status === 'ENDED') throw new Error('Ese contrato ya se liquidó')
  const to = parseDay(body.day, 'La fecha de retiro')
  const reason = pick(body.reason, END_REASONS, 'Elige por qué termina el contrato')
  if (to < dayOf(contract.startDate)) throw new Error('El retiro no puede ser antes del ingreso')
  if (to > addDays(today(), 60)) throw new Error('El retiro no puede ser a más de 60 días')
  const plannedEnd = contract.endDate ? dayOf(contract.endDate) : body.plannedEnd ? parseDay(body.plannedEnd, 'La fecha en que terminaba') : null
  if (reason === 'NO_CAUSE' && contract.type !== 'INDEFINITE' && !plannedEnd) throw new Error('Escribe hasta cuándo iba el contrato para calcular la indemnización')
  if (await tx.payrollRun.count({ where: { kind: 'FINAL', status: 'DRAFT', final: { path: ['contractId'], equals: contract.id } } })) throw new Error('Ya hay una liquidación de contrato en borrador para esa persona')
  const draft = await tx.payrollSlip.findFirst({ where: { contractId: contract.id, run: { status: 'DRAFT', kind: 'REGULAR' } }, include: { run: true } })
  if (draft) throw new Error(`Está en la nómina ${draft.run.number}, que sigue en borrador: apruébala o sácalo de ella primero`)
  const away = await tx.payrollNovelty.findFirst({ where: { contractId: contract.id, endDate: { gt: toDate(to) } } })
  if (away) throw new Error(`Tiene «${NOVELTIES[away.kind]}» hasta el ${show(dayOf(away.endDate))}: corrige esa novedad o la fecha de retiro`)
  // Las cesantías del año pasado van en su propia liquidación: aquí solo salen las de este año.
  const year = Number(to.slice(0, 4)) - 1
  const lastYear = { status: 'APPROVED', toDate: { gte: toDate(`${year}-01-01`), lte: toDate(`${year}-12-31`) } }
  if (!contract.integral && contract.type !== 'STUDY' && await tx.payrollSlip.count({ where: { contractId: contract.id, run: { ...lastYear, kind: 'REGULAR' } } })
    && !(await tx.payrollSlip.count({ where: { contractId: contract.id, run: { ...lastYear, kind: 'SEVERANCE' } } }))) throw new Error(`Primero aprueba las cesantías e intereses de ${year}`)
  const last = await tx.payrollSlip.findFirst({ where: { contractId: contract.id, run: { status: 'APPROVED', kind: 'REGULAR' } }, include: { run: true }, orderBy: { run: { toDate: 'desc' } } })
  let from
  if (last) {
    const paidTo = dayOf(last.run.toDate)
    if (paidTo > to && !(paidTo === lastDay(monthOf(to)) && to.slice(8) === '30')) throw new Error(`Ya se le pagó hasta el ${show(paidTo)}: anula esa nómina o usa esa fecha de retiro`)
    from = addDays(paidTo, 1)
  } else {
    const half = contract.frequency === 'BIWEEKLY' && to.slice(8) > '15' ? `${monthOf(to)}-16` : `${monthOf(to)}-01`
    from = contract.openingDate ? maxDay(dayOf(contract.openingDate), dayOf(contract.startDate)) : monthOf(dayOf(contract.startDate)) === monthOf(to) ? dayOf(contract.startDate) : half
  }
  if (from <= to && monthOf(from) !== monthOf(to)) throw new Error(`Le falta la nómina desde el ${show(from)}: apruébala primero`)
  return { from: from > to ? to : from, to, final: { contractId: contract.id, reason, reasonName: END_REASONS[reason], plannedEnd, previousEnd: contract.endDate ? dayOf(contract.endDate) : null, noDays: from > to } }
}

export function createRun(db, body, userId) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const kind = pick(body.kind, RUN_KINDS, 'Elige qué vas a liquidar')
    const data = { kind, userId, note: text(body.note, 200, 'La nota') }
    if (kind === 'REGULAR') {
      const { frequency, from, to } = periodOf(body)
      if (from > addDays(today(), 31)) throw new Error('Esa nómina todavía está muy lejos')
      Object.assign(data, { frequency, fromDate: toDate(from), toDate: toDate(to) })
      const draft = await tx.payrollRun.findFirst({ where: { kind, frequency, status: 'DRAFT' } })
      if (draft) throw new Error(`Ya tienes en borrador la ${runName(draft).toLowerCase()}: apruébala o bórrala primero`)
    } else if (kind === 'FINAL') {
      const { from, to, final } = await finalOf(tx, body)
      Object.assign(data, { fromDate: toDate(from), toDate: toDate(to), final })
    } else {
      const year = String(body.year ?? '')
      if (!/^20\d{2}$/.test(year) || year < '2025') throw new Error('Escribe el año')
      const to = kind === 'PRIMA' && Number(body.semester) === 1 ? `${year}-06-30` : `${year}-12-31`
      if (kind === 'PRIMA' && ![1, 2].includes(Number(body.semester))) throw new Error('Elige el semestre')
      if (kind === 'SEVERANCE' ? to > addDays(today(), 20) : semesterOf(to)[0] > today()) throw new Error('Todavía no es tiempo de liquidarlo')
      Object.assign(data, { fromDate: toDate(kind === 'PRIMA' ? semesterOf(to)[0] : `${year}-01-01`), toDate: toDate(to) })
      if (await tx.payrollRun.count({ where: { kind, status: 'DRAFT' } })) throw new Error(`Ya tienes un borrador de ${RUN_KINDS[kind].toLowerCase()}: apruébalo o bórralo primero`)
    }
    data.payDate = toDate(body.payDay ? parseDay(body.payDay, 'La fecha de pago') : dayOf(data.toDate))
    assertPayDay(data)
    const last = await tx.payrollRun.findFirst({ orderBy: { number: 'desc' }, select: { number: true } })
    const run = await tx.payrollRun.create({ data: { ...data, number: (last?.number ?? 0) + 1 } })
    const { slips } = await refresh(tx, run)
    if (!slips.length) {
      throw new Error(kind === 'REGULAR' ? `No hay empleados con pago ${FREQUENCIES[data.frequency].toLowerCase()} por liquidar en ese periodo` : 'No hay empleados por liquidar en ese periodo')
    }
    return { id: run.id, number: run.number }
  }, TX)
}
function assertPayDay({ fromDate, payDate, toDate: end }) {
  const day = dayOf(payDate)
  if (day < dayOf(fromDate) || day > addDays(dayOf(end), 366)) throw new Error('Revisa la fecha de pago')
}

const draftOf = async (tx, id) => {
  const run = await tx.payrollRun.findUnique({ where: { id } })
  if (!run) throw new Error('Liquidación no encontrada')
  if (run.status !== 'DRAFT') throw new Error(run.status === 'VOID' ? 'Esta liquidación está anulada' : 'Esta liquidación ya está aprobada')
  return run
}

/** Cambia la fecha de pago, la nota o a quién se incluye. */
export function updateRun(db, id, body) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const run = await draftOf(tx, id)
    const data = {}
    if (body.payDay) { data.payDate = toDate(parseDay(body.payDay, 'La fecha de pago')); assertPayDay({ ...run, ...data }) }
    if (body.note !== undefined) data.note = text(body.note, 200, 'La nota')
    if (body.excluded) {
      if (run.kind === 'FINAL') throw new Error('Borra el borrador si no lo vas a liquidar')
      data.excluded = [...new Set(body.excluded.map(Number).filter(Number.isInteger))]
    }
    await tx.payrollRun.update({ where: { id }, data })
    return { id, number: run.number }
  }, TX)
}

export function removeRun(db, id) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const run = await draftOf(tx, id)
    await tx.payrollRun.delete({ where: { id } })
    return { id, number: run.number }
  }, TX)
}

const entryDay = (run) => (run.kind === 'PRIMA' ? [dayOf(run.payDate), dayOf(run.toDate)].sort()[0] : dayOf(run.toDate))

export async function approveRun(db, id, body, userId, withAccounting) {
  await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const run = await draftOf(tx, id)
    const { slips, totals, settings } = await refresh(tx, run)
    if (!slips.length) throw new Error('No quedó nadie en esta liquidación')
    // Se aprueba lo que la persona vio: si algo cambió mientras tanto, lo revisa otra vez.
    for (const key of ['net', 'earned', 'employer']) if (num(body[key]) !== totals[key]) throw new Error('Cambió algo desde que la abriste. Revísala de nuevo y apruébala')
    const negative = slips.find((s) => s.net < 0)
    if (negative) throw new Error(`A ${negative.person.name} se le descuenta más de lo que gana: corrige sus novedades`)
    if (run.kind === 'REGULAR') {
      for (const c of slips.map((s) => s.contract)) {
        if (dayOf(c.startDate) > dayOf(run.toDate)) throw new Error('Hay un empleado que entró después de este periodo')
      }
    }
    if (run.kind === 'FINAL') await tx.payrollContract.update({ where: { id: run.final.contractId }, data: { status: 'ENDED', endDate: run.toDate } })
    await tx.payrollRun.update({ where: { id }, data: { status: 'APPROVED', approvedBy: userId, approvedAt: new Date() } })
    if (withAccounting && settings.postEntries) {
      await postEntry(tx, { settings, moves: runMoves(slips), date: entryDay(run), userId, sourceId: `run-${id}`, description: `${runName(run)} (${run.number})` })
    }
  }, TX)
  return getRun(db, id)
}

export async function voidRun(db, id, userId) {
  await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const run = await tx.payrollRun.findUnique({ where: { id }, include: { slips: true } })
    if (!run) throw new Error('Liquidación no encontrada')
    if (run.status !== 'APPROVED') throw new Error('Solo se anula una liquidación aprobada')
    if (run.slips.some((s) => s.paymentId)) throw new Error('Ya se pagó: anula primero el pago en Pagos')
    const months = [...new Set(run.slips.map((s) => s.month))]
    if (WAGES.includes(run.kind) && await tx.payrollPayment.count({ where: { kind: 'CONTRIBUTIONS', month: { in: months }, voidedAt: null } })) throw new Error('Ya se pagó la planilla de aportes de ese mes: anula primero ese pago')
    if (await tx.payrollPayment.count({ where: { kind: 'SEVERANCE', runId: id, voidedAt: null } })) throw new Error('Ya se consignaron esas cesantías: anula primero ese pago')
    // Lo que vino después se calculó con esta: se anula de la más nueva a la más vieja.
    const later = await tx.payrollRun.findFirst({
      where: { id: { not: id }, status: 'APPROVED', slips: { some: { contractId: { in: run.slips.map((s) => s.contractId) } } }, OR: [{ toDate: { gt: run.toDate } }, { toDate: run.toDate, approvedAt: { gt: run.approvedAt } }] }, orderBy: [{ toDate: 'desc' }, { approvedAt: 'desc' }]
    })
    if (later) throw new Error(`Hay una más nueva que depende de esta: anula primero la ${later.number} (${runName(later).toLowerCase()})`)
    if (run.kind === 'FINAL') {
      const contract = await tx.payrollContract.findUnique({ where: { id: run.final.contractId } })
      if (await tx.payrollContract.count({ where: { employeeId: contract.employeeId, status: 'ACTIVE' } })) throw new Error('Esa persona ya tiene un contrato nuevo: no se puede deshacer su retiro')
      await tx.payrollContract.update({ where: { id: contract.id }, data: { status: 'ACTIVE', endDate: run.final.previousEnd ? toDate(run.final.previousEnd) : null } })
    }
    await voidEntriesOfDocument(tx, { source: 'PAYROLL', sourceId: `run-${id}` })
    await tx.payrollRun.update({ where: { id }, data: { status: 'VOID', voidedBy: userId, voidedAt: new Date() } })
  }, TX)
  return getRun(db, id)
}

export async function loadSlip(db, id) {
  const slip = await db.payrollSlip.findUnique({ where: { id }, include: { ...slipInclude, run: true, contract: { include: { employee: true } } } })
  if (!slip) throw new Error('Desprendible no encontrado')
  return { ...viewSlip(slip), run: viewRun(slip.run), email: slip.contract.employee.email }
}
