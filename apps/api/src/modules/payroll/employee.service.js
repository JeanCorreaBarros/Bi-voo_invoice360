import { DOCUMENT_TYPES } from '../../lib/parties.js'
import { parseEmail } from '../email/email.service.js'
import { AREAS, CONTRACT_TYPES, FREQUENCIES, PENSION_REASONS, isApprentice } from './concepts.js'
import { TX, amount, contractInclude, forEngine, fullName, loadBook, loadSettings, lockPayroll, num, pick, show, text, today } from './common.js'
import { addDays, dayOf, parseDay, toDate } from './calendar.js'
import { salaryAt, vacationBalance } from './engine.js'

// Empleados y contratos.

export const EMPLOYEE_DOCUMENTS = DOCUMENT_TYPES.filter((code) => !['31', '50'].includes(code))

export function employeeData(body) {
  const documentType = String(body.documentType ?? '')
  if (!EMPLOYEE_DOCUMENTS.includes(documentType)) throw new Error('Elige el tipo de documento')
  const document = String(body.document ?? '').replace(/[\s.,-]/g, '').toUpperCase()
  if (!/^[A-Z0-9]{3,20}$/.test(document)) throw new Error('Escribe el número de documento')
  if (['12', '13'].includes(documentType) && !/^\d+$/.test(document)) throw new Error('El número de la cédula solo lleva números')
  const firstName = text(body.firstName, 60, 'El nombre')
  const lastName = text(body.lastName, 60, 'El apellido')
  if (!firstName || !lastName) throw new Error('Escribe el nombre y el primer apellido')
  const municipalityCode = text(body.municipalityCode, 5, 'El municipio')
  if (municipalityCode && !/^\d{5}$/.test(municipalityCode)) throw new Error('Elige el municipio de la lista')
  const bankAccount = text(body.bankAccount, 30, 'La cuenta bancaria')
  const bankAccountType = ['AHORROS', 'CORRIENTE'].includes(body.bankAccountType) ? body.bankAccountType : null
  if (bankAccount && !bankAccountType) throw new Error('Elige si la cuenta es de ahorros o corriente')
  const birthDate = body.birthDate ? parseDay(body.birthDate, 'La fecha de nacimiento') : null
  if (birthDate && birthDate > addDays(today(), -14 * 365)) throw new Error('Revisa la fecha de nacimiento')
  return {
    documentType, document, firstName, lastName, municipalityCode, bankAccount, bankAccountType, birthDate: birthDate && toDate(birthDate),
    otherNames: text(body.otherNames, 60, 'Los otros nombres'), secondLastName: text(body.secondLastName, 60, 'El segundo apellido'),
    email: String(body.email ?? '').trim() ? parseEmail(body.email) : null, phone: text(body.phone, 30, 'El teléfono'), address: text(body.address, 200, 'La dirección'),
    city: text(body.city, 100, 'La ciudad'), department: text(body.department, 100, 'El departamento'), bankName: text(body.bankName, 80, 'El banco')
  }
}

export function checkSalary(value, { type, integral, weeklyHours }, rules) {
  const salary = amount(value, 'el sueldo mensual', { min: 1 })
  const min = rules.minWage
  const pesos = (v) => `$${Math.round(v).toLocaleString('es-CO')}`
  if (integral && salary < 13 * min) throw new Error(`Un salario integral es de al menos 13 salarios mínimos (${pesos(13 * min)})`)
  if (type === 'STUDY') {
    if (salary < Math.round(min * 0.75)) throw new Error(`El apoyo en etapa de estudio es de al menos el 75 % del salario mínimo (${pesos(min * 0.75)})`)
  } else if (salary < Math.floor(min * Math.min(1, (weeklyHours || rules.weeklyHours) / rules.weeklyHours))) {
    throw new Error(`El sueldo es menor que el mínimo${weeklyHours ? ' para esas horas' : ''} (${pesos(min * Math.min(1, (weeklyHours || rules.weeklyHours) / rules.weeklyHours))})${weeklyHours ? '' : '. Si trabaja menos tiempo, escribe cuántas horas a la semana'}`)
  }
  return salary
}

