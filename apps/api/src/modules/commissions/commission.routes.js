import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireAnyModule, requireModule } from '../../lib/subscription.js'
import * as service from './commission.service.js'

const router = Router()
router.use(auth, requireTenant, requireAnyModule('invoicing', 'pos'), hasPermission('commission.manage'))

const handle = (fn) => async (req, res) => {
  try {
    const data = await fn(req, res)
    if (!res.headersSent) res.json({ ok: true, data })
  } catch (error) {
    const internal = error.name?.startsWith('PrismaClient')
    if (internal) console.error('Comisiones:', error)
    res.status(internal ? 500 : 400).json({ ok: false, message: internal ? 'No se pudo completar. No se guardó ningún cambio' : error.message })
  }
}
const logged = (action, fn) => handle(async (req) => {
  const data = await fn(req)
  const { id, ...after } = data
  await req.db.auditLog.create({ data: { userId: req.user.id, action, module: 'COMMISSION', entityId: String(id), after, ip: req.ip } })
    .catch((error) => console.error('Audit error:', error))
  return data
})
const seesPayroll = (req) => req.companyModules.includes('payroll') && req.user.permissions.includes('payroll.read')

router.get('/', handle((req) => service.getMonth(req.db, req.query.month)))
router.get('/options', handle((req) => service.getOptions(req.db, seesPayroll(req))))
router.get('/excel', handle(async (req, res) => {
  const workbook = await service.buildWorkbook(req.db, req.query.month)
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename=comisiones-${req.query.month}.xlsx`)
  await workbook.xlsx.write(res)
  res.end()
}))
router.get('/detail', handle((req) => service.getDetail(req.db, String(req.query.userId ?? ''), req.query.month)))
router.put('/sellers/:userId', logged('UPDATE', (req) => {
  const { payrollEmployeeId, ...body } = req.body ?? {}
  return service.saveRule(req.db, req.params.userId, seesPayroll(req) ? { ...body, payrollEmployeeId } : body)
}))
router.post('/settle', logged('CONFIRM', (req) => service.settle(req.db, req.body ?? {}, req.user.id)))
router.delete('/settlements/:id', logged('REOPEN', (req) => service.reopen(req.db, req.params.id)))
router.put('/settlements/:id/paid', logged('UPDATE', (req) => service.markPaid(req.db, req.params.id, req.body ?? {})))
router.post('/settlements/:id/payroll', requireModule('payroll'), hasPermission('payroll.manage'),
  logged('UPDATE', (req) => service.sendToPayroll(req.db, req.params.id, req.body ?? {}, req.user.id)))

export default router
