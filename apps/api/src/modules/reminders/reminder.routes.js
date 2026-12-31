import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireModule } from '../../lib/subscription.js'
import * as service from './reminder.service.js'

const router = Router()
router.use(auth, requireTenant, requireModule('receivables'), hasPermission('receivable.read'))

const handle = (fn) => async (req, res) => {
  try {
    res.json({ ok: true, data: await fn(req) })
  } catch (error) {
    const internal = error.name?.startsWith('PrismaClient')
    if (internal) console.error('Recordatorios:', error)
    res.status(internal ? 500 : 400).json({ ok: false, message: internal ? 'No se pudo completar' : error.message })
  }
}

router.get('/', handle((req) => service.listReminders(req.db, req.query)))
router.get('/skipped', handle((req) => service.listSkipped(req.db)))
router.get('/settings', handle((req) => service.getSettings(req.db)))
router.put('/settings', hasPermission('company.manage'), handle(async (req) => {
  const data = await service.saveSettings(req.db, req.body ?? {}, req.user.id)
  await req.db.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE', module: 'PAYMENT_REMINDERS', entityId: '1', after: { encendido: data.enabled, antes: data.daysBefore, elDia: data.onDueDate, despues: data.daysAfter, hora: data.sendHour }, ip: req.ip } })
  return data
}))
router.post('/send', handle((req) => service.sendNow(req.db, req.body?.invoiceId, req.user)))

export default router
