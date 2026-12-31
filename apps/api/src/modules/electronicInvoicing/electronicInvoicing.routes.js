import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { requireAnyModule } from '../../lib/subscription.js'
import * as service from './electronicInvoicing.service.js'

const router = Router()
router.use(auth, requireTenant, requireAnyModule('invoicing', 'pos', 'purchases', 'payroll'))

const handle = (action) => async (req, res) => {
  try {
    res.json({ ok: true, data: await action(req) })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}
const invoiceId = (req) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id)) throw new Error('Factura no encontrada')
  return id
}

router.get('/settings', hasPermission('company.manage'), handle((req) => service.getSettings(req.db)))
router.put('/settings', hasPermission('company.manage'), handle((req) => service.saveSettings(req.db, req.body, req.user.id)))

router.get('/invoices/:id', hasAnyPermission('invoice.read', 'receivable.read'), handle((req) => service.getInvoiceDocument(req.db, invoiceId(req))))
router.post('/invoices/:id/cufe', hasPermission('invoice.update'), handle((req) => service.registerCufe(req.db, invoiceId(req), req.body, req.user.id)))
router.delete('/invoices/:id/cufe', hasPermission('invoice.update'), handle((req) => service.removeCufe(req.db, invoiceId(req), req.body ?? {}, req.user.id)))

export default router
