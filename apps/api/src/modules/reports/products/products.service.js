import { endOfRange } from '../../../lib/dates.js'
import { round2 } from '../../accounting/journalEntry.service.js'

/**
 * Ventas, costo y utilidad por producto, sin IVA, sin facturas anuladas y
 * restando lo devuelto con notas crédito. El costo es el que tiene hoy el
 * producto: la factura no guarda el del día de la venta.
 */
export async function getProfitReport(db, { from, to }) {
  const invoices = await db.invoice.findMany({
    where: { status: { not: 'CANCELLED' }, openingBalanceId: null, orderDate: { gte: new Date(from), lte: endOfRange(to) } },
    select: {
      orderTotalDesc: true,
      details: { include: { product: { select: { id: true, name: true, sku: true, cost: true } } } },
      creditNotes: { select: { details: { select: { productId: true, quantity: true, price: true } } } }
    }
  })

  const rows = new Map()
  for (const invoice of invoices) {
    const lines = invoice.details.filter((d) => d.product)
    const netOf = (d) => Number(d.orderItemPrice) * Number(d.orderItemQuantity) - Number(d.orderItemDesc || 0)
    const gross = lines.reduce((sum, d) => sum + netOf(d), 0)
    // El descuento general de la factura se reparte entre sus productos.
    const share = gross > 0 ? 1 - Number(invoice.orderTotalDesc || 0) / gross : 1
    for (const d of lines) {
      const row = rows.get(d.product.id) ?? { product: d.product, quantity: 0, sales: 0 }
      row.quantity += Number(d.orderItemQuantity)
      row.sales += netOf(d) * share
      rows.set(d.product.id, row)
    }
    for (const d of invoice.creditNotes.flatMap((n) => n.details)) {
      const row = rows.get(d.productId)
      if (!row) continue
      row.quantity -= Number(d.quantity)
      row.sales -= Number(d.quantity) * Number(d.price)
    }
  }

  const products = [...rows.values()].map(({ product, quantity, sales }) => {
    const cost = Number(product.cost || 0) * quantity
    return {
      code: product.sku || '', name: product.name, quantity: round2(quantity), sales: round2(sales), cost: round2(cost),
      profit: round2(sales - cost), margin: sales > 0 ? round2(((sales - cost) / sales) * 100) : 0, withoutCost: !Number(product.cost)
    }
  }).filter((p) => p.quantity > 0 || p.sales > 0).sort((a, b) => b.profit - a.profit)

  const sum = (key) => round2(products.reduce((total, p) => total + p[key], 0))
  const [sales, cost] = [sum('sales'), sum('cost')]
  return { products, totals: { sales, cost, profit: round2(sales - cost), margin: sales > 0 ? round2(((sales - cost) / sales) * 100) : 0 } }
}
