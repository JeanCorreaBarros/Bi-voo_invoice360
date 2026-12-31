import { addDays, days360, daysBetween, lastDay, maxDay, minDay, monthOf, payDays, semesterOf } from './calendar.js'
import { ABSENCES, DEDUCTIONS, DEDUCTION_ORDER, HOURS, MONEY } from './concepts.js'
import { RISK_RATES, healthRate, solidarityRate, withholdingOf } from './rules.js'

// Cálculo de la nómina. No toca la base de datos: recibe el contrato, las
// novedades y lo ya liquidado, y devuelve los renglones de una persona.
//
// Los aportes y la retención son del MES. La segunda quincena se calcula con
// todo lo del mes y se le resta lo que ya se descontó en la primera.

const n = (v) => Number(v ?? 0)
const peso = (v) => Math.round(v + Number.EPSILON)
const ratio = (v) => Math.round(v * 10000) / 10000
const EMPTY = {
  fixed: 0, overtime: 0, variable: 0, nonSalary: 0, sick: 0, leave: 0, vacation: 0, vacationCash: 0, transport: 0, untaxed: 0, prima: 0,
  days: 0, arlDays: 0, arlBase: 0, unpaidDays: 0, unpaidBase: 0, voluntary: 0,
  health: 0, pension: 0, solidarity: 0, withholding: 0, healthEr: 0, pensionEr: 0, arl: 0, family: 0, icbf: 0, sena: 0
}
export const HELD = { health: 'HEALTH', pension: 'PENSION', solidarity: 'SOLIDARITY', healthEr: 'HEALTH_ER', pensionEr: 'PENSION_ER', arl: 'ARL', family: 'FAMILY', icbf: 'ICBF', sena: 'SENA' }
const sum = (list) => list.reduce((total, b) => { for (const k of Object.keys(EMPTY)) total[k] += n(b[k]); return total }, { ...EMPTY })

export function salaryAt(contract, day) {
  return contract.salaries.reduce((found, s) => (s.day <= day ? s : found), contract.salaries[0]).amount
}

/** Sueldo promedio de un periodo, ponderado por días. */
function averageSalary(contract, from, to) {
  if (!contract.salaries.some((s) => s.day > from && s.day <= to)) return salaryAt(contract, to)
  const days = payDays(from, to)
  return days.reduce((total, { day }) => total + salaryAt(contract, day), 0) / days.length
}

/** Aportes del mes con lo que lleva la persona. `rest`: sueldo que falta por causar. */
function monthlyContributions({ contract, m, rest, rules, exonerated, pensionOnUnpaid }) {
  const min = rules.minWage
  const share = contract.integral ? 0.7 : 1
  const wages = m.fixed + m.overtime + m.variable + m.sick + m.leave + m.vacation
  // Lo que no es salario y pasa del 40 % del total también aporta (Ley 1393 de 2010).
  const excess = Math.max(0, m.nonSalary - 0.4 * (wages + m.nonSalary))
  const cap = 25 * min
  const ibc = m.days > 0 ? peso(Math.min(cap, Math.max((min / 30) * m.days, wages * share + excess))) : 0
  const of = (base, rate) => peso(base * rate / 100)
  const arl = of(m.arlDays > 0 ? Math.min(cap, Math.max((min / 30) * m.arlDays, m.arlBase * share + excess)) : 0, RISK_RATES[contract.riskClass])
  const none = { health: 0, pension: 0, solidarity: 0, healthEr: 0, pensionEr: 0, arl, family: 0, icbf: 0, sena: 0, ibc }
  // Aprendiz que todavía estudia: salud completa y ARL, todo de la empresa.
  if (contract.type === 'STUDY') return { ...none, healthEr: of(ibc, 12.5) }

  const inWages = ratio(Math.min(cap, ibc + rest * share) / min)
  const result = { ...none, health: of(ibc, healthRate(rules, inWages)), healthRate: healthRate(rules, inWages) }
  if (!contract.pensionExempt) {
    result.pension = of(ibc, rules.pensionEmployee)
    result.pensionEr = of(ibc, rules.pensionEmployer) + (pensionOnUnpaid ? of(m.unpaidBase, rules.pensionEmployer) : 0)
    result.solidarityRate = solidarityRate(rules, inWages)
    result.solidarity = of(ibc, result.solidarityRate)
  }

  const payroll = (m.fixed + m.overtime + m.variable + m.leave + m.vacation + m.vacationCash) * share
  result.family = of(payroll, rules.familyFund)

  // Exoneración del artículo 114-1: la ley mira todo lo que devenga en el mes.
  const earned = ratio((wages + m.nonSalary + m.transport + m.vacationCash + rest) / min)
  const marginal = rules.excessHealth > 0
  if (exonerated && (marginal ? earned <= rules.exemptLimit : earned < rules.exemptLimit)) return result
  if (exonerated && marginal) {
    const limit = rules.exemptLimit * min * (rest > 0 ? m.days / 30 : 1)
    result.healthEr = of(Math.max(0, ibc - limit), rules.excessHealth)
    result.icbf = of(Math.max(0, payroll - limit), rules.excessIcbf)
    result.sena = of(Math.max(0, payroll - limit), rules.excessSena)
    return result
  }
  result.healthEr = of(ibc + m.unpaidBase, rules.healthEmployer)
  result.icbf = of(payroll, rules.icbf)
  result.sena = of(payroll, rules.sena)
  return result
}

