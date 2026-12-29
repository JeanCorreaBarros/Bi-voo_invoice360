import express from "express"
import { hasPermission } from '../../middlewares/permission.middleware.js'
import * as controller from "./accountsReceivable.controller.js"
import { auth } from "../../middlewares/auth.middleware.js"
import { requireTenant } from "../../middlewares/tenant.middleware.js"
import { requireModule } from "../../lib/subscription.js"

const router = express.Router()

// Este router se monta en "/api" sin prefijo propio, así que un `router.use`
// sin ruta correría sobre CUALQUIER /api/* que le llegue por descarte y
// devolvería 403 en endpoints de otros módulos. Va acotado a lo suyo.
router.use(
  ["/accounts-receivable", "/reports/accounts-receivable-by-customer"],
  auth,
  requireTenant,
  requireModule("receivables"),
  hasPermission("receivable.read")
)

router.get("/accounts-receivable", controller.getAccountsReceivable)

router.get("/accounts-receivable/overdue", controller.getOverdueInvoices)

router.get(
  "/reports/accounts-receivable-by-customer",
  controller.accountsReceivableByCustomer
)

export default router
