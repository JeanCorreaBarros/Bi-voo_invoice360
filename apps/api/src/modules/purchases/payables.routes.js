import { Router } from 'express'
import { requireModule } from '../../lib/subscription.js'
import { audit } from '../../middlewares/audit.middleware.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { formatDate, formatMoney } from '../invoice-pdf/templates/shared.js'
import { parseEmail, sendDocumentEmail } from '../email/email.service.js'
import { renderDocumentPDF } from '../salesDocuments/salesDocument.pdf.js'
import * as expenses from './expense.service.js'
import * as orders from './purchaseOrder.service.js'
import * as payables from './payable.service.js'
import { generatePurchasesExcel } from './purchase.excel.js'
import * as returns from './purchaseReturn.service.js'

// Gastos, cuentas por pagar, devoluciones a proveedores y órdenes de compra.

const READ = hasAnyPermission('purchase.read', 'accounting.entry.read')
const MANAGE = hasPermission('purchase.manage')
const PAY = hasPermission('accounting.entry.manage')

// Los errores de la base no se le muestran a la persona.
const run = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    const internal = error.code || error.name?.startsWith('Prisma') || error instanceof TypeError
    if (internal) console.error('[compras y gastos]', error)
    res.status(400).json({ ok: false, message: internal ? 'No se pudo completar la operación' : error.message })
  }
}
const send = (action, status = 200) => run(async (req, res) => {
  const data = await action(req)
  res.status(status).json({ ok: true, data, entity: data?.id ? data : { id: data?.batchId ?? req.params.id, ...data } })
})
const id = (req) => Number(req.params.id)
const router = () => { const r = Router(); r.use(auth, requireTenant, requireModule('purchases')); return r }

export const expenseRoutes = router()
expenseRoutes.get('/', READ, run(async (req, res) => res.json({ ok: true, ...await expenses.listExpenses(req.db, req.query) })))
expenseRoutes.get('/options', READ, run(async (req, res) => res.json({ ok: true, data: await expenses.expenseOptions(req.db, req.companyModules) })))
expenseRoutes.get('/export/excel', hasAnyPermission('purchase.read', 'report.read'), run(async (req, res) => {
  const { data } = await expenses.listExpenses(req.db, { ...req.query, page: 1, limit: 2000 })
  await generatePurchasesExcel(res, data, { expenses: true })
}))
expenseRoutes.get('/recurring', READ, run(async (req, res) => res.json({ ok: true, data: await expenses.listRecurring(req.db) })))
expenseRoutes.post('/recurring', MANAGE, audit({ action: 'CREATE', module: 'RECURRING_EXPENSE' }), send((req) => expenses.saveRecurring(req.db, null, req.body ?? {}, req.user.id), 201))
expenseRoutes.put('/recurring/:id', MANAGE, audit({ action: 'UPDATE', module: 'RECURRING_EXPENSE' }), send((req) => expenses.saveRecurring(req.db, id(req), req.body ?? {}, req.user.id)))
expenseRoutes.patch('/recurring/:id/toggle', MANAGE, audit({ action: 'UPDATE', module: 'RECURRING_EXPENSE' }), send((req) => expenses.toggleRecurring(req.db, id(req))))
expenseRoutes.patch('/recurring/:id/skip', MANAGE, audit({ action: 'UPDATE', module: 'RECURRING_EXPENSE' }), send((req) => expenses.skipRecurring(req.db, id(req))))
expenseRoutes.delete('/recurring/:id', MANAGE, audit({ action: 'DELETE', module: 'RECURRING_EXPENSE' }), send((req) => expenses.removeRecurring(req.db, id(req))))
expenseRoutes.post('/', MANAGE, audit({ action: 'CREATE', module: 'EXPENSE' }), send((req) => {
  // Registrar la factura es una cosa y sacar la plata otra.
  if (req.body?.payment && !req.user.permissions?.includes('accounting.entry.manage')) throw new Error('Tu usuario no puede registrar pagos: guárdala sin pagar y queda en Cuentas por pagar')
  return expenses.createExpense(req.db, req.body ?? {}, req.user.id)
}, 201))
expenseRoutes.put('/:id', MANAGE, audit({ action: 'UPDATE', module: 'EXPENSE' }), send((req) => expenses.updateExpense(req.db, id(req), req.body ?? {}, req.user.id)))
expenseRoutes.patch('/:id/cancel', MANAGE, audit({ action: 'CANCEL', module: 'EXPENSE' }), send((req) => expenses.cancelExpense(req.db, id(req))))

