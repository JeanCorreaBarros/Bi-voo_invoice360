import { loadInvoiceForDocument, renderInvoicePDF } from './invoice-pdf.service.js'
import { parseEmail, sendInvoiceEmail } from './email.service.js'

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
    await sendInvoiceEmail({ to: email, invoice, pdf })

    await req.db.invoice.update({ where: { id: invoice.id }, data: { emailedAt: new Date(), emailedTo: email } })
    res.json({ ok: true, message: `Factura enviada a ${email}` })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}
