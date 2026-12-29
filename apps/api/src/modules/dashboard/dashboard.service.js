import { isOverdue, openInvoices } from '../invoices/accountsReceivable.service.js'

// Lo vendido: lo que debe el cliente más lo que retuvo.
const soldValue = (invoice) => Number(invoice.orderTotalAmountDue || 0) + Number(invoice.withheldAmount || 0)

export async function getDashboardInvoices(db) {
  const now = new Date()
  const month = { gte: new Date(now.getFullYear(), now.getMonth(), 1), lt: new Date(now.getFullYear(), now.getMonth() + 1, 1) }
  const valid = { status: { not: 'CANCELLED' } }

  const [open, paidInvoices, sales, collected, totalInvoices, totalPaid] = await Promise.all([
    openInvoices(db),
    db.invoice.findMany({ where: { ...valid, paidAt: { not: null } }, select: { orderDate: true, paidAt: true } }),
    // Los saldos iniciales son cartera, no ventas.
    db.invoice.aggregate({ _sum: { orderTotalAfterTax: true }, where: { ...valid, openingBalanceId: null, orderDate: month } }),
    db.payment.aggregate({ _sum: { amount: true }, where: { createdAt: month } }),
    db.invoice.count({ where: valid }),
    db.invoice.count({ where: { ...valid, paidAt: { not: null } } })
  ])

  const withDueDate = open.filter((i) => i.dueDate).sort((a, b) => a.dueDate - b.dueDate)
  const group = (items) => ({ total: items.reduce((sum, i) => sum + i.balance, 0), count: items.length, items: items.slice(0, 10) })

  const debts = new Map()
  for (const i of open) debts.set(i.orderReceiverName, (debts.get(i.orderReceiverName) ?? 0) + i.balance)

  const days = paidInvoices.reduce((sum, i) => sum + (i.paidAt - i.orderDate) / 86400000, 0)

  return {
    overdue: group(withDueDate.filter(isOverdue)),
    dueThisMonth: group(withDueDate.filter((i) => i.dueDate >= month.gte && i.dueDate < month.lt)),
    availableForPayment: group(withDueDate),
    averagePaymentDays: paidInvoices.length ? Math.round(days / paidInvoices.length) : 0,
    monthlySales: Number(sales._sum.orderTotalAfterTax || 0),
    monthlyCollected: Number(collected._sum.amount || 0),
    paidPercentage: totalInvoices ? Math.round((totalPaid / totalInvoices) * 100) : 0,
    topDebtors: [...debts].map(([customer, balance]) => ({ customer, balance })).sort((a, b) => b.balance - a.balance).slice(0, 5)
  }
}

export async function getMonthlySalesChart(db) {
  const now = new Date()

  const months = []

  // Generamos los últimos 12 meses
  for (let i = 11; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1)

    const start = new Date(date.getFullYear(), date.getMonth(), 1)
    const end = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59)

    months.push({
      label: start.toLocaleString('default', { month: 'short' }) + ' ' + start.getFullYear(),
      start,
      end
    })
  }

  const results = []

  for (const month of months) {
    const [sales, collected] = await Promise.all([
      db.invoice.aggregate({
        _sum: { orderTotalAfterTax: true },
        where: {
          openingBalanceId: null,
          status: { not: 'CANCELLED' },
          orderDate: {
            gte: month.start,
            lte: month.end
          }
        }
      }),

      db.invoice.aggregate({
        _sum: { orderTotalAfterTax: true },
        where: {
          status: 'PAID',
          paidAt: {
            gte: month.start,
            lte: month.end
          }
        }
      })
    ])

    results.push({
      month: month.label,
      sales: Number(sales._sum.orderTotalAfterTax || 0),
      collected: Number(collected._sum.orderTotalAfterTax || 0)
    })
  }

  return results
}


// -------------------------
// VENTAS DE HOY
// -------------------------
export async function getSalesToday(db) {

  const start = new Date()
  start.setHours(0,0,0,0)

  const end = new Date()
  end.setHours(23,59,59,999)

  const invoices = await db.invoice.findMany({
    where: {
      openingBalanceId: null,
      createdAt: {
        gte: start,
        lte: end
      },
      status: {
        not: "CANCELLED"
      }
    }
  })

  const total = invoices.reduce(
    (sum, i) => sum + soldValue(i),
    0
  )

  return {
    totalSales: total,
    invoices: invoices.length
  }

}

