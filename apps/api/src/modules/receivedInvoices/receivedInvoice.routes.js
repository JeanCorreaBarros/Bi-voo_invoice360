import { Router } from 'express'
import multer from 'multer'
import { requireModule } from '../../lib/subscription.js'
import { audit } from '../../middlewares/audit.middleware.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import * as service from './receivedInvoice.service.js'

const router = Router()
router.use(auth, requireTenant, requireModule('purchases'))

const READ = hasPermission('purchase.read')
const MANAGE = hasPermission('purchase.manage')

// El archivo no toca el disco.
const memory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file')
const receiveFile = (req, res, next) => memory(req, res, (error) => (error
  ? res.status(400).json({ ok: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'El archivo pasa de 5 MB' : 'No se pudo leer el archivo' })
  : next()))

const run = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    const internal = error.code || error.name?.startsWith('Prisma') || error instanceof TypeError
    if (internal) console.error('[facturas recibidas]', error)
    res.status(400).json({ ok: false, message: internal ? 'No se pudo completar la operación' : error.message })
  }
}
const send = (action, status = 200) => run(async (req, res) => {
  const data = await action(req)
  res.status(status).json({ ok: true, data, entity: { id: data.id, number: data.number, supplier: data.supplierName, state: data.state } })
})
const id = (req) => Number(req.params.id)
const download = (action) => run(async (req, res) => {
  const { name, xml } = await action(req)
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename=${name}.xml`)
  res.send(xml)
})
const log = (action) => audit({ action, module: 'RECEIVED_INVOICE' })

router.get('/', READ, run(async (req, res) => res.json({ ok: true, ...await service.listReceived(req.db, req.query) })))
router.post('/', MANAGE, receiveFile, log('CREATE'), send((req) => service.receiveFile(req.db, req.file?.buffer, req.user.id), 201))
router.get('/events/:id/xml', READ, download((req) => service.eventXml(req.db, id(req))))
router.delete('/events/:id', MANAGE, log('UPDATE'), send((req) => service.unmarkEvent(req.db, id(req))))
router.get('/:id/xml', READ, download((req) => service.invoiceXml(req.db, id(req))))
router.get('/:id', READ, run(async (req, res) => res.json({ ok: true, data: await service.getReceived(req.db, id(req)) })))
router.post('/:id/draft', MANAGE, run(async (req, res) => res.json({ ok: true, data: await service.registrationDraft(req.db, id(req)) })))
router.post('/:id/events', MANAGE, log('SEND'), send((req) => service.sendEvents(req.db, id(req), req.body ?? {}, req.user.id)))
router.post('/:id/events/mark', MANAGE, log('UPDATE'), send((req) => service.markEvents(req.db, id(req), req.body ?? {}, req.user.id)))
router.delete('/:id', MANAGE, log('DELETE'), send((req) => service.removeReceived(req.db, id(req))))

export default router
