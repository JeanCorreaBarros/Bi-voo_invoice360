import { send } from '../dian/dian.service.js'
import { colombianNow } from '../dian/source.js'
import { fullName, num, show, today } from './common.js'
import { addDays, dayOf, lastDay, maxDay, monthOf, parseDay, toDate } from './calendar.js'
import { digestOf, payrollContent, paymentOf } from './electronicSource.js'

// Nómina electrónica: un documento por persona y mes, que se envía en los diez
// primeros días del mes siguiente. Si después cambia la nómina, una nota de
// ajuste lo reemplaza, o lo elimina si ya no hubo pago.

const DONE = ['ACCEPTED', 'REGISTERED']
const PREFIX = { PAYROLL: 'NEB', REPLACE: 'NAB', DELETE: 'NAB' }
const KIND = { PAYROLL: 'PAYROLL', REPLACE: 'PAYROLL_REPLACE', DELETE: 'PAYROLL_DELETE' }
const NAMES = { PAYROLL: 'Documento del mes', REPLACE: 'Nota que lo reemplaza', DELETE: 'Nota que lo elimina' }

export function checkMonth(value) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(value ?? '')) throw new Error('Elige el mes')
  if (value < '2025-01') throw new Error('Bi360 liquida nóminas desde enero de 2025')
  return value
}
const nextMonth = (month) => monthOf(addDays(lastDay(month), 1))
const deadlineOf = (month) => `${nextMonth(month)}-10`

const slipInclude = {
  run: { select: { kind: true, toDate: true, payDate: true, approvedAt: true } }, payment: { select: { date: true, method: true } },
  lines: { orderBy: { id: 'asc' }, include: { novelty: { select: { id: true, kind: true, date: true, endDate: true } }, deduction: { select: { destination: true } } } },
  contract: { include: { employee: true } }
}

/** Los desprendibles aprobados de un mes, por persona, en números y días. */
export async function slipsByEmployee(db, where) {
  const slips = await db.payrollSlip.findMany({ where: { ...where, run: { ...where.run, status: 'APPROVED' } }, include: slipInclude })
  const people = new Map()
  for (const s of slips.sort((a, b) => a.run.toDate - b.run.toDate || a.id - b.id)) {
    const { employee } = s.contract
    const row = people.get(employee.id) ?? { employee, slips: [] }
    row.slips.push({
      id: s.id, runId: s.runId, contractId: s.contractId, contract: { ...s.contract, startDay: dayOf(s.contract.startDate), endDay: dayOf(s.contract.endDate) }, kind: s.run.kind, to: dayOf(s.run.toDate), payDay: dayOf(s.run.payDate), month: s.month,
      person: s.person, basis: s.basis, earned: num(s.earned), net: num(s.net), payment: s.payment && { day: dayOf(s.payment.date), method: s.payment.method },
      lines: s.lines.map((l) => ({
        id: l.id, side: l.side, code: l.code, name: l.name, quantity: l.quantity === null ? null : num(l.quantity), percent: l.percent === null ? null : num(l.percent), base: l.base === null ? null : num(l.base), amount: num(l.amount),
        novelty: l.novelty && { id: l.novelty.id, kind: l.novelty.kind, day: dayOf(l.novelty.date), endDay: dayOf(l.novelty.endDate) }, deduction: l.deduction
      }))
    })
    people.set(employee.id, row)
  }
  return people
}

/** El contrato más reciente entre los que tienen pagos. */
const latestContract = (slips) => slips.map((s) => s.contract).sort((a, b) => a.startDay.localeCompare(b.startDay)).at(-1)

function contentOf(month, { employee, slips }, company) {
  const contract = latestContract(slips)
  const content = payrollContent({ month, employee, contract, slips, workMunicipality: contract.workMunicipalityCode || company?.municipalityCode || '' })
  return { content, digest: digestOf(content) }
}

/** Lo que le falta para que la DIAN lo reciba. */
function missingOf(employee, content) {
  const list = []
  if (!/^\d+$/.test(employee.document)) list.push('su documento tiene letras y la DIAN solo recibe números')
  if (!content.worker.municipality) list.push('falta el municipio de la empresa en Configuración')
  if (content.worker.salary <= 0) list.push('no tiene sueldo')
  return list
}

