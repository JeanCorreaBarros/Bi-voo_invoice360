import { Router } from 'express'
import multer from 'multer'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { requireAnyModule } from '../../lib/subscription.js'
import * as service from './productImport.service.js'

const router = Router()
router.use(auth, requireTenant, requireAnyModule('inventory', 'invoicing', 'pos'), hasPermission('product.create'))

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file')
const uploadFile = (req, res, next) => upload(req, res, (error) => {
  if (!error && req.file) return next()
  res.status(400).json({ ok: false, message: error?.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 10 MB' : 'Selecciona el archivo' })
})

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res)
  } catch (error) {
    const internal = error.name?.startsWith('PrismaClient')
    if (internal) console.error('Importar artículos:', error)
    res.status(internal ? 500 : 400).json({ ok: false, message: internal ? 'No se pudo completar. No se guardó ningún cambio' : error.message })
  }
}

const optionsOf = (req) => {
  let options
  try {
    options = JSON.parse(req.body?.options || '{}') ?? {}
  } catch {
    throw new Error('Los datos de las columnas no son válidos')
  }
  return { ...options, servicesOnly: !req.companyModules.includes('inventory') }
}

const auditLog = (req, action, id, after) => req.db.auditLog.create({
  data: { userId: req.user.id, action, module: 'PRODUCT_IMPORT', entityId: String(id), after, ip: req.ip }
}).catch((error) => console.error('Audit error:', error))

router.get('/template', handle(async (req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename=plantilla_articulos.xlsx')
  res.send(await service.buildTemplate())
}))

router.get('/', handle(async (req, res) => {
  res.json({ ok: true, data: await service.listImports(req.db) })
}))

router.post('/review', uploadFile, handle(async (req, res) => {
  res.json({ ok: true, data: await service.reviewFile(req.db, req.file.buffer, optionsOf(req)) })
}))

router.post('/', uploadFile, handle(async (req, res) => {
  const { updateExisting, expected, ...options } = optionsOf(req)
  if (updateExisting && !req.user.permissions.includes('product.update')) throw new Error('No tienes permiso para editar productos')
  // multer entrega el nombre en latin1: las tildes llegarían dañadas.
  const fileName = Buffer.from(req.file.originalname, 'latin1').toString('utf8')
  const data = await service.importFile(req.db, req.file.buffer, { options, updateExisting: Boolean(updateExisting), expected, fileName }, req.user)
  await auditLog(req, 'IMPORT', data.id, { creados: data.createdCount, actualizados: data.updatedCount })
  res.status(201).json({ ok: true, data })
}))

router.post('/:id/undo', handle(async (req, res) => {
  const data = await service.undoImport(req.db, Number(req.params.id) || 0, req.user)
  await auditLog(req, 'UNDO', data.id, { creados: data.createdCount, actualizados: data.updatedCount })
  res.json({ ok: true, data })
}))

export default router