export async function contractData(db, body, book) {
  const type = pick(body.type, CONTRACT_TYPES, 'Elige el tipo de contrato')
  const startDay = parseDay(body.startDate, 'La fecha de ingreso')
  const endDay = body.endDate ? parseDay(body.endDate, 'La fecha en que termina') : null
  if ((type === 'FIXED' || isApprentice(type)) && !endDay) throw new Error('Escribe hasta cuándo va el contrato')
  if (endDay && endDay < startDay) throw new Error('El contrato no puede terminar antes de empezar')
  const integral = Boolean(body.integral) && !isApprentice(type)
  const weeklyHours = body.weeklyHours === '' || body.weeklyHours === null || body.weeklyHours === undefined ? null : amount(body.weeklyHours, 'las horas a la semana', { min: 1, max: 48 })
  const riskClass = Number(body.riskClass ?? 1)
  if (![1, 2, 3, 4, 5].includes(riskClass)) throw new Error('Elige la clase de riesgo de la ARL')
  const costCenterId = body.costCenterId ? String(body.costCenterId) : null
  if (costCenterId && !(await db.costCenter.findUnique({ where: { id: costCenterId } }))) throw new Error('El centro de costo no existe')
  const position = text(body.position, 120, 'El cargo')
  if (!position) throw new Error('Escribe el cargo')
  const openingDay = body.openingDate ? parseDay(body.openingDate, 'La fecha desde la que liquidas en Bi360') : null
  if (openingDay && openingDay < startDay) throw new Error('No puedes empezar a liquidar en Bi360 antes del ingreso')
  const percent = body.withholdingPercent
  const workMunicipalityCode = text(body.workMunicipalityCode, 5, 'El municipio donde trabaja')
  if (workMunicipalityCode && !/^\d{5}$/.test(workMunicipalityCode)) throw new Error('Elige el municipio donde trabaja de la lista')
  return {
    type, startDate: toDate(startDay), endDate: type === 'INDEFINITE' ? null : endDay && toDate(endDay), frequency: pick(body.frequency ?? 'BIWEEKLY', FREQUENCIES, 'Elige cada cuánto se le paga'),
    integral, weeklyHours, riskClass, costCenterId, position, area: pick(body.area ?? 'ADMIN', AREAS, 'Elige el área'),
    eps: text(body.eps, 120, 'La EPS'), pensionFund: text(body.pensionFund, 120, 'El fondo de pensiones'), severanceFund: text(body.severanceFund, 120, 'El fondo de cesantías'), familyFund: text(body.familyFund, 120, 'La caja de compensación'),
    pensionExempt: Boolean(body.pensionExempt), pensionReason: body.pensionExempt && body.pensionReason ? pick(body.pensionReason, PENSION_REASONS, 'Elige por qué no cotiza pensión') : null, workMunicipalityCode, transportAid: body.transportAid !== false,
    withholdingPercent: percent === '' || percent === null || percent === undefined ? null : amount(percent, 'el porcentaje de retención', { max: 39 }),
    hasDependents: Boolean(body.hasDependents), housingInterest: amount(body.housingInterest, 'los intereses de vivienda', { required: false }), prepaidHealth: amount(body.prepaidHealth, 'la medicina prepagada', { required: false }),
    openingDate: openingDay && toDate(openingDay), openingVacationDays: openingDay ? amount(body.openingVacationDays, 'los días de vacaciones que traía', { min: -60, max: 400, required: false }) : 0,
    ...Object.fromEntries([['openingVacation', 'las vacaciones'], ['openingPrima', 'la prima'], ['openingSeverance', 'las cesantías'], ['openingInterest', 'los intereses']]
      .map(([key, label]) => [key, openingDay ? amount(body[key], `el saldo de ${label}`, { required: false }) : 0])),
    // El sueldo se compara con el mínimo de la fecha en que se empieza a liquidar.
    salary: checkSalary(body.salary, { type, integral, weeklyHours }, book.at([startDay, openingDay, '2025-01-01'].filter(Boolean).sort().at(-1)))
  }
}

