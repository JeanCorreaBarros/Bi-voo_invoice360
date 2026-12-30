import { Router } from 'express'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { exogenaWorkbook } from './exogena.excel.js'
import { UVT } from './rules.js'
import * as service from './exogena.service.js'

// Va dentro de /api/accounting: ya pasó por auth, empresa y módulo.
const router = Router()

const run = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    if (error.code || error.name?.startsWith('Prisma')) console.error('[exogena]', error)
    res.status(400).json({ ok: false, message: error.code || error.name?.startsWith('Prisma') ? 'No se pudo completar la operación' : error.message })
  }
}
const handle = (action) => run(async (req, res) => res.json({ ok: true, data: await action(req) }))
const READ = hasPermission('accounting.entry.read')

router.get('/', READ, handle((req) => service.buildExogena(req.db, service.parseOptions(req.query))))
router.get('/uvt', READ, handle(() => UVT))
router.get('/concepts', READ, handle((req) => service.listConcepts(req.db)))
router.put('/concepts/:accountId', hasPermission('accounting.settings.manage'), handle((req) => service.setConcept(req.db, req.params.accountId, req.body?.concept)))
router.get('/export/excel', READ, run(async (req, res) => {
  const data = await service.buildExogena(req.db, service.parseOptions(req.query))
  const workbook = await exogenaWorkbook(data)
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename=exogena_${data.year}.xlsx`)
  await workbook.xlsx.write(res)
  res.end()
}))

export default router