/** Días del mes sin nómina aprobada de un contrato. */
function gapsOf(contracts, slips, month) {
  const end = lastDay(month)
  const gaps = []
  for (const c of contracts) {
    const until = c.status === 'ENDED' && dayOf(c.endDate) < end ? dayOf(c.endDate) : end
    const start = maxDay(`${month}-01`, dayOf(c.startDate), dayOf(c.openingDate) ?? '')
    if (start > until) continue
    const covered = slips.filter((s) => s.contractId === c.id && ['REGULAR', 'FINAL'].includes(s.kind)).map((s) => s.to).sort().at(-1)
    if (!covered) gaps.push(`no tiene nómina aprobada de ese mes`)
    else if (covered < until && !(until.slice(8) === '31' && covered.slice(8) === '30')) gaps.push(`falta la nómina desde el ${show(addDays(covered, 1))}`)
  }
  return gaps
}

const documentInclude = { dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { id: true, status: true, message: true, errors: true, issuedAt: true } }, predecessor: { select: { number: true } } }
const viewDocument = (d, users) => ({
  id: d.id, kind: d.kind, name: NAMES[d.kind], number: d.number, status: d.status, source: d.source, cune: d.cune, day: dayOf(d.issuedDay), earned: num(d.earned), deducted: num(d.deducted), net: num(d.net), replaces: d.predecessor?.number ?? null,
  createdAt: d.createdAt, user: users?.get(d.userId) ?? null, message: d.dianDocuments[0]?.message ?? null, errors: d.dianDocuments[0]?.errors ?? null, hasXml: d.dianDocuments.length > 0
})

/** Qué sigue con una persona en el mes, según lo último que quedó en la DIAN. */
function stateOf(documents, digest) {
  const effective = documents.find((d) => DONE.includes(d.status))
  const live = effective && effective.kind !== 'DELETE' ? effective : null
  const waiting = documents.find((d) => d.status === 'PENDING')
  const action = live ? (!digest ? 'DELETE' : digest !== live.digest ? 'REPLACE' : null) : digest ? 'PAYROLL' : null
  const rejected = documents[0]?.status === 'REJECTED' && action !== null
  return { live, waiting, action, state: waiting ? 'WAITING' : !action ? (live ? 'DONE' : 'NONE') : rejected ? 'REJECTED' : action === 'PAYROLL' ? 'TO_SEND' : 'TO_ADJUST' }
}

