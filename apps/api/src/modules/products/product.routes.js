import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { audit } from '../../middlewares/audit.middleware.js'
import {
  create,
  list,
  getById,
  update,
  activate,
  deactivate,
  move,
  getComponents,
  setComponents,
  getAllKits,
  getVariants,
  addVariant
} from './product.controller.js'

const router = Router()

router.use(auth, requireTenant, requireModule("inventory"))

router.post(
  '/',
  hasPermission('product.create'),
  audit({ action: 'CREATE', module: 'PRODUCT' }),
  create
)

// Quien vende, compra o maneja inventario necesita elegir productos.
router.get('/', hasAnyPermission('product.read', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'deliveryNote.manage', 'purchase.manage', 'inventory.read', 'batch.manage'), list)

router.get('/kits', hasPermission('product.read'), getAllKits)

router.get('/:id', hasPermission('product.read'), getById)

router.put(
  '/:id',
  hasPermission('product.update'),
  audit({ action: 'UPDATE', module: 'PRODUCT' }),
  update
)

router.patch(
  '/:id/activate',
  hasPermission('product.update'),
  audit({ action: 'ACTIVATE', module: 'PRODUCT' }),
  activate
)

router.patch(
  '/:id/deactivate',
  hasPermission('product.update'),
  audit({ action: 'DEACTIVATE', module: 'PRODUCT' }),
  deactivate
)

router.post(
  '/:id/move',
  hasPermission('inventory.adjust'),
  audit({ action: 'MOVE_STOCK', module: 'INVENTORY' }),
  move
)

router.get('/:id/components', hasPermission('product.read'), getComponents)
router.put(
  '/:id/components',
  hasPermission('product.update'),
  audit({ action: 'UPDATE', module: 'KIT' }),
  setComponents
)

router.get('/:id/variants', hasPermission('product.read'), getVariants)
router.post(
  '/:id/variants',
  hasPermission('product.create'),
  audit({ action: 'CREATE', module: 'PRODUCT_VARIANT' }),
  addVariant
)

export default router