/** Retención en la fuente de un ingreso laboral mensual. */
export function laborWithholding({ rules, contract = {}, income, contributions = 0, voluntary = 0, plain = false }) {
  if (income <= 0) return 0
  const net = income - contributions
  const deductions = plain ? 0 : (contract.hasDependents ? Math.min(income * 0.1, 32 * rules.uvt) : 0)
    + Math.min(n(contract.housingInterest), 100 * rules.uvt) + Math.min(n(contract.prepaidHealth), 16 * rules.uvt)
  const saved = Math.min(voluntary, income * 0.3)
  const exempt = Math.min(Math.max(0, net - deductions - saved) * 0.25, rules.exemptIncomeUvt * rules.uvt)
  const benefits = Math.min(deductions + saved + exempt, net * 0.4, rules.deductionsUvt * rules.uvt)
  const base = Math.max(0, net - benefits)
  if (contract.withholdingPercent !== null && contract.withholdingPercent !== undefined) return peso(base * contract.withholdingPercent / 100)
  return peso(withholdingOf(rules, base))
}

/** Promedio mensual de lo variable en las nóminas de un periodo. */
function averageVariable(past, from, to, withOvertime) {
  const inside = past.filter((p) => p.regular && p.to >= from && p.to <= to)
  const total = sum(inside.map((p) => p.basis))
  const days = total.days + total.unpaidDays
  return days > 0 ? ((total.variable + (withOvertime ? total.overtime : 0)) / days) * 30 : 0
}

const getsTransport = (contract, rules, monthly) => contract.transportAid && !contract.integral && contract.type !== 'STUDY' && monthly <= 2 * rules.minWage
const hasBenefits = (contract) => !contract.integral && contract.type !== 'STUDY'

/** Prima de un semestre hasta `to`. */
export function primaOf({ contract, past, rules, to }) {
  const from = maxDay(semesterOf(to)[0], contract.startDay)
  const days = days360(from, to)
  if (!hasBenefits(contract) || days <= 0) return { days: 0, base: 0, amount: 0 }
  const monthly = averageSalary(contract, from, to) + averageVariable(past, from, to, true)
  const base = monthly + (getsTransport(contract, rules, monthly) ? rules.transportAid : 0)
  return { days, base: peso(base), amount: peso(base * days / 360) }
}

/** Cesantías del año de `to`, con sus intereses. */
export function severanceOf({ contract, past, rules, to }) {
  const from = maxDay(`${to.slice(0, 4)}-01-01`, contract.startDay)
  const unpaid = sum(past.filter((p) => p.regular && p.to >= from && p.to <= to).map((p) => p.basis)).unpaidDays
  const days = Math.max(0, days360(from, to) - unpaid)
  if (!hasBenefits(contract) || days <= 0) return { days: 0, base: 0, amount: 0, interest: 0 }
  // Si el sueldo cambió en los últimos tres meses se promedia el año (artículo 253 del CST).
  const threeMonths = addDays(to, -90)
  const changed = contract.salaries.some((s) => s.day > maxDay(threeMonths, from) && s.day <= to)
  const monthly = (changed ? averageSalary(contract, from, to) : salaryAt(contract, to)) + averageVariable(past, from, to, true)
  const base = monthly + (getsTransport(contract, rules, monthly) ? rules.transportAid : 0)
  const amount = peso(base * days / 360)
  return { days, base: peso(base), amount, interest: peso(amount * days * 0.12 / 360) }
}

