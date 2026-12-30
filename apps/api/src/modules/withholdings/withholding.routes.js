import { Router } from 'express'
import { requireAnyModule } from '../../lib/subscription.js'
import { audit } from '../../middlewares/audit.middleware.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasAnyPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { withholdingWorkbook } from './withholding.excel.js'
import { renderCertificate } from './withholding.pdf.js'
import * as service from './withholding.service.js'

const router = Router()
router.use(auth, requireTenant, requireAnyModule('purchases', 'accounting'))

const READ = hasAnyPermission('purchase.read', 'accounting.entry.read')
const run = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    const internal = error.code || error.name?.startsWith('Prisma')
    if (internal) console.error('[withholdings]', error)
    res.status(400).json({ ok: false, message: internal ? 'No se pudo completar la operación' : error.message })
  }
}

router.get('/', READ, run(async (req, res) => res.json({ ok: true, data: await service.withholdingReport(req.db, req.query) })))
router.get('/settings', hasAnyPermission('purchase.read', 'purchase.manage', 'accounting.entry.read'), run(async (req, res) => res.json({ ok: true, data: await service.getWithholdingSettings(req.db) })))
router.put('/settings', hasAnyPermission('accounting.settings.manage', 'company.manage'), audit({ action: 'UPDATE', module: 'WITHHOLDINGS' }), run(async (req, res) => {
  const data = await service.saveWithholdingSettings(req.db, req.body ?? {})
  res.json({ ok: true, data, entity: { id: 1, ...data } })
}))
router.get('/export/excel', READ, run(async (req, res) => {
  const report = await service.withholdingReport(req.db, req.query)
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename=retenciones_${report.from}_${report.to}.xlsx`)
  await withholdingWorkbook(report).xlsx.write(res)
  res.end()
}))
router.get('/certificates/:key', READ, run(async (req, res) => {
  const data = await service.certificateData(req.db, req.params.key, req.query)
  const pdf = await renderCertificate(data)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename=certificado_retenciones_${req.params.key.replace(/[^\w-]/g, '')}.pdf`)
  res.send(pdf)
}))

export default router
