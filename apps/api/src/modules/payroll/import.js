import ExcelJS from 'exceljs'
import { readForeignFile } from '../openingBalances/foreignFile.js'
import { headerLabels, matchColumns } from '../openingBalances/foreignMapping.js'
import { normalizeText } from '../openingBalances/sections.js'
import { convert, isBlank } from '../openingBalances/values.js'
import { AREAS, CONTRACT_TYPES, FREQUENCIES } from './concepts.js'
import { TX, loadBook, lockPayroll } from './common.js'
import { contractData, employeeData } from './employee.service.js'

// Empleados desde Excel o CSV: se revisa cada fila y solo se guarda si todas están bien.

const DOCUMENTS = { cc: '13', 'cedula de ciudadania': '13', cedula: '13', ce: '22', 'cedula de extranjeria': '22', ppt: '48', pep: '47', pasaporte: '41', pa: '41', ti: '12', 'tarjeta de identidad': '12' }
const YES = new Set(['si', 's', 'x', 'yes', 'true', '1'])
const reverse = (map) => Object.fromEntries(Object.entries(map).map(([code, name]) => [normalizeText(name), code]))
const TYPES = { ...reverse(CONTRACT_TYPES), indefinido: 'INDEFINITE', fijo: 'FIXED', obra: 'WORK', 'aprendiz etapa lectiva': 'STUDY', 'aprendiz lectiva': 'STUDY', 'aprendiz etapa productiva': 'PRACTICE', 'aprendiz productiva': 'PRACTICE' }
const AREA_CODES = { ...reverse(AREAS), administrativo: 'ADMIN', comercial: 'SALES', produccion: 'PRODUCTION', servicios: 'PRODUCTION', operativo: 'PRODUCTION' }
const FREQUENCY_CODES = reverse(FREQUENCIES)

const FIELDS = [
  ['documentType', 'Tipo de documento', 'text', 18, ['CC', 'CE', 'PPT', 'PEP', 'Pasaporte', 'TI'], ['tipo documento', 'tipo doc']],
  ['document', 'Documento', 'text', 16, null, ['numero documento', 'numero de documento', 'cedula', 'identificacion', 'nit']],
  ['names', 'Nombres', 'text', 24, null, ['nombre', 'primer nombre']],
  ['surnames', 'Apellidos', 'text', 24, null, ['apellido', 'primer apellido']],
  ['email', 'Correo', 'text', 28, null, ['correo electronico', 'email']],
  ['phone', 'Celular', 'text', 14, null, ['telefono', 'movil']],
  ['address', 'Dirección', 'text', 28, null, []],
  ['type', 'Tipo de contrato', 'text', 24, Object.values(CONTRACT_TYPES), ['contrato']],
  ['position', 'Cargo', 'text', 22, null, ['puesto']],
  ['startDate', 'Fecha de ingreso', 'date', 16, null, ['ingreso', 'fecha ingreso', 'fecha inicio']],
  ['endDate', 'Fecha en que termina', 'date', 18, null, ['fecha fin', 'fecha terminacion', 'vencimiento']],
  ['salary', 'Sueldo mensual', 'money', 16, null, ['sueldo', 'salario', 'salario basico', 'sueldo basico']],
  ['integral', 'Salario integral', 'text', 14, ['NO', 'SI'], ['integral']],
  ['frequency', 'Se paga', 'text', 14, Object.values(FREQUENCIES), ['frecuencia', 'periodo de pago']],
  ['area', 'Área', 'text', 22, Object.values(AREAS), ['departamento']],
  ['costCenter', 'Centro de costo', 'text', 16, null, ['centro costo', 'centro de costos']],
  ['eps', 'EPS', 'text', 20, null, ['salud']],
  ['pensionFund', 'Fondo de pensiones', 'text', 20, null, ['pension', 'fondo pension', 'afp']],
  ['severanceFund', 'Fondo de cesantías', 'text', 20, null, ['cesantias', 'fondo cesantias']],
  ['familyFund', 'Caja de compensación', 'text', 20, null, ['caja', 'ccf']],
  ['riskClass', 'Riesgo ARL (1 a 5)', 'money', 14, null, ['riesgo', 'arl', 'riesgo arl', 'clase de riesgo']],
  ['bankName', 'Banco', 'text', 18, null, []],
  ['bankAccountType', 'Tipo de cuenta', 'text', 14, ['Ahorros', 'Corriente'], ['tipo cuenta']],
  ['bankAccount', 'Número de cuenta', 'text', 20, null, ['cuenta', 'cuenta bancaria', 'numero cuenta']],
  ['openingDate', 'Se liquida en Bi360 desde', 'date', 20, null, []],
  ['openingVacationDays', 'Días de vacaciones que trae', 'money', 18, null, ['vacaciones pendientes', 'dias de vacaciones']],
  ['openingPrima', 'Prima acumulada', 'money', 16, null, []],
  ['openingSeverance', 'Cesantías acumuladas', 'money', 18, null, []],
  ['openingInterest', 'Intereses acumulados', 'money', 18, null, []],
  ['openingVacation', 'Vacaciones acumuladas (valor)', 'money', 20, null, []]
].map(([key, label, type, width, options, names]) => ({ key, label, type, width, options, names }))

