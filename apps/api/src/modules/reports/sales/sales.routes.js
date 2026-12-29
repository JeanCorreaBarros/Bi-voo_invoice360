import { Router } from "express"
import { hasPermission } from '../../../middlewares/permission.middleware.js'
import {
  getSalesSummary,
  getSalesList,
  exportSalesPDF,
  exportSalesExcel,
  exportSalesZIP
} from "./sales.controller.js"
import { exportProfitExcel, profitReport } from "../products/products.controller.js"
import { auth } from "../../../middlewares/auth.middleware.js"
import { requireTenant } from "../../../middlewares/tenant.middleware.js"
import { requireModule } from "../../../lib/subscription.js"

const router = Router()

router.use(auth, requireTenant, requireModule("reports"), hasPermission("report.read"))

router.get("/summary", getSalesSummary)
router.get("/list", getSalesList)
router.get("/export/pdf", exportSalesPDF)
router.get("/export/excel", exportSalesExcel)
router.get("/export/zip", exportSalesZIP)
router.get("/profit", profitReport)
router.get("/profit/export/excel", exportProfitExcel)

export default router
