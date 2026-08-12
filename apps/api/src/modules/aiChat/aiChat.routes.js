import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from "../../lib/subscription.js"
import { chat } from './aiChat.controller.js'

const router = Router()

router.use(auth, requireTenant, requireModule("ai"))

router.post('/chat', chat)

export default router