export async function listMonth(db, value) {
  const month = checkMonth(value)
  const [settings, company, people, documents, contracts, drafts] = await Promise.all([
    db.electronicInvoiceSettings.findFirst(), db.companyProfile.findFirst(), slipsByEmployee(db, { month }),
    db.payrollDocument.findMany({ where: { month }, include: { ...documentInclude, employee: true }, orderBy: { id: 'desc' } }),
    db.payrollContract.findMany({ where: { startDate: { lte: toDate(lastDay(month)) }, OR: [{ status: 'ACTIVE' }, { endDate: { gte: toDate(`${month}-01`) } }] }, include: { employee: true } }),
    db.payrollRun.count({ where: { status: 'DRAFT', slips: { some: { month } } } })
  ])
  const users = new Map((await db.user.findMany({ where: { id: { in: [...new Set(documents.map((d) => d.userId).filter(Boolean))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
  const employees = new Map([...contracts.map((c) => c.employee), ...documents.map((d) => d.employee), ...[...people.values()].map((p) => p.employee)].map((e) => [e.id, e]))
  const rows = [...employees.values()].map((employee) => {
    const person = people.get(employee.id)
    const mine = documents.filter((d) => d.employeeId === employee.id)
    const made = person && contentOf(month, person, company)
    const { state, action } = stateOf(mine, made?.digest)
    return {
      employeeId: employee.id, name: fullName(employee), document: employee.document, state, action,
      earned: made?.content.totals.earned ?? 0, deducted: made?.content.totals.deducted ?? 0, net: made?.content.totals.net ?? 0,
      missing: made ? missingOf(employee, made.content) : [], gaps: gapsOf(contracts.filter((c) => c.employeeId === employee.id), person?.slips ?? [], month),
      documents: mine.map((d) => viewDocument(d, users))
    }
  }).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const pending = rows.filter((r) => r.action || r.state === 'WAITING').length
  const deadline = deadlineOf(month)
  return {
    month, deadline, daysLeft: Math.round((toDate(deadline) - toDate(today())) / 86400000), ended: today() > lastDay(month), drafts, pending,
    sends: settings?.mode === 'OWN_SOFTWARE' && settings.payrollEnvironment === 'PRODUCTION', rows
  }
}

/** El aviso para la portada de Nómina: meses con documentos por enviar. */
export async function pendingMonths(db) {
  // Solo si la empresa ya empezó con la nómina electrónica: antes sería un aviso de algo que quizá hace en otro lado.
  const [first, settings] = await Promise.all([db.payrollDocument.findFirst({ orderBy: { month: 'asc' }, select: { month: true } }), db.electronicInvoiceSettings.findFirst({ select: { payrollProductionAt: true } })])
  const production = settings?.payrollProductionAt ? monthOf(addDays(`${colombianNow(settings.payrollProductionAt).date.slice(0, 7)}-01`, -1)) : null
  const from = [first?.month, production].filter(Boolean).sort()[0]
  if (!from) return []
  const list = []
  for (let month = monthOf(addDays(`${today().slice(0, 7)}-01`, -1)), i = 0; month >= from && i < 3; month = monthOf(addDays(`${month}-01`, -1)), i++) {
    const { pending, deadline, daysLeft } = await listMonth(db, month)
    if (pending) list.push({ month, pending, deadline, daysLeft })
  }
  return list
}

const idOf = (value) => { const id = Number(value); if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new Error('Empleado no encontrado'); return id }
const lockEmployee = (tx, id) => tx.$queryRaw`SELECT id FROM payroll_employees WHERE id = ${id} FOR UPDATE`

async function situation(db, employeeId, month) {
  const [people, company, documents, employee] = await Promise.all([
    slipsByEmployee(db, { month, contract: { employeeId } }), db.companyProfile.findFirst(),
    db.payrollDocument.findMany({ where: { employeeId, month }, orderBy: { id: 'desc' } }), db.payrollEmployee.findUnique({ where: { id: employeeId } })
  ])
  if (!employee) throw new Error('Empleado no encontrado')
  const person = people.get(employeeId) ?? null
  const made = person && contentOf(month, person, company)
  return { employee, person, made, documents, ...stateOf(documents, made?.digest) }
}

/** El renglón que se va a enviar: el rechazado se corrige y conserva su número. */
async function prepareRow(db, employeeId, month, userId) {
  return db.$transaction(async (tx) => {
    await lockEmployee(tx, employeeId)
    const s = await situation(tx, employeeId, month)
    // Uno sin respuesta: primero se averigua qué pasó con él.
    if (s.waiting) return s.waiting.id
    if (!s.action) throw new Error(s.live ? 'La DIAN ya tiene este documento y la nómina no ha cambiado' : 'No tiene nóminas aprobadas en ese mes')
    const { totals } = s.made?.content ?? { totals: { earned: 0, deducted: 0, net: 0 } }
    const data = { kind: s.action, predecessorId: s.live?.id ?? null, digest: s.made?.digest ?? '', ...totals, userId, status: 'PENDING', issuedDay: toDate(today()) }
    const last = s.documents[0]
    if (last?.status === 'REJECTED' && last.source === 'BI360' && PREFIX[last.kind] === PREFIX[s.action]) return (await tx.payrollDocument.update({ where: { id: last.id }, data })).id
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('payroll-document'))`
    const consecutive = ((await tx.payrollDocument.aggregate({ _max: { consecutive: true } }))._max.consecutive ?? 0) + 1
    return (await tx.payrollDocument.create({ data: { ...data, employeeId, month, consecutive, number: `${PREFIX[s.action]}${consecutive}` } })).id
  })
}

export async function sendDocument(db, body, userId) {
  const month = checkMonth(body.month)
  const employeeId = idOf(body.employeeId)
  const settings = await db.electronicInvoiceSettings.findFirst()
  if (settings?.mode !== 'OWN_SOFTWARE' || settings.payrollEnvironment !== 'PRODUCTION') throw new Error('Primero habilita la nómina electrónica en Configuración → Factura electrónica')
  if (!body.force) {
    const contracts = await db.payrollContract.findMany({ where: { employeeId, startDate: { lte: toDate(lastDay(month)) }, OR: [{ status: 'ACTIVE' }, { endDate: { gte: toDate(`${month}-01`) } }] } })
    const [gap] = gapsOf(contracts, (await slipsByEmployee(db, { month, contract: { employeeId } })).get(employeeId)?.slips ?? [], month)
    const { live } = await situation(db, employeeId, month)
    if (gap && !live) throw new Error(`Todavía ${gap}: apruébala antes de enviar el documento`)
  }
  const before = await situation(db, employeeId, month)
  if (before.made && before.action !== 'DELETE') {
    const missing = missingOf(before.employee, before.made.content)
    if (missing.length) throw new Error(`${fullName(before.employee)}: ${missing.join('; ')}`)
  }
  const id = await prepareRow(db, employeeId, month, userId)
  try {
    const result = await send(db, { payrollDocumentId: id }, userId, async (tx, issuer) => {
      await lockEmployee(tx, employeeId)
      const row = await tx.payrollDocument.findUnique({ where: { id }, include: { predecessor: true } })
      const { person, made } = await situation(tx, employeeId, month)
      if (row.kind !== 'DELETE' && !made) throw new Error('Ya no tiene nóminas aprobadas en ese mes')
      const now = colombianNow()
      // La huella es la de lo que de verdad se envía.
      const totals = row.kind === 'DELETE' ? { earned: 0, deducted: 0, net: 0 } : made.content.totals
      await tx.payrollDocument.update({ where: { id }, data: { digest: made?.digest ?? '', ...totals, issuedDay: toDate(now.date) } })
      return {
        source: {
          kind: KIND[row.kind], ...now, prefix: PREFIX[row.kind], consecutive: row.consecutive, number: row.number,
          predecessor: row.predecessor && { number: row.predecessor.number, cune: row.predecessor.cune, date: dayOf(row.predecessor.issuedDay) },
          ...(row.kind === 'DELETE' ? {} : { ...made.content, ...paymentOf(person.slips) })
        }, supplier: issuer.supplier
      }
    }, 'payroll')
    return { id, number: result.number, status: result.status, message: result.message, errors: result.errors }
  } catch (error) {
    // Si no alcanzó a salir nada, el renglón no se queda «esperando a la DIAN».
    const sent = await db.dianDocument.findFirst({ where: { payrollDocumentId: id }, orderBy: { id: 'desc' }, select: { status: true } })
    if (sent?.status !== 'PENDING') await db.payrollDocument.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED' } })
    if (!sent) await db.payrollDocument.deleteMany({ where: { id, status: 'REJECTED', dianDocuments: { none: {} } } })
    throw error
  }
}

const CUNE = /^[0-9a-f]{96}$/

/** Se hizo en la herramienta gratuita de la DIAN o en otro programa: queda la constancia. */
export async function registerDocument(db, body, userId) {
  const month = checkMonth(body.month)
  const employeeId = idOf(body.employeeId)
  const cune = String(body.cune ?? '').replace(/\s/g, '').toLowerCase()
  const number = String(body.number ?? '').trim().toUpperCase()
  if (!CUNE.test(cune)) throw new Error('El CUNE no es válido: son 96 caracteres, cópialo completo del documento de la DIAN')
  if (!/^[A-Z0-9-]{1,40}$/.test(number)) throw new Error('Escribe el número con el que salió el documento')
  const day = parseDay(body.day, 'La fecha del documento')
  if (day > today()) throw new Error('La fecha del documento no puede ser futura')
  if (day < `${month}-01`) throw new Error('El documento no puede ser anterior al mes que reporta')
  return db.$transaction(async (tx) => {
    await lockEmployee(tx, employeeId)
    const s = await situation(tx, employeeId, month)
    if (s.waiting) throw new Error('Hay un envío a la DIAN sin respuesta: vuelve a consultarlo primero')
    if (!s.action) throw new Error(s.live ? 'El documento de ese mes ya está registrado' : 'No tiene nóminas aprobadas en ese mes')
    const other = await tx.payrollDocument.findFirst({ where: { cune }, include: { employee: true } })
    if (other) throw new Error(`Ese CUNE ya está en el documento de ${fullName(other.employee)}`)
    const { totals } = s.made?.content ?? { totals: { earned: 0, deducted: 0, net: 0 } }
    const row = await tx.payrollDocument.create({
      data: { employeeId, month, kind: s.action, predecessorId: s.live?.id ?? null, number, cune, source: 'MANUAL', status: 'REGISTERED', issuedDay: toDate(day), digest: s.made?.digest ?? '', ...totals, userId }
    })
    return { id: row.id, number }
  })
}

/** Quita un CUNE escrito por error. */
export async function removeRegistered(db, id) {
  return db.$transaction(async (tx) => {
    const row = await tx.payrollDocument.findUnique({ where: { id }, include: { successors: { where: { status: { in: [...DONE, 'PENDING'] } } } } })
    if (!row) throw new Error('Documento no encontrado')
    await lockEmployee(tx, row.employeeId)
    if (row.source !== 'MANUAL') throw new Error('Se envió a la DIAN desde Bi360: no se puede quitar')
    if (row.successors.length) throw new Error('Ya hay una nota de ajuste que se apoya en él')
    await tx.payrollDocument.updateMany({ where: { predecessorId: id }, data: { predecessorId: null } })
    await tx.payrollDocument.delete({ where: { id } })
    return { id, number: row.number }
  })
}

export async function documentXml(db, id) {
  const record = await db.dianDocument.findFirst({ where: { payrollDocumentId: id }, orderBy: { id: 'desc' }, select: { xml: true, number: true } })
  if (!record) throw new Error('Este documento no se hizo en Bi360: descárgalo de la DIAN')
  return record
}
