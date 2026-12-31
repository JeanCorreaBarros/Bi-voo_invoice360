import ExcelJS from 'exceljs'
import { CONTRIBUTIONS } from './concepts.js'

const MONEY = '#,##0.00'
const SIDES = { EARN: 'Lo que gana', DEDUCT: 'Descuentos', EMPLOYER: 'Aportes de la empresa', PROVISION: 'Prestaciones que se acumulan', FUND: 'Para consignar en el fondo' }
const SHORT = { EMBARGO: 'Embargos', LIBRANZA: 'Libranzas', VOLUNTARY: 'Pensión voluntaria o AFC', LOAN: 'Préstamos', OTHER: 'Otros descuentos fijos', DISCOUNT: 'Otros descuentos', COMMISSION: 'Comisiones', BONUS: 'Bonificación que es salario', BONUS_NS: 'Bonificación o auxilio que no es salario', SICK: 'Incapacidades a cargo de EPS o ARL', SICK_OWN: 'Incapacidades a cargo de la empresa', SALARY: 'Sueldo', WITHHOLDING: 'Retención en la fuente' }
const bold = (sheet) => { sheet.getRow(1).font = { bold: true }; sheet.views = [{ state: 'frozen', ySplit: 1, xSplit: 1 }]; return sheet }

/** Toda la liquidación: una fila por persona y, en otra hoja, renglón por renglón. */
export function runWorkbook(run) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Por empleado')
  const used = new Map()
  for (const side of Object.keys(SIDES)) for (const s of run.slips) for (const l of s.lines) if (l.side === side && l.amount) used.set(l.code, SHORT[l.code] ?? l.name)
  sheet.columns = [
    { header: 'Empleado', key: 'name', width: 34 }, { header: 'Documento', key: 'document', width: 16 }, { header: 'Cargo', key: 'position', width: 22 }, { header: 'Días', key: 'days', width: 8 },
    ...[...used].map(([key, header]) => ({ header, key, width: 20, style: { numFmt: MONEY } })),
    ...[['Total ganado', 'earned'], ['Total descontado', 'deducted'], ['Total que recibe', 'net'], ['Aportes de la empresa', 'employer'], ['Prestaciones', 'provision']].map(([header, key]) => ({ header, key, width: 20, style: { numFmt: MONEY } }))
  ]
  const total = { name: 'Total' }
  for (const s of run.slips) {
    const row = { name: s.person.name, document: s.person.document, position: s.person.position, days: s.days }
    for (const l of s.lines) if (l.amount) row[l.code] = (row[l.code] ?? 0) + l.amount
    for (const key of ['earned', 'deducted', 'net', 'employer', 'provision']) row[key] = s[key]
    sheet.addRow(row)
    for (const [key, value] of Object.entries(row)) if (typeof value === 'number' && key !== 'days') total[key] = (total[key] ?? 0) + value
  }
  sheet.addRow(total).font = { bold: true }
  const detail = workbook.addWorksheet('Detalle')
  detail.columns = [
    { header: 'Empleado', key: 'name', width: 34 }, { header: 'Documento', key: 'document', width: 16 }, { header: 'Grupo', key: 'side', width: 28 }, { header: 'Concepto', key: 'concept', width: 44 },
    { header: 'Cantidad', key: 'quantity', width: 11 }, { header: 'Unidad', key: 'unit', width: 10 }, { header: 'Base', key: 'base', width: 16, style: { numFmt: MONEY } }, { header: 'Porcentaje', key: 'percent', width: 12 }, { header: 'Valor', key: 'amount', width: 18, style: { numFmt: MONEY } }
  ]
  for (const s of run.slips) for (const l of s.lines) detail.addRow({ name: s.person.name, document: s.person.document, side: SIDES[l.side], concept: l.name, quantity: l.quantity, unit: l.unit === 'HOUR' ? 'Horas' : l.unit === 'DAY' ? 'Días' : '', base: l.base, percent: l.percent, amount: l.amount })
  bold(sheet); bold(detail)
  return workbook
}

const DOCUMENTS = { 12: 'TI', 13: 'CC', 22: 'CE', 41: 'Pasaporte', 47: 'PEP', 48: 'PPT' }
/** La lista para copiar en el portal del banco: solo lo que falta por pagar. */
export function bankWorkbook(run) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Pagos')
  sheet.columns = [
    { header: 'Empleado', key: 'name', width: 34 }, { header: 'Tipo de documento', key: 'type', width: 18 }, { header: 'Documento', key: 'document', width: 16, style: { numFmt: '@' } }, { header: 'Banco', key: 'bank', width: 22 },
    { header: 'Tipo de cuenta', key: 'kind', width: 15 }, { header: 'Número de cuenta', key: 'account', width: 22, style: { numFmt: '@' } }, { header: 'Valor', key: 'amount', width: 18, style: { numFmt: MONEY } }, { header: 'Detalle', key: 'detail', width: 40 }
  ]
  const pending = run.slips.filter((s) => !s.paymentId && s.net > 0)
  if (!pending.length) throw new Error('No hay pagos pendientes en esta liquidación')
  for (const { person: p, net } of pending) sheet.addRow({ name: p.name, type: DOCUMENTS[p.documentType] ?? '', document: p.document, bank: p.bankName ?? '', kind: p.bankAccountType === 'CORRIENTE' ? 'Corriente' : p.bankAccountType ? 'Ahorros' : '', account: p.bankAccount ?? 'Sin cuenta', amount: net, detail: run.name })
  sheet.addRow({ name: 'Total', amount: pending.reduce((t, s) => t + s.net, 0) }).font = { bold: true }
  bold(sheet)
  return workbook
}

/** Aportes de un mes por persona, para llenar la planilla. */
export function contributionWorkbook(report) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(`Aportes ${report.label.replace('/', '-')}`)
  const names = { HEALTH: 'Salud del trabajador', PENSION: 'Pensión del trabajador', SOLIDARITY: CONTRIBUTIONS.SOLIDARITY, HEALTH_ER: 'Salud de la empresa', PENSION_ER: 'Pensión de la empresa', ARL: CONTRIBUTIONS.ARL, FAMILY: CONTRIBUTIONS.FAMILY, ICBF: 'ICBF', SENA: 'SENA' }
  sheet.columns = [
    { header: 'Empleado', key: 'name', width: 34 }, { header: 'Tipo de documento', key: 'type', width: 18 }, { header: 'Documento', key: 'document', width: 16 }, { header: 'EPS', key: 'eps', width: 18 }, { header: 'Fondo de pensiones', key: 'pensionFund', width: 18 }, { header: 'Caja', key: 'familyFund', width: 18 },
    { header: 'Riesgo ARL', key: 'riskClass', width: 11 }, { header: 'Días cotizados', key: 'days', width: 14 }, { header: 'Días no remunerados', key: 'unpaidDays', width: 18 }, { header: 'Ingreso base (IBC)', key: 'ibc', width: 18, style: { numFmt: MONEY } },
    ...Object.entries(names).map(([key, header]) => ({ header, key, width: 20, style: { numFmt: MONEY } })), { header: 'Total', key: 'total', width: 18, style: { numFmt: MONEY } }
  ]
  const total = { name: `Total ${report.label}`, total: 0 }
  for (const { codes, ...p } of report.people) {
    sheet.addRow({ ...p, type: DOCUMENTS[p.documentType] ?? '', ...codes })
    for (const [key, value] of Object.entries({ ...codes, total: p.total })) total[key] = (total[key] ?? 0) + value
  }
  sheet.addRow(total).font = { bold: true }
  bold(sheet)
  return workbook
}