const friendly = (error) => { throw error.code === 'P2002' ? new Error('Ya hay un empleado con ese documento') : error }

export function viewContract(c, extra = {}) {
  const e = forEngine(c)
  const { employee, salaries, ...rest } = c
  return {
    ...rest, startDay: e.startDay, endDay: dayOf(c.endDate), openingDay: e.openingDay, weeklyHours: e.weeklyHours, withholdingPercent: e.withholdingPercent,
    ...Object.fromEntries(['housingInterest', 'prepaidHealth', 'openingVacationDays', 'openingVacation', 'openingPrima', 'openingSeverance', 'openingInterest'].map((k) => [k, num(c[k])])),
    typeName: CONTRACT_TYPES[c.type], salary: salaryAt(e, today()), salaries: salaries.map((s) => ({ id: s.id, day: dayOf(s.validFrom), amount: num(s.amount) })).reverse(), ...extra
  }
}
const viewEmployee = (e) => ({ ...e, name: fullName(e), birthDate: dayOf(e.birthDate) })

export async function listEmployees(db, { search = '', status = 'ACTIVE' } = {}) {
  const [employees, book] = await Promise.all([
    db.payrollEmployee.findMany({ include: { contracts: { include: contractInclude, orderBy: { startDate: 'desc' } } }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }] }),
    loadBook(db)
  ])
  const plain = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const words = plain(search).split(/\s+/).filter(Boolean)
  const all = employees.map(({ contracts, ...e }) => {
    const current = contracts.find((c) => c.status === 'ACTIVE') ?? contracts[0]
    return { ...viewEmployee(e), active: current?.status === 'ACTIVE', contract: current ? viewContract(current) : null }
  })
  const rules = book.at(today())
  const below = all.filter((e) => e.active && isBelowMinimum(e.contract, rules))
  // Desde diciembre se avisa del mínimo del año que entra.
  const next = today().slice(5) >= '12-15' ? `${Number(today().slice(0, 4)) + 1}-01-01` : null
  const nextRules = next && book.at(next)
  const belowNext = nextRules && nextRules.minWage > rules.minWage ? all.filter((e) => e.active && isBelowMinimum({ ...e.contract, salary: e.contract.salaries[0]?.amount ?? 0 }, nextRules)) : []
  const raise = below.length ? { day: `${today().slice(0, 4)}-01-01`, minWage: rules.minWage, count: below.length } : belowNext.length ? { day: next, minWage: nextRules.minWage, count: belowNext.length } : null
  return {
    data: all.filter((e) => (status === 'ALL' || e.active === (status === 'ACTIVE')) && words.every((w) => plain(`${e.name} ${e.document} ${e.contract?.position}`).includes(w))),
    counts: { active: all.filter((e) => e.active).length, ended: all.filter((e) => !e.active).length }, raise
  }
}
const isBelowMinimum = (c, rules) => {
  const share = c.type === 'STUDY' ? 0.75 : Math.min(1, (c.weeklyHours || rules.weeklyHours) / rules.weeklyHours)
  return c.salary < Math.floor(rules.minWage * share * (c.integral ? 13 : 1))
}

/** Sube al nuevo mínimo a quienes quedaron por debajo. */
export function raiseToMinimum(db, body, userId) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const day = parseDay(body.day)
    const rules = (await loadBook(tx)).at(day)
    const contracts = await tx.payrollContract.findMany({ where: { status: 'ACTIVE', startDate: { lte: new Date(`${Math.max(Number(day.slice(0, 4)), 2025)}-12-31T00:00:00Z`) } }, include: contractInclude })
    let count = 0
    for (const c of contracts) {
      const from = [day, dayOf(c.startDate)].sort().at(-1)
      const now = forEngine(c)
      if (!isBelowMinimum({ ...now, salary: Math.max(...now.salaries.filter((s, i) => s.day >= from || i === now.salaries.length - 1).map((s) => s.amount)) }, rules)) continue
      await assertOpenFrom(tx, c.id, from, 'cambiar el sueldo')
      const share = c.type === 'STUDY' ? 0.75 : Math.min(1, (now.weeklyHours || rules.weeklyHours) / rules.weeklyHours)
      const value = Math.ceil(rules.minWage * share * (c.integral ? 13 : 1))
      await tx.payrollSalary.upsert({ where: { contractId_validFrom: { contractId: c.id, validFrom: toDate(from) } }, create: { contractId: c.id, validFrom: toDate(from), amount: value, userId }, update: { amount: value, userId } })
      count++
    }
    return { id: 'minimo', count }
  }, TX)
}

