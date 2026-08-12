import { Router } from 'express'
import * as controller from './batch.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { audit } from '../../middlewares/audit.middleware.js'

const router = Router()

router.use(auth, requireTenant, requireModule("inventory"))

router.get('/alerts', hasPermission('inventory.read'), controller.alerts)

router.post('/', hasPermission('batch.manage'), audit({ action: 'CREATE', module: 'BATCH' }), controller.create)
router.get('/', hasPermission('inventory.read'), controller.list)
router.patch('/:id', hasPermission('batch.manage'), audit({ action: 'ADJUST', module: 'BATCH' }), controller.adjust)

export default router
