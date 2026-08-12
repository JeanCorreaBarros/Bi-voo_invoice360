import { Router } from 'express'
import { downloadInvoicePDF,sendInvoiceByEmail  } from './invoice-pdf.controller.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"

const router = Router()

router.use(auth, requireTenant, requireModule("invoicing"))

router.get('/:id/pdf', downloadInvoicePDF)

router.post('/:id/email', sendInvoiceByEmail)


export default router