/** No se puede cambiar algo que ya entró en una nómina aprobada. */
export async function assertOpenFrom(tx, contractId, day, action) {
  const slip = await tx.payrollSlip.findFirst({ where: { contractId, run: { status: 'APPROVED', kind: { in: ['REGULAR', 'FINAL'] }, toDate: { gte: toDate(day) } } }, include: { run: true }, orderBy: { runId: 'desc' } })
  if (slip) throw new Error(`No puedes ${action} desde el ${show(day)}: ya hay una nómina aprobada hasta el ${show(dayOf(slip.run.toDate))}. Anúlala primero o usa una fecha posterior`)
}

export async function takenVacations(db, contractIds) {
  const list = await db.payrollNovelty.findMany({ where: { contractId: { in: contractIds }, kind: { in: ['VACATION', 'VACATION_CASH'] }, lines: { some: { slip: { run: { status: 'APPROVED' } } } } }, select: { contractId: true, days: true } })
  const taken = new Map()
  for (const v of list) taken.set(v.contractId, (taken.get(v.contractId) ?? 0) + num(v.days))
  return taken
}

/** Lo ya aprobado de cada contrato, de lo más viejo a lo más nuevo. */
export async function loadPast(db, contractIds) {
  const slips = await db.payrollSlip.findMany({
    where: { contractId: { in: contractIds }, run: { status: 'APPROVED' } }, include: { run: true, lines: { where: { OR: [{ side: { in: ['PROVISION', 'FUND'] } }, { code: { in: ['PRIMA', 'SEVERANCE', 'INTEREST', 'VACATION', 'VACATION_CASH'] } }] } } }, orderBy: [{ run: { toDate: 'asc' } }, { id: 'asc' }]
  })
  const past = new Map(contractIds.map((id) => [id, []]))
  for (const s of slips) {
    past.get(s.contractId).push({ id: s.id, runId: s.runId, kind: s.run.kind, regular: ['REGULAR', 'FINAL'].includes(s.run.kind), from: dayOf(s.run.fromDate), to: dayOf(s.run.toDate), month: s.month, basis: s.basis, net: num(s.net), lines: s.lines })
  }
  return past
}

const CONSUMES = { PRIMA: 'prima', SEVERANCE: 'severance', INTEREST: 'interest', VACATION: 'vacation', VACATION_CASH: 'vacation' }
const ACCRUES = { P_PRIMA: 'prima', P_SEVERANCE: 'severance', P_INTEREST: 'interest', P_VACATION: 'vacation' }
/** Cuánto hay provisionado de cada prestación. */
export function provisionBalances(contract, past) {
  const b = { prima: num(contract.openingPrima), severance: num(contract.openingSeverance), interest: num(contract.openingInterest), vacation: num(contract.openingVacation) }
  for (const { lines } of past) {
    for (const l of lines) {
      if (l.side === 'PROVISION') b[ACCRUES[l.code]] += num(l.amount)
      else b[CONSUMES[l.code]] -= num(l.amount)
    }
  }
  return b
}

