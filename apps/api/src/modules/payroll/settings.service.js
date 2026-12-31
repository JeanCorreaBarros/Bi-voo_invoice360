import { ACCOUNT_LIST } from './accounts.js'
import { amount, isExonerated, loadBook, loadSettings, num, pick, today } from './common.js'
import { dayOf, parseDay, toDate } from './calendar.js'
import { TABLES, VALUES } from './rules.js'

// Ajustes de la nómina: valores de ley, exoneración de aportes y cuentas contables.

export async function getSettings(db, withAccounting) {
  const [settings, book, own, accounts] = await Promise.all([
    loadSettings(db), loadBook(db), db.payrollRule.findMany(),
    withAccounting ? db.account.findMany({ where: { allowsEntries: true, active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }) : []
  ])
  const idByCode = new Map(accounts.map((a) => [a.code, a.id]))
  return {
    ...settings, exonerated: await isExonerated(db, settings, today()), withAccounting, accounts: undefined,
    values: VALUES.map(([key, name, unit]) => ({
      key, name, unit, current: book.at(today())[key],
      history: book.history(key).map(([day, value]) => { const mine = own.find((r) => r.key === key && dayOf(r.validFrom) === day); return { day, value, ownId: mine?.id ?? null } }).reverse()
    })),
    tables: Object.fromEntries(Object.entries(TABLES).map(([key, list]) => [key, list.map(([day, rows]) => ({ day, rows: rows.map((r) => r.map((v) => (v === Infinity ? null : v))) })).reverse()])),
    accountList: accounts, chosen: ACCOUNT_LIST.map((a) => ({ ...a, accountId: settings.accounts[a.key] ?? null, usesId: settings.accounts[a.key] ?? idByCode.get(a.code) ?? null }))
  }
}

export async function saveSettings(db, body, withAccounting) {
  const current = await loadSettings(db)
  const data = {
    exoneration: pick(body.exoneration ?? current.exoneration, { AUTO: 1, YES: 1, NO: 1 }, 'Elige si la empresa está exonerada'),
    saturdayWorkday: Boolean(body.saturdayWorkday ?? current.saturdayWorkday), pensionOnUnpaid: Boolean(body.pensionOnUnpaid ?? current.pensionOnUnpaid), postEntries: Boolean(body.postEntries ?? current.postEntries)
  }
  if (body.accounts) {
    const known = new Set(ACCOUNT_LIST.map((a) => a.key))
    const chosen = Object.entries(body.accounts).filter(([key, id]) => known.has(key) && id).map(([key, id]) => [key, String(id)])
    const valid = await db.account.count({ where: { id: { in: [...new Set(chosen.map(([, id]) => id))] }, allowsEntries: true, active: true } })
    if (valid !== new Set(chosen.map(([, id]) => id)).size) throw new Error('Una de las cuentas ya no recibe movimientos: elige otra')
    data.accounts = Object.fromEntries(chosen)
  }
  await db.payrollSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })
  return getSettings(db, withAccounting)
}

export async function saveRule(db, body, userId) {
  const rule = VALUES.find(([key]) => key === body.key)
  if (!rule) throw new Error('Ese valor no existe')
  const day = parseDay(body.day, 'La fecha desde la que rige')
  if (day < '2025-01-01') throw new Error('Bi360 liquida nóminas desde enero de 2025')
  const value = Number(body.value)
  if (body.value === '' || !Number.isFinite(value) || value < 0 || (rule[2] === 'PERCENT' && value > 200) || value > 1e9) throw new Error('Revisa el valor')
  if (['minWage', 'uvt', 'weeklyHours'].includes(rule[0])) amount(value, 'el valor', { min: 1 })
  await db.payrollRule.upsert({ where: { key_validFrom: { key: body.key, validFrom: toDate(day) } }, create: { key: body.key, validFrom: toDate(day), value, userId }, update: { value, userId } })
  return { id: body.key, value: num(value) }
}
export async function removeRule(db, id) {
  await db.payrollRule.deleteMany({ where: { id } })
  return { id }
}