export const payableRoutes = router()
payableRoutes.get('/', READ, run(async (req, res) => res.json({ ok: true, data: await payables.listPayables(req.db, req.query) })))
payableRoutes.post('/pay', PAY, audit({ action: 'CREATE', module: 'PURCHASE_PAYMENT' }), send((req) => payables.pay(req.db, req.body ?? {}, req.user.id), 201))
payableRoutes.post('/credit', PAY, audit({ action: 'CREATE', module: 'PURCHASE_CREDIT' }), send((req) => payables.applyCredit(req.db, req.body ?? {}, req.user.id), 201))
payableRoutes.post('/refund', PAY, audit({ action: 'CREATE', module: 'PURCHASE_REFUND' }), send((req) => payables.refund(req.db, req.body ?? {}, req.user.id), 201))
payableRoutes.patch('/payments/:id/void', PAY, audit({ action: 'CANCEL', module: 'PURCHASE_PAYMENT' }), send((req) => payables.voidPayment(req.db, req.params.id, req.user.id)))

export const returnRoutes = router()
returnRoutes.get('/purchases/:id', READ, run(async (req, res) => res.json({ ok: true, data: await returns.returnDraft(req.db, id(req)) })))
returnRoutes.post('/purchases/:id', MANAGE, audit({ action: 'CREATE', module: 'PURCHASE_RETURN' }), send((req) => returns.createReturn(req.db, id(req), req.body ?? {}, req.user.id), 201))
returnRoutes.patch('/:id/cancel', MANAGE, audit({ action: 'CANCEL', module: 'PURCHASE_RETURN' }), send((req) => returns.cancelReturn(req.db, id(req), req.user.id)))

export const orderRoutes = router()
orderRoutes.get('/', READ, run(async (req, res) => res.json({ ok: true, data: await orders.listOrders(req.db, req.query) })))
orderRoutes.get('/:id', READ, run(async (req, res) => res.json({ ok: true, data: await orders.getOrder(req.db, id(req)) })))
orderRoutes.post('/', MANAGE, audit({ action: 'CREATE', module: 'PURCHASE_ORDER' }), send((req) => orders.createOrder(req.db, req.body ?? {}, req.user.id), 201))
orderRoutes.put('/:id', MANAGE, audit({ action: 'UPDATE', module: 'PURCHASE_ORDER' }), send((req) => orders.updateOrder(req.db, id(req), req.body ?? {})))
orderRoutes.patch('/:id/status', MANAGE, audit({ action: 'UPDATE', module: 'PURCHASE_ORDER' }), send((req) => orders.setOrderStatus(req.db, id(req), req.body?.status)))

async function pdfOf(req) {
  const order = await orders.getOrder(req.db, id(req))
  const company = await req.db.companyProfile.findFirst()
  const facts = order.expectedDate ? [`Entrega: ${formatDate(order.expectedDate)}`] : []
  return { order, company, pdf: await renderDocumentPDF(orders.printable(order), company, [], { title: 'Orden de compra', partyTitle: 'Proveedor', facts, footnote: 'Este documento es un pedido, no una factura.' }) }
}
orderRoutes.get('/:id/pdf', READ, run(async (req, res) => {
  const { order, pdf } = await pdfOf(req)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename=${order.code}.pdf`)
  res.send(pdf)
}))
orderRoutes.post('/:id/email', MANAGE, run(async (req, res) => {
  const to = parseEmail(req.body?.email)
  const { order, company, pdf } = await pdfOf(req)
  if (order.status === 'CANCELLED') throw new Error('La orden está anulada')
  await sendDocumentEmail(req.db, {
    to, company, subject: `Orden de compra ${order.code}`, attachments: [{ filename: `${order.code}.pdf`, content: pdf }],
    lines: [`Hola, ${order.supplierName}.`, `Te enviamos la orden de compra ${order.code} del ${formatDate(order.date)} por $${formatMoney(order.total)}.`, ...(order.expectedDate ? [`Fecha de entrega: ${formatDate(order.expectedDate)}.`] : [])]
  })
  await req.db.purchaseOrder.update({ where: { id: order.id }, data: { emailedAt: new Date(), emailedTo: to } })
  res.json({ ok: true, message: `Orden enviada a ${to}` })
}))
