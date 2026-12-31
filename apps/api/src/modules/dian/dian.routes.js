import { Router } from 'express'
import multer from 'multer'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { requireAnyModule } from '../../lib/subscription.js'
import { formatMoney } from '../invoice-pdf/templates/shared.js'
import { parseEmail, sendDocumentEmail } from '../email/email.service.js'
import { getSettings } from '../electronicInvoicing/electronicInvoicing.service.js'
import * as service from './dian.service.js'
import { deliveryPackage, markEmailed, renderNote } from './representation.js'

const router = Router()
router.use(auth, requireTenant, requireAnyModule('invoicing', 'pos', 'purchases', 'payroll'))

const run = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    // Los errores de la base no se le muestran a la persona.
    if (error.code) console.error('[dian]', error)
    res.status(400).json({ ok: false, message: error.code ? 'No se pudo completar la operación' : error.message })
  }
}
const handle = (action) => run(async (req, res) => res.json({ ok: true, data: await action(req) }))
const idOf = (req) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id)) throw new Error('Documento no encontrado')
  return id
}
const KINDS = { credito: 'CREDIT_NOTE', debito: 'DEBIT_NOTE' }
const kindOf = (req) => {
  if (!Object.hasOwn(KINDS, req.params.kind)) throw new Error('Documento no encontrado')
  return KINDS[req.params.kind]
}

const MANAGE = hasPermission('company.manage')
const READ = hasAnyPermission('invoice.read', 'document.read')

// El certificado nunca toca el disco: se lee, se cifra y se guarda en la base.
const memory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024, files: 1 } }).single('file')
const receiveFile = (req, res, next) => memory(req, res, (error) => (error
  ? res.status(400).json({ ok: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'Ese archivo es muy grande para ser un certificado' : 'No se pudo leer el archivo' })
  : next()))

const withSettings = (action) => handle(async (req) => { const result = await action(req); return { ...(await getSettings(req.db)), result } })
router.post('/certificate', MANAGE, receiveFile, withSettings((req) => service.saveCertificate(req.db, req.file?.buffer, req.body?.password, req.user.id)))
router.delete('/certificate', MANAGE, withSettings((req) => service.removeCertificate(req.db, req.user.id)))
router.put('/environment', MANAGE, withSettings((req) => service.setEnvironment(req.db, req.body?.environment, req.user.id, service.scopeOf(req.body?.scope))))
router.post('/numbering', MANAGE, withSettings((req) => service.importNumbering(req.db, service.scopeOf(req.body?.scope), req.body?.prefix ? String(req.body.prefix) : null)))

router.get('/tests', MANAGE, handle((req) => service.listTests(req.db, service.scopeOf(req.query.scope))))
router.post('/tests', MANAGE, handle((req) => service.sendTest(req.db, req.body?.kind, req.user.id)))
router.post('/tests/refresh', MANAGE, handle((req) => service.refreshTests(req.db, service.scopeOf(req.body?.scope))))

router.get('/outbox', hasAnyPermission('invoice.update', 'document.manage'), handle((req) => service.outbox(req.db)))
router.post('/invoices/:id/send', hasPermission('invoice.update'), handle((req) => service.sendInvoice(req.db, idOf(req), req.user.id)))

router.post('/notes/:kind/:id/send', hasPermission('document.manage'), handle((req) => service.sendNote(req.db, kindOf(req), idOf(req), req.user.id)))
router.get('/notes/:kind/:id/pdf', hasPermission('document.read'), run(async (req, res) => {
  const { code, pdf } = await renderNote(req.db, kindOf(req), idOf(req))
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename=${code}.pdf`)
  res.send(pdf)
}))
router.post('/notes/:kind/:id/email', hasPermission('document.manage'), run(async (req, res) => {
  const to = parseEmail(req.body?.email)
  const kind = kindOf(req)
  const { code, pdf, company, invoice, total, documentId } = await renderNote(req.db, kind, idOf(req))
  const name = kind === 'CREDIT_NOTE' ? 'nota crédito' : 'nota débito'
  const electronic = documentId && await deliveryPackage(req.db, documentId, company, pdf)
  await sendDocumentEmail(req.db, {
    to, company, subject: electronic?.subject ?? `${name[0].toUpperCase()}${name.slice(1)} ${code}`, exactSubject: Boolean(electronic),
    lines: [`Hola, ${invoice.orderReceiverName}.`, `Te enviamos la ${name} ${code} por $${formatMoney(total)}, de la factura ${invoice.orderPrefix}-${invoice.orderId}.`],
    attachments: electronic?.attachments ?? [{ filename: `${code}.pdf`, content: pdf }]
  })
  if (documentId) await markEmailed(req.db, documentId, to)
  res.json({ ok: true, message: `Nota enviada a ${to}` })
}))

router.get('/documents/:id/xml', READ, run(async (req, res) => {
  const record = await req.db.dianDocument.findUnique({ where: { id: idOf(req) } })
  // Los de nómina llevan sueldos: salen por Nómina, con su propio permiso.
  if (!record || service.PAYROLL_KINDS.includes(record.kind)) throw new Error('Documento no encontrado')
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename=${record.number}.xml`)
  res.send(record.attachedXml ?? record.xml)
}))

export default router