/** Días hábiles de vacaciones que tiene a una fecha. */
export function vacationBalance({ contract, past, taken, to }) {
  if (contract.type === 'STUDY') return 0
  const from = contract.openingDay ? maxDay(contract.openingDay, contract.startDay) : contract.startDay
  const unpaid = sum(past.filter((p) => p.regular && p.to <= to).map((p) => p.basis)).unpaidDays
  const earned = Math.max(0, days360(from, to) - unpaid) * 15 / 360
  return Math.round((n(contract.openingVacationDays) + earned - taken) * 100) / 100
}

const vacationMonthly = (contract, past, day) => salaryAt(contract, day) + averageVariable(past, addDays(day, -365), day, false)

/** Indemnización por despido sin justa causa (artículo 64 del CST). */
export function indemnityOf({ contract, rules, to, plannedEnd, monthly }) {
  const daily = monthly / 30
  if (contract.type === 'INDEFINITE') {
    const years = days360(contract.startDay, to) / 360
    const [first, next] = monthly < 10 * rules.minWage ? [30, 20] : [20, 15]
    const days = years <= 1 ? first : first + (years - 1) * next
    return { days: Math.round(days * 100) / 100, amount: peso(daily * days) }
  }
  if (!plannedEnd) throw new Error('Escribe hasta cuándo iba el contrato para calcular la indemnización')
  const left = days360(addDays(to, 1), plannedEnd)
  const days = contract.type === 'WORK' ? Math.max(15, left) : left
  return { days, amount: peso(daily * days) }
}

const ABSENT = Object.keys(ABSENCES)
const UNPAID = ['UNPAID_LEAVE', 'ABSENCE', 'SUSPENSION']

/**
 * Liquida a una persona.
 * kind: REGULAR | PRIMA | SEVERANCE | FINAL.
 * prior: bases ya aprobadas del mismo mes. past: nóminas aprobadas { from, to, regular, basis }.
 * balances: provisiones acumuladas. taken: días de vacaciones ya tomados.
 */
