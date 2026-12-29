import express from "express"
import { requirePlatformAccount } from '../../middlewares/permission.middleware.js'
import * as controller from "./reportes.controller.js"
import { auth } from "../../middlewares/auth.middleware.js"

const router = express.Router()

router.use(auth)

// REPORTES (catálogo compartido, no depende de empresa)
router.get("/reports", controller.getReportes)
router.get("/reports/:id", controller.getReporte)

router.post("/reports", requirePlatformAccount, controller.createReporte)
router.put("/reports/:id", requirePlatformAccount, controller.updateReporte)
router.delete("/reports/:id", requirePlatformAccount, controller.deleteReporte)

// DESCARGAS
router.post("/reports/descargas", requirePlatformAccount, controller.createDescarga)
router.delete("/reports/descargas/:id", requirePlatformAccount, controller.deleteDescarga)

export default router
