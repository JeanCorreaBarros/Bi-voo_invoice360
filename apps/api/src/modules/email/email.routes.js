import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import * as service from './email.service.js'

const router = Router()
router.use(auth, requireTenant, hasPermission('company.manage'))

const handle = (action) => async (req, res) => {
  try {
    res.json({ ok: true, data: await action(req) })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message, needsServer: error.needsServer, server: error.server })
  }
}

router.get('/', handle((req) => service.getEmailSettings(req.db)))
router.put('/', handle((req) => service.saveEmailSettings(req.db, req.body ?? {}, req.user.id)))
router.delete('/', handle((req) => service.removeEmailSettings(req.db)))

export default router
