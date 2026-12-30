import { Router } from 'express'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import * as controller from './supportDocument.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { audit } from '../../middlewares/audit.middleware.js'

const router = Router()

router.use(auth, requireTenant, requireModule("documents"))

const MANAGE = hasPermission('document.manage')
const VENDOR = [hasAnyPermission('supplier.manage', 'document.manage'), audit({ action: 'UPDATE', module: 'SUPPLIER' }), controller.saveSupplier]

router.get('/options', MANAGE, controller.options)
router.get('/purchases/:id', MANAGE, controller.fromPurchase)
router.post('/suppliers', VENDOR)
router.put('/suppliers/:id', VENDOR)
router.patch('/adjustments/:id/cancel', MANAGE, audit({ action: 'CANCEL', module: 'SUPPORT_ADJUSTMENT' }), controller.cancelAdjustment)
router.post('/adjustments/:id/send', MANAGE, controller.sendNote)
router.get('/adjustments/:id/pdf', hasPermission('document.read'), controller.notePdf)

router.post('/', hasPermission('document.manage'), audit({ action: 'CREATE', module: 'SUPPORT_DOCUMENT' }), controller.create)
router.get('/', hasPermission('document.read'), controller.list)
router.get('/:id', hasPermission('document.read'), controller.getById)
router.get('/:id/pdf', hasPermission('document.read'), controller.pdf)
router.put('/:id', MANAGE, audit({ action: 'UPDATE', module: 'SUPPORT_DOCUMENT' }), controller.update)
router.post('/:id/send', MANAGE, controller.send)
router.post('/:id/adjustments', MANAGE, audit({ action: 'CREATE', module: 'SUPPORT_ADJUSTMENT' }), controller.adjust)
router.patch('/:id/cancel', hasPermission('document.manage'), audit({ action: 'CANCEL', module: 'SUPPORT_DOCUMENT' }), controller.cancel)

export default router