export async function getEmployee(db, id) {
  const found = await db.payrollEmployee.findUnique({ where: { id }, include: { contracts: { include: { ...contractInclude, deductions: true }, orderBy: { startDate: 'desc' } } } })
  if (!found) throw new Error('Empleado no encontrado')
  const { contracts, ...employee } = found
  const ids = contracts.map((c) => c.id)
  const [past, taken, slips] = await Promise.all([
    loadPast(db, ids), takenVacations(db, ids),
    db.payrollSlip.findMany({ where: { contractId: { in: ids }, run: { status: 'APPROVED' } }, include: { run: true }, orderBy: [{ run: { payDate: 'desc' } }, { id: 'desc' }], take: 60 })
  ])
  return {
    ...viewEmployee(employee),
    contracts: contracts.map((c) => {
      const e = forEngine(c)
      return viewContract(c, {
        deductions: undefined, costCenterId: c.costCenterId, hasSlips: past.get(c.id).length > 0,
        vacationDays: c.status === 'ACTIVE' ? vacationBalance({ contract: e, past: past.get(c.id), taken: taken.get(c.id) ?? 0, to: today() < e.startDay ? e.startDay : today() }) : 0,
        provisions: provisionBalances(c, past.get(c.id))
      })
    }),
    slips: slips.map((s) => ({ id: s.id, runId: s.runId, number: s.run.number, kind: s.run.kind, from: dayOf(s.run.fromDate), to: dayOf(s.run.toDate), payDay: dayOf(s.run.payDate), earned: num(s.earned), deducted: num(s.deducted), net: num(s.net), paid: Boolean(s.paymentId) }))
  }
}

export async function createEmployee(db, body, userId) {
  const book = await loadBook(db)
  const person = employeeData(body.employee ?? {})
  const { salary, ...contract } = await contractData(db, body.contract ?? {}, book)
  const created = await db.payrollEmployee.create({
    data: { ...person, contracts: { create: { ...contract, salaries: { create: { validFrom: contract.startDate, amount: salary, userId } } } } }
  }).catch(friendly)
  return getEmployee(db, created.id)
}

export async function updateEmployee(db, id, body) {
  await db.payrollEmployee.update({ where: { id }, data: employeeData(body) }).catch(friendly)
  return getEmployee(db, id)
}

/** Un contrato nuevo para quien ya se había retirado, o para el aprendiz que cambia de etapa. */
export async function addContract(db, employeeId, body, userId) {
  const { salary, ...data } = await contractData(db, body, await loadBook(db))
  await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const others = await tx.payrollContract.findMany({ where: { employeeId } })
    if (others.some((c) => c.status === 'ACTIVE')) throw new Error('Ya tiene un contrato vigente: liquida primero ese')
    if (others.some((c) => c.endDate >= data.startDate)) throw new Error('El contrato nuevo debe empezar después de que terminó el anterior')
    await tx.payrollContract.create({ data: { ...data, employeeId, salaries: { create: { validFrom: data.startDate, amount: salary, userId } } } })
  }, TX)
  return getEmployee(db, employeeId)
}

export async function updateContract(db, id, body, userId) {
  const current = await db.payrollContract.findUnique({ where: { id }, include: contractInclude })
  if (!current) throw new Error('Contrato no encontrado')
  if (current.status === 'ENDED') throw new Error('Este contrato ya se liquidó: no se puede cambiar')
  const first = num(current.salaries[0].amount)
  const { salary, ...data } = await contractData(db, { ...body, salary: body.salary ?? first }, await loadBook(db))
  await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const used = await tx.payrollSlip.count({ where: { contractId: id, run: { status: 'APPROVED' } } })
    if (used) {
      const fixed = [['startDate', 'la fecha de ingreso'], ['openingDate', 'desde cuándo liquidas en Bi360'], ['type', 'el tipo de contrato'], ['integral', 'si el salario es integral']]
      for (const [key, label] of fixed) if (String(data[key]) !== String(current[key]) && !(key === 'type' && !isApprentice(data.type) && !isApprentice(current.type))) throw new Error(`Ya tiene nóminas aprobadas: no se puede cambiar ${label}`)
      for (const key of ['openingVacationDays', 'openingVacation', 'openingPrima', 'openingSeverance', 'openingInterest']) if (num(data[key]) !== num(current[key])) throw new Error('Ya tiene nóminas aprobadas: no se pueden cambiar los saldos que traía')
    }
    await tx.payrollContract.update({ where: { id }, data })
    // El sueldo solo se corrige aquí mientras no haya nóminas; después se usa «Cambiar sueldo».
    if (!used && current.salaries.length === 1) await tx.payrollSalary.update({ where: { id: current.salaries[0].id }, data: { amount: salary, validFrom: data.startDate, userId } })
  }, TX)
  return getEmployee(db, current.employeeId)
}

