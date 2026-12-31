import { splitNit, verificationDigit } from '../../lib/parties.js'
import { dayOf, maxDay, minDay } from './calendar.js'
import { amount, fullName, num, today } from './common.js'
import { slipsByEmployee } from './electronic.service.js'

// Certificado de ingresos y retenciones (formulario 220) y formato 2276: lo que
// se le PAGÓ a cada persona en el año, casilla por casilla. Los dos salen de aquí.

export const BOXES = {
  36: 'Pagos por salarios', 37: 'Pagos realizados con bonos electrónicos o de papel de servicio, cheques, tarjetas, vales, etc.',
  38: 'Valor del exceso de los pagos por alimentación mayores a 41 UVT, art. 387-1 E.T.', 39: 'Pagos por honorarios', 40: 'Pagos por servicios', 41: 'Pagos por comisiones', 42: 'Pagos por prestaciones sociales',
  43: 'Pagos por viáticos', 44: 'Pagos por gastos de representación', 45: 'Pagos por compensaciones por el trabajo asociado cooperativo', 46: 'Otros pagos', 47: 'Auxilio de cesantía e intereses efectivamente pagados al empleado',
  48: 'Auxilio de cesantía reconocido a trabajadores del régimen tradicional del CST, contenido en el Capítulo VII, Título VIII Parte Primera', 49: 'Auxilio de cesantía consignado al fondo de cesantías', 50: 'Pensiones de jubilación, vejez o invalidez',
  51: 'Apoyos económicos educativos financiados con recursos públicos, no reembolsables o condonados', 53: 'Aportes obligatorios por salud a cargo del trabajador', 54: 'Aportes obligatorios a fondos de pensiones y solidaridad pensional a cargo del trabajador',
  55: 'Cotizaciones voluntarias al régimen de ahorro individual con solidaridad - RAIS', 56: 'Aportes voluntarios a fondos de pensiones', 57: 'Aportes a cuentas AFC', 58: 'Aportes a cuentas AVC',
  59: 'Ingreso laboral promedio de los últimos seis meses anteriores (numeral 4 art. 206 E.T.)', 60: 'Valor de la retención en la fuente por ingresos laborales y de pensiones'
}
const INCOME = Object.keys(BOXES).map(Number).filter((b) => b <= 51)
const EARNS = { SALARY: 36, HED: 36, HEN: 36, RN: 36, HDF: 36, RDF: 36, RNDF: 36, HEDDF: 36, HENDF: 36, BONUS: 36, PAID_LEAVE: 36, COMMISSION: 41, PRIMA: 42, VACATION: 42, VACATION_CASH: 42, SEVERANCE: 47, INTEREST: 47 }
const SAVINGS = { FUND: 56, AFC: 57, AVC: 58, RAIS: 55 }

export function checkYear(value) {
  const year = Number(value)
  if (!Number.isInteger(year) || year < 2024 || year > Number(today().slice(0, 4))) throw new Error('Elige el año')
  return year
}
export const totalIncome = (boxes) => INCOME.reduce((t, b) => t + (boxes[b] ?? 0), 0)

/** El promedio de los seis meses anteriores a la fecha en que se causaron las cesantías. */
function averageBefore(slips, day) {
  const from = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 6, 1)).toISOString().slice(0, 7)
  const inside = slips.filter((s) => s.month >= from && s.month <= day.slice(0, 7))
  const months = new Set(inside.filter((s) => ['REGULAR', 'FINAL'].includes(s.kind)).map((s) => s.month)).size
  const earned = inside.flatMap((s) => s.lines).filter((l) => l.side === 'EARN' && !['SEVERANCE', 'INTEREST'].includes(l.code)).reduce((t, l) => t + l.amount, 0)
  return months ? Math.round(earned / months) : 0
}