// -------------------------
// VENTAS DEL MES
// -------------------------
export async function getSalesMonth(db) {

  const now = new Date()

  const start = new Date(now.getFullYear(), now.getMonth(), 1)

  const invoices = await db.invoice.findMany({
    where: {
      openingBalanceId: null,
      createdAt: {
        gte: start
      },
      status: {
        not: "CANCELLED"
      }
    }
  })

  const total = invoices.reduce(
    (sum, i) => sum + soldValue(i),
    0
  )

  return {
    totalSales: total,
    invoices: invoices.length
  }

}

// -------------------------
// CARTERA TOTAL
// -------------------------
export async function getAccountsReceivable(db) {
  return { totalAccountsReceivable: (await openInvoices(db)).reduce((sum, i) => sum + i.balance, 0) }
}

// -------------------------
// PRODUCTOS MAS VENDIDOS
// -------------------------
export async function getTopProducts(db) {

  // InvoiceDetail no tiene companyId propio (hereda el scope de su factura),
  // así que se recorre a través de Invoice (que sí queda filtrado por tenant).
  const invoices = await db.invoice.findMany({
    where: { status: { not: "CANCELLED" } },
    include: {
      details: {
        include: { product: true }
      }
    }
  })

  const map = {}

  for (const invoice of invoices) {
    for (const item of invoice.details) {

      if (!item.product) continue

      if (!map[item.productId]) {

        map[item.productId] = {
          product: item.product.name,
          quantity: 0
        }

      }

      map[item.productId].quantity += Number(item.orderItemQuantity || 0)
    }
  }

  return Object.values(map)
    .sort((a,b)=> b.quantity - a.quantity)
    .slice(0,5)

}
// -------------------------
// CASH FLOW
// -------------------------
export async function getCashFlow(db) {

  const payments = await db.payment.findMany()

  const total = payments.reduce(
    (sum, p) => sum + Number(p.amount),
    0
  )

  return {
    totalIncome: total
  }

}

export async function getFullDashboard(db) {

  const todayStart = new Date()
  todayStart.setHours(0,0,0,0)

  const todayEnd = new Date()
  todayEnd.setHours(23,59,59,999)

  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  // =========================
  // FACTURAS
  // =========================

  const invoices = await db.invoice.findMany({
    where: {
      status: { not: "CANCELLED" }
    },
    include: {
      payments: true,
      details: {
        include: {
          product: true
        }
      }
    }
  })

  // =========================
  // VENTAS HOY
  // =========================

  const salesTodayInvoices = invoices.filter(i =>
    !i.openingBalanceId && i.createdAt >= todayStart && i.createdAt <= todayEnd
  )

  const salesToday = salesTodayInvoices.reduce(
    (sum,i)=> sum + soldValue(i),
    0
  )

  // =========================
  // VENTAS MES
  // =========================

  const salesMonthInvoices = invoices.filter(i =>
    !i.openingBalanceId && i.createdAt >= monthStart
  )

  const salesMonth = salesMonthInvoices.reduce(
    (sum,i)=> sum + soldValue(i),
    0
  )

  // =========================
  // CARTERA
  // =========================

  const open = await openInvoices(db)
  const accountsReceivable = open.reduce((sum, i) => sum + i.balance, 0)
  const overdueInvoices = open.filter(isOverdue).length

  // =========================
  // TOP PRODUCTOS
  // =========================

  const productMap = {}

  for(const inv of invoices){

    for(const item of inv.details){

      if(!item.productId) continue

      if(!productMap[item.productId]){

        productMap[item.productId] = {
          productId: item.productId,
          productName: item.product?.name || "Producto",
          quantity: 0
        }

      }

      productMap[item.productId].quantity += Number(item.orderItemQuantity || 0)

    }

  }

  const topProducts = Object.values(productMap)
    .sort((a,b)=> b.quantity - a.quantity)
    .slice(0,5)

  // =========================
  // CASH FLOW
  // =========================

  const payments = await db.payment.findMany()

  const cashFlow = payments.reduce(
    (sum,p)=> sum + Number(p.amount),
    0
  )

  return {

    salesToday,
    salesMonth,

    accountsReceivable,

    overdueInvoices,

    cashFlow,

    topProducts

  }

}
