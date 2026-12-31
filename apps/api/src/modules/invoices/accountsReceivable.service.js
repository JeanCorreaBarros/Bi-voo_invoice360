import { toBusinessDay } from '../../lib/dates.js'
import { round2 } from '../accounting/journalEntry.service.js'

/** Facturas a las que todavía les falta plata por recibir, con su saldo. */
export async function openInvoices(db, where = {}) {
  const invoices = await db.invoice.findMany({
    where: { status: { not: 'CANCELLED' }, ...where },
    include: { payments: true },
    orderBy: { id: 'desc' }
  })
  return invoices.map((invoice) => {
    const paid = round2(invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0))
    return { ...invoice, paid, balance: round2(Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax) - paid) }
  }).filter((invoice) => invoice.balance > 0)
}

/** Vencida: el plazo terminó antes de hoy. La que vence hoy aún está a tiempo. */
export const isOverdue = (invoice) => Boolean(invoice.dueDate) && toBusinessDay(invoice.dueDate) < toBusinessDay()

export async function getAccountsReceivable(db) {
  return (await openInvoices(db)).map((invoice) => ({
    invoiceId: invoice.id,
    orderPrefix: invoice.orderPrefix,
    orderId: invoice.orderId,
    customer: invoice.orderReceiverName,
    total: invoice.orderTotalAmountDue,
    paid: invoice.paid,
    balance: invoice.balance
  }))
}

export async function getOverdueInvoices(db) {
  return (await openInvoices(db)).filter(isOverdue).sort((a, b) => a.dueDate - b.dueDate)
}

export async function getAccountsReceivableByCustomer(db) {
  const totals = new Map()
  for (const { orderReceiverName: customer, balance } of await openInvoices(db)) {
    totals.set(customer, round2((totals.get(customer) ?? 0) + balance))
  }
  return [...totals].map(([customer, balance]) => ({ customer, balance }))
}
