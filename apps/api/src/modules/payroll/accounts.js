import { createJournalEntryInTx, round2 } from '../accounting/journalEntry.service.js'

// Cuentas de la nómina. Las que falten en el plan de cuentas se crean la primera
// vez que se aprueba una liquidación; la empresa puede cambiar cualquiera.

// [clave, nombre, administración, ventas, producción]
const EXPENSES = [
  ['salaries', 'Sueldos', '510506', '520506', '720506'], ['overtime', 'Horas Extras y Recargos', '510515', '520515', '720515'],
  ['commissions', 'Comisiones', '510518', '520518', '720518'], ['sick', 'Incapacidades', '510524', '520524', '720524'],
  ['transport', 'Auxilio de Transporte', '510527', '520527', '720527'], ['bonus', 'Bonificaciones y Auxilios', '510548', '520548', '720548'],
  // 510530 es Cesantías en el plan oficial, pero aquí ya se usaba para horas extras.
  ['severance', 'Cesantías', '510531', '520530', '720530'], ['interest', 'Intereses sobre Cesantías', '510533', '520533', '720533'],
  ['prima', 'Prima de Servicios', '510536', '520536', '720536'], ['vacation', 'Vacaciones', '510539', '520539', '720539'],
  ['indemnity', 'Indemnizaciones Laborales', '510560', '520560', '720560'], ['risk', 'Aportes a Riesgos Laborales (ARL)', '510568', '520568', '720568'],
  ['health', 'Aportes a EPS de Nómina', '510569', '520569', '720569'], ['pension', 'Aportes a Fondos de Pensiones', '510570', '520570', '720570'],
  ['family', 'Aportes a Caja de Compensación', '510572', '520572', '720572'], ['icbf', 'Aportes al ICBF', '510575', '520575', '720575'], ['sena', 'Aportes al SENA', '510578', '520578', '720578']
]
const BALANCE = [
  ['wagesPayable', 'Salarios por Pagar', '250505'], ['severancePayable', 'Cesantías Consolidadas', '251005'], ['interestPayable', 'Intereses sobre Cesantías', '251505'],
  ['primaPayable', 'Prima de Servicios', '252005'], ['vacationPayable', 'Vacaciones Consolidadas', '253005'],
  ['healthPayable', 'Aportes a EPS por Pagar', '237005'], ['riskPayable', 'Aportes a ARL por Pagar', '237008'], ['familyPayable', 'Aportes a Caja, ICBF y SENA por Pagar', '237010'],
  ['pensionPayable', 'Aportes a Pensión y Fondo de Solidaridad por Pagar', '238030'], ['withholding', 'Retención en la Fuente por Salarios', '236505'],
  ['garnishments', 'Embargos Judiciales por Pagar', '237025'], ['payrollLoans', 'Libranzas por Pagar', '237030'], ['otherPayable', 'Otros Descuentos de Nómina por Pagar', '237095'],
  ['workerLoans', 'Cuentas por Cobrar a Trabajadores', '136505'], ['sickReceivable', 'Incapacidades por Cobrar a EPS y ARL', '138095'], ['adjustment', 'Intereses', '530515']
]
const AREA_INDEX = { ADMIN: 2, SALES: 3, PRODUCTION: 4 }
const AREA_NAMES = { ADMIN: 'administración', SALES: 'ventas', PRODUCTION: 'producción' }
const TYPES = { 1: ['ASSET', 'DEBIT'], 2: ['LIABILITY', 'CREDIT'], 5: ['EXPENSE', 'DEBIT'], 7: ['COST', 'DEBIT'] }

/** Todas las cuentas que usa la nómina: { key, name, group, code }. */
export const ACCOUNT_LIST = [
  ...BALANCE.map(([key, name, code]) => ({ key, name, group: 'Balance', code })),
  ...Object.keys(AREA_INDEX).flatMap((area) => EXPENSES.map((row) => ({ key: `${row[0]}.${area}`, name: row[1], group: `Gasto de ${AREA_NAMES[area]}`, code: row[AREA_INDEX[area]] })))
]
export const codeOfKey = (key) => byKey.get(key).code
const byKey = new Map(ACCOUNT_LIST.map((a) => [a.key, a]))

/** Id de la cuenta de cada clave pedida; crea las que falten. */
async function resolve(tx, keys, chosen) {
  const result = new Map()
  for (const key of keys) {
    const { code, name } = byKey.get(key)
    if (chosen[key]) { result.set(key, chosen[key]); continue }
    let account = await tx.account.findUnique({ where: { code } })
    if (!account) {
      const parent = await tx.account.findUnique({ where: { code: code.slice(0, 2) } })
      const [type, nature] = TYPES[code[0]]
      account = await tx.account.create({ data: { code, name, type, nature, level: 3, allowsEntries: true, parentId: parent?.id ?? null } })
    }
    result.set(key, account.id)
  }
  return result
}

