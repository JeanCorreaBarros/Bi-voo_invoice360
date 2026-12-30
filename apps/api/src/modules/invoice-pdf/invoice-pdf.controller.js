import { loadInvoiceForDocument, renderInvoicePDF } from './invoice-pdf.service.js'
import { parseEmail, sendInvoiceEmail } from '../email/email.service.js'
import { deliveryPackage, markEmailed } from '../dian/representation.js'

export async function downloadInvoicePDF(req, res) {
  try {
    const invoice = await loadInvoiceForDocument(req.db, req.params.id)
    const pdf = await renderInvoicePDF(invoice, req.query.style)

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename=factura-${invoice.id}.pdf`)
    res.send(pdf)
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}

export async function sendInvoiceByEmail(req, res) {
  try {
    const email = parseEmail(req.body?.email)

    const invoice = await loadInvoiceForDocument(req.db, req.params.id)
    if (invoice.status === 'CANCELLED') throw new Error('La factura está anulada')
    if (invoice.status === 'DRAFT') throw new Error('La factura es un borrador: cámbiale el estado antes de enviarla')
    const pdf = await renderInvoicePDF(invoice, req.body.style)
    // La factura electrónica viaja como la pide la DIAN: un .zip con el XML y el PDF.
    const electronic = invoice.dian?.documentId && !invoice.dian.contingency && await deliveryPackage(req.db, invoice.dian.documentId, invoice.company, pdf)
    await sendInvoiceEmail(req.db, {
      to: email, invoice, subject: electronic?.subject,
      attachments: electronic?.attachments ?? [{ filename: `factura-${invoice.orderPrefix}-${invoice.orderId}.pdf`, content: pdf }]
    })
    if (electronic) await markEmailed(req.db, invoice.dian.documentId, email)

    await req.db.invoice.update({ where: { id: invoice.id }, data: { emailedAt: new Date(), emailedTo: email } })
    res.json({ ok: true, message: `Factura enviada a ${email}` })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}