export async function employeeTemplate() {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Empleados', { views: [{ state: 'frozen', ySplit: 1 }] })
  FIELDS.forEach((f, i) => {
    const column = sheet.getColumn(i + 1)
    column.width = f.width
    column.numFmt = f.type === 'money' ? '#,##0.##' : f.type === 'date' ? 'dd/mm/yyyy' : '@'
    const cell = sheet.getCell(1, i + 1)
    cell.value = f.label
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5EA8' } }
    if (f.options) sheet.dataValidations.add(`${column.letter}2:${column.letter}1000`, { type: 'list', allowBlank: true, formulae: [`"${f.options.join(',')}"`], showErrorMessage: true })
  })
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

const split = (value) => { const [first, ...rest] = String(value ?? '').trim().split(/\s+/); return [first, rest.join(' ')] }
const option = (map, value, label, fallback) => {
  if (isBlank(value)) return fallback
  const code = map[normalizeText(value)]
  if (!code) throw new Error(`${label}: «${value}» no es una opción`)
  return code
}

async function readRows(db, buffer) {
  const sheets = await readForeignFile(buffer)
  const names = Object.fromEntries(FIELDS.map((f) => [f.key, f.names]))
  let best = null
  for (const { rows } of sheets) {
    for (let r = 0; r < Math.min(20, rows.length); r++) {
      const { mapping, score } = matchColumns(FIELDS, names, headerLabels(rows, r).map(normalizeText))
      if ('document' in mapping && (!best || score > best.score)) best = { rows, header: r, mapping, score }
    }
  }
  if (!best) throw new Error('No encontramos la columna «Documento». Usa la plantilla')
  const missing = FIELDS.filter((f) => ['names', 'surnames', 'startDate', 'salary', 'position'].includes(f.key) && !(f.key in best.mapping))
  if (missing.length) throw new Error(`Faltan estas columnas: ${missing.map((f) => f.label).join(', ')}`)

  const [book, centers, existing] = await Promise.all([loadBook(db), db.costCenter.findMany(), db.payrollEmployee.findMany({ select: { document: true } })])
  const seen = new Set(existing.map((e) => e.document))
  const items = []
  for (let i = best.header + 1; i < best.rows.length; i++) {
    const cells = best.rows[i]
    if (Object.values(best.mapping).every((c) => isBlank(cells[c]))) continue
    if (items.length >= 1000) throw new Error('Sube hasta 1.000 empleados por archivo')
    const raw = {}
    const item = { line: i + 1, name: '', document: '', errors: [] }
    for (const f of FIELDS) {
      if (!(f.key in best.mapping)) continue
      try { raw[f.key] = convert(f, cells[best.mapping[f.key]]) } catch (error) { item.errors.push(`${f.label}: ${error.message}`) }
    }
    item.name = [raw.names, raw.surnames].filter(Boolean).join(' ')
    item.document = raw.document ?? ''
    try {
      const [firstName, otherNames] = split(raw.names)
      const [lastName, secondLastName] = split(raw.surnames)
      item.person = employeeData({ ...raw, firstName, otherNames, lastName, secondLastName, documentType: option(DOCUMENTS, raw.documentType, 'Tipo de documento', '13'), bankAccountType: raw.bankAccount ? option({ ahorros: 'AHORROS', ahorro: 'AHORROS', corriente: 'CORRIENTE' }, raw.bankAccountType, 'Tipo de cuenta', 'AHORROS') : null })
      const center = raw.costCenter && centers.find((c) => [normalizeText(c.code), normalizeText(c.name)].includes(normalizeText(raw.costCenter)))
      if (raw.costCenter && !center) throw new Error(`El centro de costo «${raw.costCenter}» no existe`)
      item.contract = await contractData(db, {
        ...raw, type: option(TYPES, raw.type, 'Tipo de contrato', 'INDEFINITE'), integral: YES.has(normalizeText(raw.integral ?? '')), costCenterId: center?.id,
        frequency: option(FREQUENCY_CODES, raw.frequency, 'Se paga', 'BIWEEKLY'), area: option(AREA_CODES, raw.area, 'Área', 'ADMIN'), riskClass: raw.riskClass ?? 1
      }, book)
      if (seen.has(item.person.document)) throw new Error('Ya hay un empleado con ese documento')
      seen.add(item.person.document)
    } catch (error) {
      if (error.code) throw error
      if (!item.errors.length) item.errors.push(error.message)
    }
    items.push(item)
  }
  if (!items.length) throw new Error('El archivo no tiene empleados')
  return items
}

export async function reviewEmployees(db, buffer) {
  const items = await readRows(db, buffer)
  return { total: items.length, wrong: items.filter((i) => i.errors.length).length, items: items.map(({ line, name, document, errors, contract }) => ({ line, name, document, errors, salary: contract?.salary ?? null, position: contract?.position ?? null })) }
}

export async function importEmployees(db, buffer, userId) {
  return db.$transaction(async (tx) => {
    await lockPayroll(tx)
    const items = await readRows(tx, buffer)
    if (items.some((i) => i.errors.length)) throw new Error('El archivo todavía tiene errores: corrígelo y vuelve a subirlo')
    for (const { person, contract: { salary, ...contract } } of items) {
      await tx.payrollEmployee.create({ data: { ...person, contracts: { create: { ...contract, salaries: { create: { validFrom: contract.startDate, amount: salary, userId } } } } } })
    }
    return { id: 'archivo', count: items.length }
  }, { ...TX, timeout: 120000 })
}
