import { Router } from 'express'
import * as controller from './invoice.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { audit } from '../../middlewares/audit.middleware.js'
import { runDueRecurringTemplates, runDueScheduledInvoices } from './invoiceScheduler.service.js'

const router = Router()

router.use(auth, requireTenant, requireModule("invoicing"))

router.post(
  '/',
  hasPermission('invoice.create'),
  audit({ action: 'CREATE', module: 'INVOICE' }),
  controller.create
)

router.post(
  '/bulk',
  hasPermission('invoice.create'),
  audit({ action: 'CREATE', module: 'INVOICE_BULK' }),
  controller.createBulk
)

router.post('/scheduler/run-now', hasPermission('invoice.create'), audit({ action: 'CREATE', module: 'INVOICE_SCHEDULER' }), async (req, res) => {
  try {
    const [recurring, scheduled] = await Promise.all([
      runDueRecurringTemplates(req.db),
      runDueScheduledInvoices(req.db)
    ])
    res.json({ ok: true, recurring, scheduled })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

router.put(
  '/:id',
  hasPermission('invoice.update'),
  audit({ action: 'UPDATE', module: 'INVOICE' }),
  controller.update
)

// Los vendedores que se pueden elegir en la factura: solo id y nombre, para no
// exigir permiso sobre los usuarios a quien factura.
router.get('/sellers', hasAnyPermission('invoice.create', 'invoice.update'), controller.sellers)

router.get('/', hasAnyPermission('invoice.read', 'document.manage'), controller.list)

router.get('/:id', hasAnyPermission('invoice.read', 'receivable.read', 'document.manage'), controller.getById)

router.patch(
  '/:prefix/:number/cancel',
  hasPermission('invoice.cancel'),
  audit({ action: 'VOID', module: 'INVOICE' }),
  controller.cancel
)

router.get('/:prefix/:number', hasPermission('invoice.read'), controller.getByNumber)

export default router