export async function yearFigures(db, year, employeeId) {
  const [people, records, payments] = await Promise.all([
    slipsByEmployee(db, { month: { gte: `${year - 1}-01`, lte: `${year + 1}-12` }, ...(employeeId ? { contract: { employeeId } } : {}) }),
    db.payrollIncomeRecord.findMany({ where: { year, ...(employeeId ? { employeeId } : {}) }, include: { employee: true } }),
    db.payrollPayment.findMany({ where: { kind: 'SEVERANCE', voidedAt: null }, select: { runId: true, date: true } })
  ])
  const consigned = new Map(payments.map((p) => [p.runId, dayOf(p.date)]))
  const contracts = await db.payrollContract.findMany({ where: { startDate: { lte: new Date(`${year}-12-31T00:00:00Z`) }, ...(employeeId ? { employeeId } : {}) }, include: { employee: true }, orderBy: { startDate: 'asc' } })
  const saved = new Map(records.map((r) => [r.employeeId, r]))
  const list = []
  for (const employee of new Map([...contracts.map((c) => c.employee), ...records.map((r) => r.employee)].map((e) => [e.id, e])).values()) {
    const slips = people.get(employee.id)?.slips ?? []
    const boxes = Object.fromEntries(Object.keys(BOXES).map((b) => [b, 0]))
    let unpaid = 0
    let severanceDay = null
    for (const s of slips) {
      const paidIn = (s.payment?.day ?? s.payDay).slice(0, 4) === String(year)
      if (paidIn && !s.payment && s.net > 0) unpaid++
      for (const l of s.lines) {
        if (l.side === 'FUND') {
          // Sin el pago registrado se toma el año en que hay que consignarlas.
          const day = consigned.get(s.runId) ?? `${Number(s.to.slice(0, 4)) + 1}-02-14`
          if (day.slice(0, 4) !== String(year)) continue
          boxes[49] += l.amount
          severanceDay = s.to
        } else if (paidIn && l.side === 'EARN') {
          boxes[EARNS[l.code] ?? 46] += l.amount
          if (l.code === 'SEVERANCE') severanceDay = s.to
        } else if (paidIn && l.side === 'DEDUCT') {
          const box = { HEALTH: 53, PENSION: 54, SOLIDARITY: 54, WITHHOLDING: 60, VOLUNTARY: SAVINGS[l.deduction?.destination ?? 'FUND'] }[l.code]
          if (box) boxes[box] += l.amount
        }
      }
    }
    if (severanceDay) boxes[59] = averageBefore(slips, severanceDay)
    const record = saved.get(employee.id)
    const before = record?.figures ?? {}
    for (const [box, value] of Object.entries(before)) boxes[box] = box === '59' ? num(value) : boxes[box] + num(value)
    for (const box of Object.keys(boxes)) boxes[box] = Math.max(0, Math.round(boxes[box] * 100) / 100)
    const mine = contracts.filter((c) => c.employeeId === employee.id && (c.status === 'ACTIVE' || !c.endDate || dayOf(c.endDate) >= `${year}-01-01`))
    const total = totalIncome(boxes)
    if (!total && !boxes[60] && !mine.length) continue
    const starts = mine.map((c) => dayOf(c.startDate))
    const ended = mine.length > 0 && mine.every((c) => c.status === 'ENDED')
    const end = ended ? mine.map((c) => dayOf(c.endDate)).sort().at(-1) : `${year}-12-31`
    // Lo que se le pagó en Bi360 empieza después: pudo recibir pagos antes en otro programa.
    const opening = mine.map((c) => dayOf(c.openingDate)).filter((d) => d && d > `${year}-01-01` && d.slice(0, 4) === String(year)).sort()[0] ?? null
    list.push({
      employee, boxes, total, before, unpaid, opening: opening && Object.keys(before).length === 0 ? opening : null, from: starts.length ? maxDay(starts.sort()[0], `${year}-01-01`) : `${year}-01-01`, to: maxDay(minDay(end, `${year}-12-31`), `${year}-01-01`),
      emailedAt: record?.emailedAt ?? null, emailedTo: record?.emailedTo ?? null
    })
  }
  return list.sort((a, b) => fullName(a.employee).localeCompare(fullName(b.employee), 'es'))
}

export async function listCertificates(db, value) {
  const year = checkYear(value)
  const rows = await yearFigures(db, year)
  return {
    year, ended: today() > `${year}-12-31`, boxes: Object.entries(BOXES).map(([box, name]) => ({ box: Number(box), name })),
    rows: rows.map((r) => ({ employeeId: r.employee.id, name: fullName(r.employee), document: r.employee.document, email: r.employee.email, boxes: r.boxes, total: r.total, before: r.before, unpaid: r.unpaid, opening: r.opening, emailedAt: r.emailedAt, emailedTo: r.emailedTo }))
  }
}

export async function saveBefore(db, employeeId, body, userId) {
  const year = checkYear(body.year)
  if (!(await db.payrollEmployee.findUnique({ where: { id: employeeId } }))) throw new Error('Empleado no encontrado')
  const figures = {}
  for (const [box, value] of Object.entries(body.figures ?? {})) {
    if (!BOXES[box]) throw new Error('Esa casilla no existe')
    const v = amount(value, `el valor de «${BOXES[box]}»`, { required: false })
    if (v) figures[box] = v
  }
  await db.payrollIncomeRecord.upsert({ where: { employeeId_year: { employeeId, year } }, create: { employeeId, year, figures, userId }, update: { figures, userId } })
  return { id: employeeId }
}

/** Los certificados listos para imprimir: de una persona o de todas las que recibieron pagos. */
export async function certificates(db, value, employeeId) {
  const year = checkYear(value)
  const [rows, company] = await Promise.all([yearFigures(db, year, employeeId), db.companyProfile.findFirst()])
  const paid = rows.filter((r) => r.total > 0)
  if (!paid.length) throw new Error(employeeId ? `No tiene pagos en ${year}` : `No hay pagos en ${year}`)
  if (!company?.nit) throw new Error('Falta el NIT de la empresa en Configuración')
  if (!company.municipalityCode) throw new Error('Falta el municipio de la empresa en Configuración')
  return { year, company, people: paid }
}

