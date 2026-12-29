import express, { Router } from 'express'
import multer from 'multer'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import * as controller from './openingBalance.controller.js'

const router = Router()

router.param('id', (req, res, next, id) => {
  if (/^\d{1,9}$/.test(id)) return next()
  res.status(404).json({ ok: false, message: 'Carga de saldos no encontrada' })
})

// Sin requireModule: arrancar con los saldos del programa anterior es parte
// de la configuración de cualquier empresa, tenga el plan que tenga.
router.use(auth, requireTenant, hasPermission('openingBalance.manage'))

// Este router se monta ANTES del express.json() global (límite de 100 kb):
// un borrador con miles de filas pesa más.
router.use(express.json({ limit: '15mb' }))

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file')
const uploadExcel = (req, res, next) => upload(req, res, (error) => {
  if (!error) return next()
  res.status(400).json({ ok: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 10 MB' : 'No se pudo recibir el archivo' })
})

router.get('/sections', controller.sections)
router.get('/template', controller.template)
router.post('/read', uploadExcel, controller.read)
router.post('/foreign/analyze', uploadExcel, controller.analyzeForeign)
router.post('/foreign/convert', uploadExcel, controller.convertForeign)

router.get('/', controller.list)
router.post('/', controller.create)
router.get('/:id', controller.getOne)
router.put('/:id', controller.update)
router.delete('/:id', controller.remove)
router.get('/:id/review', controller.review)
router.post('/:id/post', controller.post)
router.post('/:id/undo', controller.undo)
router.post('/:id/duplicate', controller.duplicate)

export default router
