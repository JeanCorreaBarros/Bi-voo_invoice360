import { Router } from 'express'
import { requireModule } from '../../lib/subscription.js'
import { audit } from '../../middlewares/audit.middleware.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { formatDate, formatMoney } from '../invoice-pdf/templates/shared.js'
import { parseEmail, sendDocumentEmail } from '../email/email.service.js'
import { listInvoiceAccounts } from '../treasury/bankAccount.service.js'
import { renderDocumentPDF } from './salesDocument.pdf.js'
import * as service from './salesDocument.service.js'

const router = Router()
router.use(auth, requireTenant, requireModule('invoicing'))

const READ = hasAnyPermission('salesDocument.read', 'salesDocument.manage', 'deliveryNote.manage')
const WRITE = hasAnyPermission('salesDocument.manage', 'deliveryNote.manage')
const log = (action) => audit({ action, module: 'SALES_DOCUMENT' })

// La remisión mueve inventario, así que tiene su propio permiso.
function requireFor(req, type) {
  const code = type === 'DELIVERY_NOTE' ? 'deliveryNote.manage' : 'salesDocument.manage'
  if (!req.user.permissions?.includes(code)) {
    throw Object.assign(new Error('No tienes permiso para hacer esto. Pídelo al administrador de tu empresa'), { status: 403 })
  }
}
const handle = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    // Los errores de la base no se le muestran a la persona.
    if (error.code) console.error('[documentos de venta]', error)
    res.status(error.status ?? 400).json({ ok: false, message: error.code ? 'No se pudo completar la operación' : error.message })
  }
}
const typeOf = async (req) => (await service.getDocument(req.db, req.params.id)).type
const entity = (d) => ({ id: d.id, code: d.code, status: d.status, total: d.total, customer: d.customerName })

router.get('/', READ, handle(async (req, res) => res.json({ ok: true, ...await service.listDocuments(req.db, req.query) })))
router.get('/options', WRITE, handle(async (req, res) => res.json({ ok: true, data: await service.getOptions(req.db) })))
router.get('/by-invoice/:invoiceId', hasAnyPermission('invoice.read', 'salesDocument.read'), handle(async (req, res) =>
  res.json({ ok: true, data: await service.documentsOfInvoice(req.db, req.params.invoiceId) })))

router.post('/', WRITE, log('CREATE'), handle(async (req, res) => {
  requireFor(req, req.body?.type)
  const data = await service.createDocument(req.db, req.body.type, req.body, req.user.id)
  res.status(201).json({ ok: true, data, entity: entity(data) })
}))

router.post('/invoice', hasPermission('invoice.create'), log('INVOICE'), handle(async (req, res) => {
  const invoice = await service.invoiceDocuments(req.db, req.body ?? {}, req.user.id)
  const data = { id: invoice.id, code: `${invoice.orderPrefix}-${invoice.orderId}` }
  res.status(201).json({ ok: true, data, entity: { ...data, documentIds: req.body.documentIds } })
}))

router.get('/:id', READ, handle(async (req, res) => res.json({ ok: true, data: await service.getDocument(req.db, req.params.id) })))

router.put('/:id', WRITE, log('UPDATE'), handle(async (req, res) => {
  requireFor(req, await typeOf(req))
  const data = await service.updateDocument(req.db, req.params.id, req.body ?? {})
  res.json({ ok: true, data, entity: entity(data) })
}))

router.patch('/:id/answer', WRITE, log('UPDATE'), handle(async (req, res) => {
  requireFor(req, 'QUOTE')
  const { document, before } = await service.answerQuote(req.db, req.params.id, req.body?.status)
  res.json({ ok: true, data: document, entity: entity(document), before: { status: before } })
}))

router.post('/:id/convert', WRITE, log('CREATE'), handle(async (req, res) => {
  requireFor(req, req.body?.type)
  const data = await service.convertDocument(req.db, req.params.id, req.body, req.user.id)
  res.status(201).json({ ok: true, data, entity: entity(data) })
}))

router.post('/:id/cancel', WRITE, log('VOID'), handle(async (req, res) => {
  requireFor(req, await typeOf(req))
  const { document, before } = await service.cancelDocument(req.db, req.params.id, req.body?.reason, req.user.id)
  res.json({ ok: true, data: document, entity: entity(document), before: { status: before } })
}))

async function pdfOf(req, withPrices) {
  const document = await service.getDocument(req.db, req.params.id)
  const [company, accounts] = await Promise.all([
    req.db.companyProfile.findFirst(),
    document.type === 'PROFORMA' ? listInvoiceAccounts(req.db) : []
  ])
  return { document, company, accounts, pdf: await renderDocumentPDF(document, company, accounts, { withPrices }) }
}

router.get('/:id/pdf', READ, handle(async (req, res) => {
  const { document, pdf } = await pdfOf(req, req.query.prices !== '0')
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename=${document.code}.pdf`)
  res.send(pdf)
}))

router.post('/:id/email', WRITE, handle(async (req, res) => {
  const to = parseEmail(req.body?.email)
  requireFor(req, await typeOf(req))
  const { document, company, accounts, pdf } = await pdfOf(req, req.body.prices !== false)
  if (document.status === 'CANCELLED') throw new Error('El documento está anulado')
  const { name, the } = service.TYPES[document.type]
  await sendDocumentEmail(req.db, {
    to, company, accounts,
    footer: document.type === 'PROFORMA' ? company?.invoiceFooter : null,
    subject: `${name} ${document.code}`,
    attachments: [{ filename: `${document.code}.pdf`, content: pdf }],
    lines: [
      `Hola, ${document.customerName}.`,
      `Te enviamos ${the} ${document.code} del ${formatDate(document.date)}${document.type === 'DELIVERY_NOTE' ? '.' : ` por $${formatMoney(document.total)}.`}`,
      document.validUntil && `Es válida hasta el ${formatDate(document.validUntil)}.`
    ].filter(Boolean)
  })
  await req.db.salesDocument.update({ where: { id: document.id }, data: { emailedAt: new Date(), emailedTo: to } })
  res.json({ ok: true, message: `${name} enviada a ${to}` })
}))

export default router
