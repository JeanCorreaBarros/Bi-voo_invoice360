import { paidOf, payableOf } from './balance.js'
import { payInTx } from './payable.service.js'

/** Pago de una sola compra o gasto. */
export async function createPurchasePayment(db, data, userId) {
  const { payments } = await db.$transaction((tx) => payInTx(tx, { ...data, items: [{ type: 'PURCHASE', id: Number(data.purchaseId) || 0, amount: data.amount }] }, userId))
  return payments[0]
}

export async function listPurchasePayments(db, purchaseId) {
  return db.purchasePayment.findMany({
    where: { purchaseId: Number(purchaseId) },
    orderBy: { createdAt: 'desc' }
  })
}

export async function getPurchaseBalance(db, purchaseId) {
  const purchase = await db.purchase.findUnique({
    where: { id: Number(purchaseId) },
    include: { payments: true }
  })
  if (!purchase) throw new Error('Compra no existe')

  const paid = paidOf(purchase.payments)
  return { total: Number(purchase.total), withheld: Number(purchase.withheld), credited: Number(purchase.credited), paid, balance: Math.round((payableOf(purchase) - paid) * 100) / 100 }
}
