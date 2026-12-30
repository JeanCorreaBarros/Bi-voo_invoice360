import { Router } from 'express'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import * as controller from './recurringTemplate.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { audit } from '../../middlewares/audit.middleware.js'

const router = Router()

router.use(auth, requireTenant, requireModule("invoicing"), hasPermission("invoice.create"))

router.post('/', audit({ action: 'CREATE', module: 'RECURRING_INVOICE_TEMPLATE' }), controller.create)
router.get('/', controller.list)
router.get('/:id', controller.getById)
router.put('/:id', audit({ action: 'UPDATE', module: 'RECURRING_INVOICE_TEMPLATE' }), controller.update)
router.patch('/:id/deactivate', audit({ action: 'UPDATE', module: 'RECURRING_INVOICE_TEMPLATE' }), controller.deactivate)
router.patch('/:id/activate', audit({ action: 'UPDATE', module: 'RECURRING_INVOICE_TEMPLATE' }), controller.activate)
router.post('/:id/run', audit({ action: 'RUN', module: 'RECURRING_INVOICE_TEMPLATE' }), controller.run)
router.delete('/:id', audit({ action: 'DELETE', module: 'RECURRING_INVOICE_TEMPLATE' }), controller.remove)

export default router
