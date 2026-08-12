import { Router } from 'express'
import * as controller from './warehouse.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { audit } from '../../middlewares/audit.middleware.js'

const router = Router()

router.use(auth, requireTenant, requireModule("inventory"))

router.get('/stock-by-warehouse', hasPermission('inventory.read'), controller.stockByWarehouse)

router.get('/transfers', hasPermission('inventory.read'), controller.transferList)
router.post('/transfers', hasPermission('inventory.adjust'), audit({ action: 'CREATE', module: 'STOCK_TRANSFER' }), controller.transferCreate)

router.post('/', hasPermission('warehouse.manage'), audit({ action: 'CREATE', module: 'WAREHOUSE' }), controller.create)
router.get('/', hasPermission('inventory.read'), controller.list)
router.put('/:id', hasPermission('warehouse.manage'), audit({ action: 'UPDATE', module: 'WAREHOUSE' }), controller.update)
router.patch('/:id/deactivate', hasPermission('warehouse.manage'), audit({ action: 'DEACTIVATE', module: 'WAREHOUSE' }), controller.deactivate)

export default router
