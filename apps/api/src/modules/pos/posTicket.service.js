import { sendInvoice } from '../dian/dian.service.js'
import { softwareMaker, TICKET_NAME } from '../dian/posSource.js'
import { loadRepresentation } from '../dian/representation.js'
import { generateQR } from '../invoice-pdf/utils/qr.generator.js'

async function saleOf(db, invoiceId) {
  const invoice = Number.isInteger(invoiceId) && await db.invoice.findUnique({
    where: { id: invoiceId }, select: { id: true, posSessionId: true, orderPrefix: true, orderId: true, dianStatus: true, resolutionInfo: true, status: true, user: { select: { name: true } } }
  })
  if (!invoice?.posSessionId) throw new Error('Venta no encontrada')
  return invoice
}

/** Si esta venta va a la DIAN y como qué: tiquete, factura o ninguna de las dos. */
async function electronicKind(db, invoice) {
  const [settings, resolution, pos] = await Promise.all([
    db.electronicInvoiceSettings.findFirst(), db.resolution.findFirst({ where: { prefix: invoice.orderPrefix } }),
    db.posSettings.findUnique({ where: { id: 1 }, select: { invoiceResolutionId: true } })
  ])
  if (settings?.mode !== 'OWN_SOFTWARE') return null
  if (resolution?.kind === 'POS') return settings.posEnvironment === 'PRODUCTION' ? 'TICKET' : null
  // Una factura solo sale sola si en la caja la pidieron; quien vende todo con facturas las envía como siempre.
  return resolution && resolution.id === pos?.invoiceResolutionId && settings.environment === 'PRODUCTION' ? 'INVOICE' : null
}

/** Lo que la DIAN exige imprimir en la tirilla: nombre, numeración, CUDE, código QR y fabricante. */
export async function getTicket(db, invoiceId) {
  const invoice = await saleOf(db, invoiceId)
  const kind = await electronicKind(db, invoice)
  const base = { kind, resolutionInfo: invoice.resolutionInfo, cashier: invoice.user?.name ?? null }
  if (!kind) return base
  const [record, maker] = await Promise.all([
    db.dianDocument.findFirst({ where: { invoiceId, isTest: false }, orderBy: { id: 'desc' } }),
    softwareMaker()
  ])
  // Un tiquete en contingencia vale sin la respuesta de la DIAN; lo demás se imprime como oficial cuando la acepta.
  const official = record?.status === 'ACCEPTED' || (record?.status === 'PENDING' && record.isContingency)
  const representation = official ? await loadRepresentation(db, record.id) : null
  return {
    ...base,
    title: kind === 'TICKET' ? TICKET_NAME : 'Factura electrónica de venta',
    status: record?.status ?? 'NOT_SENT', message: record?.message ?? null, errors: record?.errors ?? [], contingency: Boolean(record?.isContingency && record.status === 'PENDING'),
    codeName: kind === 'TICKET' ? 'CUDE' : 'CUFE', code: representation?.cufe ?? null, validated: representation?.validated ?? null,
    issued: representation?.issued ?? null,
    qr: representation ? await generateQR(representation.qr) : null,
    maker: maker && { name: maker.companyName, nit: maker.nit, software: maker.softwareName }
  }
}

/** Envía la venta apenas se cobra. Si algo falla la venta queda hecha y se explica qué pasó. */
export async function sendTicket(db, invoiceId, userId) {
  const invoice = await saleOf(db, invoiceId)
  if (!await electronicKind(db, invoice)) return getTicket(db, invoiceId)
  try {
    if (invoice.dianStatus !== 'ACCEPTED') await sendInvoice(db, invoiceId, userId)
    return await getTicket(db, invoiceId)
  } catch (error) {
    if (error.code) console.error('[pos] No se envió la venta', invoiceId, error)
    return { ...(await getTicket(db, invoiceId)), message: error.code ? 'No se pudo enviar a la DIAN. Bi360 lo intenta de nuevo en unos minutos' : error.message }
  }
}