export async function changeSalary(db, contractId, body, userId) {
  const contract = await db.payrollContract.findUnique({ where: { id: contractId } })
  if (!contract) throw new Error('Contrato no encontrado')
  if (contract.status === 'ENDED') throw new Error('Este contrato ya se liquidó')
  const day = parseDay(body.day, 'La fecha del cambio')
  if (day < dayOf(contract.startDate)) throw new Error('El cambio no puede ser antes del ingreso')
  const book = await loadBook(db)
  const value = checkSalary(body.amount, forCheck(contract), book.at([day, '2025-01-01'].sort().at(-1)))
  await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    await assertOpenFrom(tx, contractId, day, 'cambiar el sueldo')
    await tx.payrollSalary.upsert({ where: { contractId_validFrom: { contractId, validFrom: toDate(day) } }, create: { contractId, validFrom: toDate(day), amount: value, userId }, update: { amount: value, userId } })
  }, TX)
  return getEmployee(db, contract.employeeId)
}
const forCheck = (c) => ({ type: c.type, integral: c.integral, weeklyHours: c.weeklyHours === null ? null : num(c.weeklyHours) })

export async function removeSalary(db, contractId, salaryId) {
  const list = await db.payrollSalary.findMany({ where: { contractId }, include: { contract: true }, orderBy: { validFrom: 'asc' } })
  const found = list.find((s) => s.id === salaryId)
  if (!found) throw new Error('Ese cambio de sueldo ya no existe')
  if (found.id === list[0].id) throw new Error('El primer sueldo no se puede borrar')
  await db.$transaction(async (tx) => {
    await lockPayroll(tx)
    await assertOpenFrom(tx, contractId, dayOf(found.validFrom), 'borrar un cambio de sueldo')
    await tx.payrollSalary.delete({ where: { id: salaryId } })
  }, TX)
  return getEmployee(db, found.contract.employeeId)
}

export async function removeEmployee(db, id) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const slips = await tx.payrollSlip.findMany({ where: { contract: { employeeId: id } }, include: { run: true } })
    if (slips.some((s) => s.run.status !== 'DRAFT')) throw new Error('Tiene nóminas: no se puede borrar. Si ya no trabaja aquí, haz la liquidación de su contrato')
    if (slips.length) throw new Error('Está en una nómina en borrador: sácalo de ella primero')
    if (await tx.payrollDeduction.count({ where: { contract: { employeeId: id }, method: { not: null } } })) throw new Error('Tiene un préstamo entregado desde Bi360: bórralo primero')
    await tx.payrollEmployee.delete({ where: { id } })
    return { id }
  }, TX)
}

/** Listas para los formularios. */
export async function formOptions(db) {
  const [settings, book, centers, banks, contracts] = await Promise.all([
    loadSettings(db), loadBook(db),
    db.costCenter.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    db.bankAccount.findMany({ where: { active: true }, select: { id: true, bankName: true, accountNumber: true }, orderBy: { bankName: 'asc' } }),
    db.payrollContract.findMany({ where: { status: 'ACTIVE' }, include: contractInclude, orderBy: { employee: { lastName: 'asc' } } })
  ])
  return {
    rules: book.at(today()), saturdayWorkday: settings.saturdayWorkday,
    costCenters: centers.map((c) => ({ id: c.id, name: `${c.code} · ${c.name}` })), banks: banks.map((b) => ({ id: b.id, name: `${b.bankName} ${b.accountNumber}` })),
    contracts: contracts.map((c) => ({ id: c.id, employeeId: c.employeeId, name: fullName(c.employee), document: c.employee.document, position: c.position, type: c.type, integral: c.integral, frequency: c.frequency, startDay: dayOf(c.startDate), endDay: dayOf(c.endDate) }))
  }
}
