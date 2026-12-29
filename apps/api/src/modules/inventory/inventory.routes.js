import express from "express"
import * as controller from "./inventory.controller.js"
import { auth } from "../../middlewares/auth.middleware.js"
import { requireTenant } from "../../middlewares/tenant.middleware.js"
import { requireModule } from "../../lib/subscription.js"
import { hasPermission } from "../../middlewares/permission.middleware.js"

const router = express.Router()

// Montado en "/api" sin prefijo: acotado a /inventory para no exigir el
// permiso ni el módulo en endpoints de otros módulos que caigan aquí por
// descarte (antes hasPermission ya tenía ese alcance de más).
router.use("/inventory", auth, requireTenant, requireModule("inventory"), hasPermission("inventory.read"))

router.get("/inventory/dashboard", controller.dashboard)

router.get("/inventory/kardex/:productId", controller.kardex)

router.get("/inventory/kardex", controller.kardexAll)

router.get("/inventory/stock", controller.stock)

router.get("/inventory/kardex-differences", controller.kardexDifferences)

router.post("/inventory/kardex-differences/fix", hasPermission("inventory.adjust"), controller.fixKardex)

export default router
