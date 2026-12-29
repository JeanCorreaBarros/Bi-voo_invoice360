// Más de cuatro no caben al pie de la factura.
export const MAX_INVOICE_ACCOUNTS = 4

export async function listBankAccounts(db, { active } = {}) {
  return db.bankAccount.findMany({
    where: active === undefined ? {} : { active },
    orderBy: { bankName: 'asc' }
  })
}

const text = (value) => (value === undefined ? undefined : String(value ?? '').trim() || null)

// Solo los campos que vienen: Contabilidad y Configuración editan la misma
// cuenta desde pantallas distintas y ninguna puede borrar lo de la otra.
function accountData(body, { creating = false } = {}) {
  const data = {
    bankName: text(body.bankName),
    accountNumber: text(body.accountNumber),
    accountType: text(body.accountType),
    accountId: text(body.accountId),
    holderName: text(body.holderName),
    holderDocument: text(body.holderDocument),
    paymentKey: text(body.paymentKey),
    showOnInvoice: typeof body.showOnInvoice === 'boolean' ? body.showOnInvoice : undefined,
    active: typeof body.active === 'boolean' ? body.active : undefined
  }
  if (creating) data.accountType ??= 'AHORROS'
  if (creating ? !data.bankName || !data.accountNumber : data.bankName === null || data.accountNumber === null) {
    throw new Error('El banco y el número de cuenta son obligatorios')
  }
  if (data.accountType !== undefined && !['AHORROS', 'CORRIENTE', 'DEPOSITO'].includes(data.accountType)) {
    throw new Error('El tipo de cuenta no es válido')
  }
  return data
}

export async function createBankAccount(db, body) {
  return db.bankAccount.create({ data: accountData(body, { creating: true }) })
}

export async function updateBankAccount(db, id, body) {
  return db.bankAccount.update({ where: { id }, data: accountData(body) })
}

/** Cuentas que se imprimen en la factura para que el cliente sepa dónde pagar. */
export async function listInvoiceAccounts(db) {
  return db.bankAccount.findMany({
    where: { active: true, showOnInvoice: true },
    orderBy: { createdAt: 'asc' },
    take: MAX_INVOICE_ACCOUNTS
  })
}

export async function deactivateBankAccount(db, id) {
  return db.bankAccount.update({ where: { id }, data: { active: false } })
}

export async function activateBankAccount(db, id) {
  return db.bankAccount.update({ where: { id }, data: { active: true } })
}
