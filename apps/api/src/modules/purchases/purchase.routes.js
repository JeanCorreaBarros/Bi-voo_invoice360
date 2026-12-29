import { Router } from 'express'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import {
  create,
  update,
  confirm,
  cancel,
  list,
  getById,
  exportExcel
} from './purchase.controller.js'

import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { audit } from '../../middlewares/audit.middleware.js'

const router = Router()

router.use(auth, requireTenant, requireModule("purchases"))

router.post(
  '/',
  hasPermission('purchase.manage'),
  audit({ action: 'CREATE', module: 'PURCHASE' }),
  create
)

router.put(
  '/:id',
  hasPermission('purchase.manage'),
  audit({ action: 'UPDATE', module: 'PURCHASE' }),
  update
)

router.patch(
  '/:id/confirm',
  hasPermission('purchase.manage'),
  audit({ action: 'CONFIRM', module: 'PURCHASE' }),
  confirm
)

router.patch(
  '/:id/cancel',
  hasPermission('purchase.manage'),
  audit({ action: 'CANCEL', module: 'PURCHASE' }),
  cancel
)

router.get('/', hasAnyPermission('purchase.read', 'accounting.entry.read'), list)

router.get('/export/excel', hasAnyPermission('purchase.read', 'report.read'), exportExcel)

router.get('/:id', hasAnyPermission('purchase.read', 'accounting.entry.read'), getById)

export default router
