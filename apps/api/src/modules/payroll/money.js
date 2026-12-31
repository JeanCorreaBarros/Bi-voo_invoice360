import { text, today } from './common.js'
import { parseDay } from './calendar.js'

const METHODS = ['CASH', 'TRANSFER', 'CARD', 'NEQUI', 'DAVIPLATA', 'OTHER']

/** Cómo y cuándo salió la plata. */
export async function readMoney(tx, { method, bankAccountId, reference, date }) {
  if (!METHODS.includes(method)) throw new Error('Elige el medio de pago')
  const day = parseDay(date || today(), 'La fecha del pago')
  if (day > today()) throw new Error('La fecha del pago no puede ser futura')
  const bank = method !== 'CASH' && bankAccountId ? await tx.bankAccount.findUnique({ where: { id: String(bankAccountId) } }) : null
  if (method !== 'CASH' && bankAccountId && !bank) throw new Error('Esa cuenta de banco ya no existe')
  return { day, method, bankAccountId: bank?.id ?? null, reference: text(reference, 120, 'La referencia') }
}