export function liquidate({ kind, run, contract, novelties = [], deductions = [], prior = [], past = [], balances = {}, taken = 0, book, exonerated, settings, final }) {
  const rules = book.at(run.to)
  const taxRules = book.at(maxDay(run.payDate, '2025-01-01'))
  const lines = []
  const warnings = []
  const basis = { ...EMPTY }
  const add = (side, code, name, amount, extra = {}) => { if (peso(amount) !== 0) lines.push({ side, code, name, amount: peso(amount), ...extra }) }

  // La prima se paga; las cesantías se consignan al fondo y sus intereses se pagan a la persona.
  if (kind === 'PRIMA' || kind === 'SEVERANCE') {
    const upTo = run.to
    if (kind === 'PRIMA') {
      const prima = primaOf({ contract, past, rules, to: upTo })
      add('EARN', 'PRIMA', 'Prima de servicios', prima.amount, { quantity: prima.days, unit: 'DAY', base: prima.base })
      basis.prima = prima.amount
      const held = laborWithholding({ rules: taxRules, contract: { withholdingPercent: contract.withholdingPercent }, income: prima.amount, plain: true })
      add('DEDUCT', 'WITHHOLDING', 'Retención en la fuente de la prima', held)
      add('PROVISION', 'P_PRIMA', 'Ajuste de prima', prima.amount - n(balances.prima))
    } else {
      const s = severanceOf({ contract, past, rules, to: upTo })
      add('EARN', 'INTEREST', 'Intereses sobre las cesantías', s.interest, { quantity: s.days, unit: 'DAY', base: s.amount, percent: 12 })
      add('FUND', 'SEVERANCE', 'Cesantías para consignar en el fondo', s.amount, { quantity: s.days, unit: 'DAY', base: s.base })
      add('PROVISION', 'P_SEVERANCE', 'Ajuste de cesantías', s.amount - n(balances.severance))
      add('PROVISION', 'P_INTEREST', 'Ajuste de intereses', s.interest - n(balances.interest))
      if (s.amount > 0 && !contract.severanceFund) warnings.push('Falta escribir el fondo de cesantías')
    }
    return totals({ lines, warnings, basis, days: lines[0]?.quantity ?? 0 })
  }

  // ───────── Días ─────────
  const from = maxDay(run.from, contract.startDay)
  const to = minDay(run.to, contract.endDay)
  const absences = novelties.filter((v) => ABSENT.includes(v.kind)).sort((a, b) => a.day.localeCompare(b.day))
  const absenceOn = (day) => absences.find((v) => v.day <= day && v.endDay >= day)
  const list = from <= to ? payDays(from, to) : []
  const worked = list.some((d) => d.real && !absenceOn(d.day))
  const groups = new Map()
  const group = (key, make) => { if (!groups.has(key)) groups.set(key, { ...make(), days: 0 }); groups.get(key).days++ }

  // Incapacidad: sobre el ingreso base diario de la última nómina, nunca menos del mínimo diario.
  const previous = past.filter((p) => p.regular && p.basis.days > 0).at(-1)?.basis
  const sickDaily = (day) => {
    const rate = salaryAt(contract, day) / 30
    if (contract.integral) return rate * 0.7
    const before = previous ? (previous.fixed + previous.overtime + previous.variable + previous.sick + previous.leave + previous.vacation) / previous.days : 0
    return Math.max(rate, before)
  }

  for (const { day, real } of list) {
    const absence = real || !worked ? absenceOn(day) : null
    const salary = salaryAt(contract, day)
    if (!absence) {
      group(`W${salary}`, () => ({ code: 'SALARY', name: contract.type === 'STUDY' ? 'Apoyo de sostenimiento' : contract.integral ? 'Salario integral' : 'Sueldo', daily: salary / 30, into: 'fixed', base: salary, works: true }))
      continue
    }
    const tag = { noveltyId: absence.id }
    const min = rules.minWage / 30
    if (UNPAID.includes(absence.kind)) {
      group(`U${absence.id}`, () => ({ code: absence.kind, name: ABSENCES[absence.kind], daily: 0, unpaid: Math.max(min, salary / 30), ...tag }))
    } else if (absence.kind === 'VACATION') {
      const monthly = vacationMonthly(contract, past, absence.day)
      group(`V${absence.id}`, () => ({ code: 'VACATION', name: ABSENCES.VACATION, daily: monthly / 30, into: 'vacation', base: monthly, ...tag }))
    } else if (absence.kind === 'PAID_LEAVE') {
      group(`L${absence.id}${salary}`, () => ({ code: 'PAID_LEAVE', name: ABSENCES.PAID_LEAVE, daily: salary / 30, into: 'leave', base: salary, ...tag }))
    } else {
      // Quién paga cada día: los dos primeros de enfermedad y el del accidente son de la empresa.
      const index = daysBetween(absence.day, day) + n(absence.priorDays)
      const general = absence.kind === 'SICK'
      const own = index <= (general ? 2 : absence.kind === 'ACCIDENT' ? 1 : 0)
      const percent = !general ? 100 : index <= 90 ? 66.67 : index <= 180 ? 50 : 0
      const full = general ? sickDaily(absence.day) : Math.max(sickDaily(absence.day), min)
      const daily = percent ? Math.max(general ? min : 0, full * percent / 100) : 0
      const payer = own ? 'la empresa' : absence.kind === 'ACCIDENT' ? 'la ARL' : 'la EPS'
      if (!percent) warnings.push(`La incapacidad de ${absence.endDay.split('-').reverse().join('/')} pasa de 180 días: los demás los paga el fondo de pensiones`)
      group(`S${absence.id}${own}${percent}`, () => ({ code: own ? 'SICK_OWN' : 'SICK', name: `${ABSENCES[absence.kind]} (a cargo de ${payer})`, daily, into: 'sick', percent: percent || undefined, base: full * 30, untaxed: !own, ...tag }))
      const complete = general && percent && n(absence.percent) > percent ? Math.max(0, full * n(absence.percent) / 100 - daily) : 0
      if (complete > 0) group(`C${absence.id}${percent}`, () => ({ code: 'SICK_OWN', name: 'Lo que la empresa completa de la incapacidad', daily: complete, into: 'sick', extra: true, ...tag }))
    }
  }

  let workedDays = 0
  for (const g of [...groups.values()]) {
    const amount = peso(g.daily * g.days)
    if (g.unpaid) {
      basis.unpaidDays += g.days
      basis.unpaidBase += peso(g.unpaid * g.days)
      lines.push({ side: 'EARN', code: g.code, name: g.name, amount: 0, quantity: g.days, unit: 'DAY', noveltyId: g.noveltyId })
      continue
    }
    add('EARN', g.code, g.name, amount, { quantity: g.days, unit: 'DAY', base: peso(g.base ?? 0) || undefined, percent: g.percent, noveltyId: g.noveltyId })
    basis[g.into] += amount
    if (g.untaxed) basis.untaxed += amount
    if (!g.extra) basis.days += g.days
    if (g.works) { workedDays += g.days; basis.arlDays += g.days; basis.arlBase += amount }
  }

  // ───────── Horas, comisiones y bonificaciones ─────────
  for (const v of novelties) {
    if (HOURS[v.kind]) {
      const then = book.at(v.day)
      const [name, percentOf] = HOURS[v.kind]
      const percent = percentOf(then)
      const hour = salaryAt(contract, v.day) / (n(contract.weeklyHours || then.weeklyHours) * 5)
      const amount = peso(hour * n(v.hours) * percent / 100)
      add('EARN', v.kind, name, amount, { quantity: n(v.hours), unit: 'HOUR', percent, base: peso(hour), noveltyId: v.id })
      basis.overtime += amount
      basis.arlBase += amount
    } else if (v.kind === 'COMMISSION' || v.kind === 'BONUS') {
      add('EARN', v.kind, v.note || MONEY[v.kind], v.amount, { noveltyId: v.id })
      basis.variable += peso(v.amount)
      basis.arlBase += peso(v.amount)
    } else if (v.kind === 'BONUS_NS') {
      add('EARN', v.kind, v.note || MONEY[v.kind], v.amount, { noveltyId: v.id })
      basis.nonSalary += peso(v.amount)
    } else if (v.kind === 'VACATION_CASH') {
      const monthly = vacationMonthly(contract, past, v.day)
      const amount = peso(monthly / 30 * n(v.days))
      add('EARN', 'VACATION_CASH', 'Vacaciones pagadas en dinero', amount, { quantity: n(v.days), unit: 'DAY', base: peso(monthly), noveltyId: v.id })
      basis.vacationCash += amount
    }
  }

  // ───────── Auxilio de transporte ─────────
  const month = monthOf(run.to)
  const before = sum(prior)
  const closing = kind === 'FINAL' || run.frequency === 'MONTHLY' || run.to === lastDay(month) || (contract.endDay && contract.endDay <= run.to)
  const salary = salaryAt(contract, to >= from ? to : run.to)
  if (getsTransport(contract, rules, salary + before.overtime + before.variable + basis.overtime + basis.variable) && workedDays > 0) {
    basis.transport = peso(rules.transportAid / 30 * workedDays)
    add('EARN', 'TRANSPORT', 'Auxilio de transporte', basis.transport, { quantity: workedDays, unit: 'DAY', base: rules.transportAid })
  }

  // ───────── Prestaciones del retiro ─────────
  let extraHeld = 0
  if (kind === 'FINAL') {
    const all = [...past, { from: run.from, to: run.to, regular: true, basis }]
    if (final.primaPaid) warnings.push('La prima de este semestre ya se le pagó: no se incluye')
    else {
      const prima = primaOf({ contract, past: all, rules, to })
      add('EARN', 'PRIMA', 'Prima de servicios', prima.amount, { quantity: prima.days, unit: 'DAY', base: prima.base })
      basis.prima = prima.amount
      add('PROVISION', 'P_PRIMA', 'Ajuste de prima', prima.amount - n(balances.prima))
      extraHeld += laborWithholding({ rules: taxRules, contract: { withholdingPercent: contract.withholdingPercent }, income: prima.amount, plain: true })
    }
    const s = severanceOf({ contract, past: all, rules, to })
    add('EARN', 'SEVERANCE', 'Cesantías', s.amount, { quantity: s.days, unit: 'DAY', base: s.base })
    add('EARN', 'INTEREST', 'Intereses sobre las cesantías', s.interest, { quantity: s.days, unit: 'DAY', base: s.amount, percent: 12 })
    add('PROVISION', 'P_SEVERANCE', 'Ajuste de cesantías', s.amount - n(balances.severance))
    add('PROVISION', 'P_INTEREST', 'Ajuste de intereses', s.interest - n(balances.interest))

    const inRun = novelties.filter((v) => v.kind === 'VACATION' || v.kind === 'VACATION_CASH').reduce((t, v) => t + n(v.days), 0)
    const pending = vacationBalance({ contract, past: all, taken: taken + inRun, to })
    const monthly = vacationMonthly(contract, all, to)
    if (pending < 0) warnings.push(`Tomó ${-pending} días de vacaciones más de los que tenía: no se le descuentan`)
    const cash = pending > 0 ? peso(monthly / 30 * pending) : 0
    add('EARN', 'VACATION_CASH', 'Vacaciones pendientes', cash, { quantity: Math.max(0, pending), unit: 'DAY', base: peso(monthly) })
    basis.vacationCash += cash
    add('PROVISION', 'P_VACATION', 'Ajuste de vacaciones', basis.vacation + basis.vacationCash - n(balances.vacation))

    if (final.reason === 'NO_CAUSE') {
      const wages = averageSalary(contract, maxDay(addDays(to, -365), contract.startDay), to) + averageVariable(all, addDays(to, -365), to, true)
      const pay = indemnityOf({ contract, rules, to, plannedEnd: final.plannedEnd, monthly: wages })
      add('EARN', 'INDEMNITY', 'Indemnización por despido sin justa causa', pay.amount, { quantity: pay.days, unit: 'DAY', base: peso(wages) })
      // Artículo 401-3: 20 % si gana más de 204 UVT al mes.
      if (wages > 204 * taxRules.uvt) extraHeld += peso(pay.amount * 0.75 * 0.2)
    }
  }

  // ───────── Aportes ─────────
  const m = sum([before, basis])
  const rest = closing ? 0 : (salary / 30) * Math.max(0, 30 - m.days - m.unpaidDays)
  const due = monthlyContributions({ contract, m, rest, rules, exonerated, pensionOnUnpaid: settings.pensionOnUnpaid })
  for (const key of Object.keys(HELD)) basis[key] = due[key] - before[key]
  basis.ibc = due.ibc
  add('DEDUCT', 'HEALTH', 'Salud', basis.health, { percent: due.healthRate, base: due.ibc })
  add('DEDUCT', 'PENSION', 'Pensión', basis.pension, { percent: rules.pensionEmployee, base: due.ibc })
  add('DEDUCT', 'SOLIDARITY', 'Fondo de solidaridad pensional', basis.solidarity, { percent: due.solidarityRate, base: due.ibc })
  add('EMPLOYER', 'HEALTH_ER', 'Salud a cargo de la empresa', basis.healthEr)
  add('EMPLOYER', 'PENSION_ER', 'Pensión a cargo de la empresa', basis.pensionEr)
  add('EMPLOYER', 'ARL', 'Riesgos laborales (ARL)', basis.arl, { percent: RISK_RATES[contract.riskClass] })
  add('EMPLOYER', 'FAMILY', 'Caja de compensación', basis.family, { percent: rules.familyFund })
  add('EMPLOYER', 'ICBF', 'ICBF', basis.icbf)
  add('EMPLOYER', 'SENA', 'SENA', basis.sena)

  // ───────── Descuentos ─────────
  const earned = lines.filter((l) => l.side === 'EARN').reduce((t, l) => t + l.amount, 0)
  const legal = () => lines.filter((l) => l.side === 'DEDUCT').reduce((t, l) => t + l.amount, 0)
  const ordered = [...deductions].sort((a, b) => DEDUCTION_ORDER.indexOf(a.kind) - DEDUCTION_ORDER.indexOf(b.kind) || a.id - b.id)
  const wanted = (d) => {
    const full = d.mode === 'PERCENT' ? (earned - legal()) * d.installment / 100
      : d.mode === 'FIFTH' ? Math.max(0, m.fixed + m.overtime + m.variable - rules.minWage - (before.fixed > 0 ? Math.max(0, before.fixed + before.overtime + before.variable - rules.minWage) : 0)) / 5
        : d.installment
    // Al retirarse se cobra lo que falte del préstamo.
    const amount = kind === 'FINAL' && d.kind === 'LOAN' && d.balance !== null ? d.balance : full
    return peso(d.balance === null ? amount : Math.min(amount, d.balance))
  }
  // La retención se calcula antes de los descuentos propios, pero el ahorro voluntario la baja.
  const voluntary = ordered.filter((d) => d.kind === 'VOLUNTARY').reduce((t, d) => t + wanted(d), 0)
  basis.voluntary = voluntary
  const taxable = m.fixed + m.overtime + m.variable + m.nonSalary + m.sick + m.leave + m.vacation + m.vacationCash + m.transport - m.untaxed
  const held = due.health + due.pension + due.solidarity
  const projected = laborWithholding({
    rules: taxRules, contract, income: taxable + rest, voluntary: before.voluntary + voluntary,
    contributions: held + (due.ibc > 0 ? (held / due.ibc) * rest * (contract.integral ? 0.7 : 1) : 0)
  })
  const monthHeld = taxable > 0 ? peso(projected * (taxable / (taxable + rest))) : 0
  basis.withholding = monthHeld - before.withholding
  add('DEDUCT', 'WITHHOLDING', basis.withholding < 0 ? 'Retención en la fuente (se devuelve lo descontado de más)' : 'Retención en la fuente', basis.withholding + extraHeld)

  for (const v of novelties.filter((x) => x.kind === 'DISCOUNT')) add('DEDUCT', 'DISCOUNT', v.note || MONEY.DISCOUNT, v.amount, { noveltyId: v.id })
  const free = earned - legal()
  if (free < 0) warnings.push('Los descuentos son mayores que lo que gana: revisa las novedades')
  // Entre todos no pueden llevarse más de la mitad (Ley 1527 de 2012); al retirarse se cobra lo pendiente.
  let left = Math.max(0, kind === 'FINAL' ? free : Math.floor(free / 2))
  for (const d of ordered) {
    const want = wanted(d)
    const amount = Math.min(want, left)
    left -= amount
    if (amount < want) warnings.push(`${d.name}: solo se descontaron $${amount.toLocaleString('es-CO')} de $${want.toLocaleString('es-CO')} porque los descuentos no pueden pasar ${kind === 'FINAL' ? 'de lo que recibe' : 'de la mitad de lo que recibe'}`)
    add('DEDUCT', d.kind, d.name || DEDUCTIONS[d.kind], amount, { deductionId: d.id })
  }

  // ───────── Prestaciones que se van acumulando ─────────
  if (kind === 'REGULAR' && contract.type !== 'STUDY') {
    const full = salary / 30 * basis.days
    const base = full + basis.overtime + basis.variable + basis.transport
    if (hasBenefits(contract)) {
      add('PROVISION', 'P_PRIMA', 'Prima', base / 12)
      add('PROVISION', 'P_SEVERANCE', 'Cesantías', base / 12)
      add('PROVISION', 'P_INTEREST', 'Intereses sobre las cesantías', base / 100)
    }
    add('PROVISION', 'P_VACATION', 'Vacaciones', (full + basis.variable) / 24)
  }
  return totals({ lines, warnings, basis, days: basis.days + basis.unpaidDays })
}

function totals({ lines, warnings, basis, days }) {
  const of = (side) => lines.filter((l) => l.side === side).reduce((t, l) => t + l.amount, 0)
  const earned = of('EARN')
  const deducted = of('DEDUCT')
  return { lines, warnings: [...new Set(warnings)], basis, days, earned, deducted, net: earned - deducted, employer: of('EMPLOYER'), provision: of('PROVISION') }
}
