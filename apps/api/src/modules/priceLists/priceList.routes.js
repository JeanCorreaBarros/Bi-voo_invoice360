import { Router } from 'express'
import multer from 'multer'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { requireAnyModule } from '../../lib/subscription.js'
import * as service from './priceList.service.js'

const router = Router()
router.use(auth, requireTenant, requireAnyModule('inventory', 'invoicing', 'pos'))

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file')
const uploadFile = (req, res, next) => upload(req, res, (error) => {
  if (!error && req.file) return next()
  res.status(400).json({ ok: false, message: error?.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 10 MB' : 'Selecciona el archivo' })
})
const handle = (fn, status = 200) => async (req, res) => {
  try {
    const data = await fn(req, res)
    if (!res.headersSent) res.status(status).json({ ok: true, data })
  } catch (error) {
    const internal = error.name?.startsWith('PrismaClient')
    if (internal) console.error('Listas de precios:', error)
    res.status(internal ? 500 : 400).json({ ok: false, message: internal ? 'No se pudo completar. No se guardó ningún cambio' : error.message })
  }
}
/** Guarda en la auditoría quién lo cambió. */
const logged = (action, fn, status) => handle(async (req, res) => {
  const data = await fn(req, res)
  await req.db.auditLog.create({
    data: { userId: req.user.id, action, module: 'PRICE_LIST', entityId: String(req.params.id ?? data.id), after: { nombre: data.name, porcentaje: data.percent, precios: data.saved ?? req.body?.items?.length }, ip: req.ip }
  }).catch((error) => console.error('Audit error:', error))
  return data
}, status)

// Quien vende necesita el precio; quien maneja el catálogo lo cambia.
const canUse = hasAnyPermission('product.read', 'customer.read', 'customer.manage', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'deliveryNote.manage', 'pos.sell')
const canSee = hasPermission('product.read')
const canEdit = hasPermission('product.update')

router.get('/', canUse, handle((req) => service.listPriceLists(req.db)))
router.get('/:id/prices', canUse, handle((req) => service.pricesOf(req.db, req.params.id)))
router.get('/:id/excel', canSee, handle(async (req, res) => {
  const { name, buffer } = await service.buildWorkbook(req.db, req.params.id)
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename="precios.xlsx"; filename*=UTF-8''${encodeURIComponent(`Precios ${name}.xlsx`)}`)
  res.send(buffer)
}))
router.get('/:id', canSee, handle((req) => service.getPriceList(req.db, req.params.id)))

router.post('/', canEdit, logged('CREATE', (req) => service.createPriceList(req.db, req.body, req.user.id), 201))
router.put('/:id', canEdit, logged('UPDATE', (req) => service.updatePriceList(req.db, req.params.id, req.body)))
router.patch('/:id/active', canEdit, logged('UPDATE', (req) => service.setPriceListActive(req.db, req.params.id, req.body.active)))
router.delete('/:id', canEdit, logged('DELETE', (req) => service.deletePriceList(req.db, req.params.id)))
router.put('/:id/prices', canEdit, logged('UPDATE', (req) => service.savePrices(req.db, req.params.id, req.body.items)))
router.post('/:id/review', canEdit, uploadFile, handle((req) => service.reviewPrices(req.db, req.params.id, req.file.buffer)))
router.post('/:id/import', canEdit, uploadFile, logged('IMPORT', (req) => service.importPrices(req.db, req.params.id, req.file.buffer, req.body.expected)))

export default router
