import express from "express"
import * as controller from "./payment.controller.js"
import { auth } from "../../middlewares/auth.middleware.js"
import { requireTenant } from "../../middlewares/tenant.middleware.js"
import { requireModule } from "../../lib/subscription.js"
import { hasPermission } from "../../middlewares/permission.middleware.js"

const router = express.Router()

// Montado en "/api" sin prefijo: el middleware va acotado a sus rutas para
// no responder por endpoints de otros módulos que caigan aquí por descarte.
router.use("/payments", auth, requireTenant, requireModule("receivables"))

router.post("/payments", hasPermission("payment.create"), controller.createPayment)

export default router