export const EARN = {
  SALARY: 'salaries', PAID_LEAVE: 'salaries', SICK_OWN: 'sick', SICK: '=sickReceivable', VACATION: '=vacationPayable', VACATION_CASH: '=vacationPayable',
  COMMISSION: 'commissions', BONUS: 'bonus', BONUS_NS: 'bonus', TRANSPORT: 'transport', PRIMA: '=primaPayable', SEVERANCE: '=severancePayable', INTEREST: '=interestPayable', INDEMNITY: 'indemnity'
}
export const DEDUCT = {
  HEALTH: 'healthPayable', PENSION: 'pensionPayable', SOLIDARITY: 'pensionPayable', WITHHOLDING: 'withholding', LOAN: 'workerLoans',
  LIBRANZA: 'payrollLoans', EMBARGO: 'garnishments', VOLUNTARY: 'otherPayable', OTHER: 'otherPayable', DISCOUNT: 'otherPayable'
}
export const EMPLOYER = {
  HEALTH_ER: ['health', 'healthPayable'], PENSION_ER: ['pension', 'pensionPayable'], ARL: ['risk', 'riskPayable'],
  FAMILY: ['family', 'familyPayable'], ICBF: ['icbf', 'familyPayable'], SENA: ['sena', 'familyPayable']
}
export const PROVISION = { P_PRIMA: ['prima', 'primaPayable'], P_SEVERANCE: ['severance', 'severancePayable'], P_INTEREST: ['interest', 'interestPayable'], P_VACATION: ['vacation', 'vacationPayable'] }
/** La cuenta por pagar de cada descuento o aporte. */
export const payableKey = (code) => EMPLOYER[code]?.[1] ?? DEDUCT[code]

/**
 * Arma y guarda el comprobante. `moves`: [clave o { accountId }, valor (débito +, crédito −), centro de costo, detalle].
 * Se suman por cuenta: el valor de cada persona se ve en Nómina, no en Contabilidad.
 */
export async function postEntry(tx, { settings, moves, date, description, sourceId, userId, type = 'DIARIO' }) {
  const keys = [...new Set(moves.map(([key]) => key).filter((key) => typeof key === 'string'))]
  const ids = await resolve(tx, keys, settings.accounts)
  const totals = new Map()
  for (const [key, value, costCenterId, detail] of moves) {
    const accountId = typeof key === 'string' ? ids.get(key) : key.accountId
    const name = detail ?? byKey.get(key)?.name ?? null
    const id = `${accountId}|${costCenterId ?? ''}|${name}`
    const row = totals.get(id) ?? { accountId, costCenterId: costCenterId ?? null, description: name, value: 0 }
    row.value = round2(row.value + value)
    totals.set(id, row)
  }
  const lines = [...totals.values()].filter((l) => l.value !== 0)
    .map(({ value, ...l }) => ({ ...l, debit: value > 0 ? value : 0, credit: value < 0 ? -value : 0 })).sort((a, b) => b.debit - a.debit)
  if (!lines.length) return null
  return createJournalEntryInTx(tx, { type, date, description, source: 'PAYROLL', sourceId, createdBy: userId, lines })
}

/** Movimientos de una liquidación: gasto por área y centro de costo contra lo que se debe. */
export function runMoves(slips) {
  const moves = []
  for (const slip of slips) {
    const { area, costCenterId } = slip.contract
    const expense = (key, value) => moves.push([`${key}.${area}`, value, costCenterId])
    for (const line of slip.lines) {
      const value = Number(line.amount)
      if (!value) continue
      if (line.side === 'EARN') {
        const key = EARN[line.code] ?? 'overtime'
        if (key[0] === '=') moves.push([key.slice(1), value])
        else expense(key, value)
        moves.push(['wagesPayable', -value])
      } else if (line.side === 'DEDUCT') {
        moves.push(['wagesPayable', value], [DEDUCT[line.code], -value])
      } else if (line.side === 'EMPLOYER' || line.side === 'PROVISION') {
        const [cost, payable] = (line.side === 'EMPLOYER' ? EMPLOYER : PROVISION)[line.code]
        expense(cost, value)
        moves.push([payable, -value])
      }
    }
  }
  return moves
}

/** De dónde salió la plata: la caja, o la cuenta contable del banco. */
export async function moneyAccount(tx, method, bankAccountId) {
  const accounting = await tx.accountingSettings.findFirst()
  const bank = method !== 'CASH' && bankAccountId ? await tx.bankAccount.findUnique({ where: { id: bankAccountId } }) : null
  const accountId = method === 'CASH' ? accounting?.cashAccountId : bank?.accountId || accounting?.bankAccountId
  if (!accountId) throw new Error('Elige las cuentas de caja y bancos en Contabilidad → Configuración Contable')
  return accountId
}