/* ───────────── Formato 2276 ───────────── */

const TEXT = (key, label) => ({ key, label, type: 'text' })
const MONEY = (key, label, box) => ({ key, label, type: 'money', box })
const COLUMNS = [
  TEXT('entity', 'Entidad informante'), TEXT('documentType', 'Tipo de documento'), TEXT('id', 'Número de identificación'), TEXT('lastName1', 'Primer apellido'), TEXT('lastName2', 'Segundo apellido'), TEXT('firstName', 'Primer nombre'), TEXT('otherNames', 'Otros nombres'),
  TEXT('address', 'Dirección'), TEXT('department', 'Código departamento'), TEXT('municipality', 'Código municipio'), TEXT('country', 'País'),
  MONEY('b36', 'Pagos por salarios', 36), MONEY('church', 'Emolumentos eclesiásticos'), MONEY('b37', 'Pagos con bonos, tarjetas o vales', 37), MONEY('b38', 'Exceso de alimentación mayor a 41 UVT', 38), MONEY('b39', 'Honorarios', 39), MONEY('b40', 'Servicios', 40),
  MONEY('b41', 'Comisiones', 41), MONEY('b42', 'Prestaciones sociales', 42), MONEY('b43', 'Viáticos', 43), MONEY('b44', 'Gastos de representación', 44), MONEY('b45', 'Trabajo asociado cooperativo', 45), MONEY('b51', 'Apoyos educativos con recursos públicos', 51), MONEY('b46', 'Otros pagos', 46),
  MONEY('b47', 'Cesantías e intereses pagados', 47), MONEY('b49', 'Cesantías consignadas al fondo', 49), MONEY('b48', 'Cesantías del régimen tradicional', 48), MONEY('b50', 'Pensiones', 50), MONEY('total', 'Total ingresos brutos', 'total'),
  MONEY('b53', 'Aportes obligatorios a salud', 53), MONEY('b54', 'Aportes obligatorios a pensión y solidaridad', 54), MONEY('b55', 'Aportes voluntarios al RAIS', 55), MONEY('b56', 'Aportes a pensiones voluntarias', 56), MONEY('b57', 'Aportes a cuentas AFC', 57), MONEY('b58', 'Aportes a cuentas AVC', 58),
  MONEY('b60', 'Retención en la fuente', 60), MONEY('vat', 'IVA mayor valor del costo'), MONEY('vatWithheld', 'Retención de IVA'), MONEY('food', 'Alimentación hasta 41 UVT'), MONEY('b59', 'Ingreso promedio de los últimos seis meses', 59),
  TEXT('dependentType', 'Tipo de documento del dependiente'), TEXT('dependentId', 'Número de documento del dependiente'), TEXT('trustId', 'Identificación del fideicomiso'), TEXT('partnerType', 'Tipo de documento del participante'), TEXT('partnerId', 'Identificación del participante')
]

export async function format2276(db, year) {
  const people = (await yearFigures(db, year)).filter((r) => r.total > 0 || r.boxes[60] > 0)
  // Desde el año gravable 2027 el formato lleva una columna más.
  const columns = year >= 2027 ? [...COLUMNS, MONEY('science', 'Pagos por labores científicas, tecnológicas o de innovación')] : COLUMNS
  const rows = people.map(({ employee: e, boxes, total }) => ({
    entity: '1', documentType: e.documentType, id: e.document, lastName1: e.lastName, lastName2: e.secondLastName ?? '', firstName: e.firstName, otherNames: e.otherNames ?? '',
    address: e.address ?? '', department: e.municipalityCode?.slice(0, 2) ?? '', municipality: e.municipalityCode?.slice(2) ?? '', country: '169', dependentType: '', dependentId: '', trustId: '', partnerType: '', partnerId: '',
    ...Object.fromEntries(columns.filter((c) => c.type === 'money').map((c) => [c.key, c.box === 'total' ? INCOME.reduce((t, b) => t + Math.round(boxes[b]), 0) : Math.round(boxes[c.box] ?? 0)]))
  }))
  return {
    code: '2276', version: year >= 2027 ? 5 : 4, name: 'Rentas de trabajo y pensiones', columns: columns.map(({ box, ...c }) => c), rows, totals: Object.fromEntries(columns.filter((c) => c.type === 'money').map((c) => [c.key, rows.reduce((t, r) => t + r[c.key], 0)])),
    missing: people.map(({ employee: e }) => ({ name: fullName(e), id: e.document, missing: [!e.address && 'dirección', !e.municipalityCode && 'municipio'].filter(Boolean), kind: 'employee', recordId: e.id })).filter((p) => p.missing.length),
    unpaid: people.reduce((t, p) => t + p.unpaid, 0), opening: people.filter((p) => p.opening).map((p) => fullName(p.employee))
  }
}

export const companyId = (company) => { const { number } = splitNit(company.nit); return { number, dv: String(company.dv || verificationDigit(number)) } }
