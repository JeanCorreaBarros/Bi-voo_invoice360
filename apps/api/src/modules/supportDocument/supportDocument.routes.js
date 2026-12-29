import { Router } from 'express'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import * as controller from './supportDocument.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { audit } from '../../middlewares/audit.middleware.js'

const router = Router()

router.use(auth, requireTenant, requireModule("documents"))

router.post('/', hasPermission('document.manage'), audit({ action: 'CREATE', module: 'SUPPORT_DOCUMENT' }), controller.create)
router.get('/', hasPermission('document.read'), controller.list)
router.get('/:id', hasPermission('document.read'), controller.getById)
router.patch('/:id/cancel', hasPermission('document.manage'), audit({ action: 'CANCEL', module: 'SUPPORT_DOCUMENT' }), controller.cancel)

export default router
