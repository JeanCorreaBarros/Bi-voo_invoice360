import { round2 } from '../accounting/journalEntry.service.js'

// Lo que se le debe al proveedor. Un pago anulado se conserva, pero no cuenta.
export const LIVE = { voidedAt: null }

/** Pagos menos dinero devuelto y saldo a favor usado en otras facturas. `until` corta por fecha. */
export const paidOf = (payments, until = () => true) =>
  round2(payments.filter((p) => !p.voidedAt && until(p.createdAt)).reduce((sum, p) => sum + Number(p.amount), 0))

/** Lo que hay que pagar por una compra o gasto: sin lo retenido ni lo devuelto. */
export const payableOf = (purchase) => round2(Number(purchase.total) - Number(purchase.withheld) - Number(purchase.credited))

/** Lo que hay que pagar por un documento soporte a crédito. `adjustments` son las notas activas. */
export const supportPayableOf = (doc) =>
  round2(doc.total - doc.withheld - doc.adjustments.reduce((sum, a) => sum + a.total - a.retefuente - a.reteica - a.reteiva, 0))
