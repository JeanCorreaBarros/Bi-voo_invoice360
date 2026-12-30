import { toBusinessDay } from '../../lib/dates.js'
import { createInvoice, createInvoiceCore } from './invoice.service.js'
import { computeNextRunAt, linesOf } from './recurringTemplate.service.js'

// La factura programada y la recurrente guardan los mismos campos de
// encabezado que espera createInvoice(), más las líneas en JSON.
function buildInvoicePayload(source) {
  return {
    userId: source.userId,
    sellerId: source.sellerId || undefined,
    orderPrefix: source.orderPrefix,
    status: 'PENDING',
    orderReceiverName: source.orderReceiverName,
    orderReceiverNit: source.orderReceiverNit,
    orderReceiverAddress: source.orderReceiverAddress,
    orderReceiverPhone: source.orderReceiverPhone || undefined,
    orderReceiverEmail: source.orderReceiverEmail || undefined,
    paymentForms: source.paymentForms || undefined,
    paymentMethods: source.paymentMethods || undefined,
    plazoPago: source.plazoPago || undefined,
    orderTaxPer: source.orderTaxPer || undefined,
    ciiu: source.ciiu || undefined,
    autoretencion: source.autoretencion || undefined,
    globalDiscount: source.globalDiscount || undefined,
    reteFuentePercent: source.reteFuentePercent || undefined,
    reteIcaPercent: source.reteIcaPercent || undefined,
    reteIvaPercent: source.reteIvaPercent || undefined,
    vencimiento: source.plazoPago || undefined,
    note: source.note || undefined,
    aiu: source.aiu || undefined,
    items: source.items
  }
}

const monthName = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * Genera la factura que toca y programa la siguiente, todo o nada: con la fila
 * bloqueada, dos procesos a la vez no pueden cobrarle dos veces al cliente.
 * `early`: la persona pidió generarla ya, sin esperar la fecha.
 */
export async function runTemplate(db, id, { now = new Date(), early = false } = {}) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM recurring_invoice_templates WHERE id = ${id} FOR UPDATE`
    const template = await tx.recurringInvoiceTemplate.findUnique({ where: { id } })
    if (!template) throw new Error('Factura recurrente no encontrada')
    if (!template.active) {
      if (early) throw new Error('Está en pausa: reanúdala primero')
      return null
    }
    if (!early && template.nextRunAt > now) return null

    const customer = template.customerId && await tx.customer.findUnique({ where: { id: template.customerId } })
    if (customer && !customer.active) throw new Error(`${customer.name} está inactivo en Clientes`)
    // {mes} es el mes que se cobra, aunque la factura salga unos días después.
    const month = monthName(toBusinessDay(template.nextRunAt.toISOString()))
    const withMonth = (value) => value?.replace(/\{mes\}/gi, month)

    const invoice = await createInvoiceCore(tx, {
      ...buildInvoicePayload(template),
      ...(customer ? {
        orderReceiverName: customer.name, orderReceiverNit: customer.nit ?? '', orderReceiverAddress: customer.address ?? '',
        orderReceiverPhone: customer.phone ?? undefined, orderReceiverEmail: customer.email ?? undefined
      } : {}),
      orderDate: `${toBusinessDay()}T00:00:00.000Z`,
      note: withMonth(template.note) || undefined,
      aiu: template.aiu ? { ...template.aiu, contract: withMonth(template.aiu.contract) } : undefined,
      items: linesOf(template).map((l) => ({
        productId: l.productId, orderItemQuantity: l.quantity, orderItemPrice: l.price, orderItemDesc: l.discount, taxKind: l.taxKind, taxPercent: l.taxPercent ?? undefined,
        descripcion: withMonth(l.description && l.name ? `${l.name}: ${l.description}` : l.description || '')
      }))
    })
    await tx.invoice.update({ where: { id: invoice.id }, data: { recurringTemplateId: template.id } })

    const nextRunAt = computeNextRunAt(template)
    await tx.recurringInvoiceTemplate.update({
      where: { id },
      data: {
        lastRunAt: now, nextRunAt, lastError: null, runCount: { increment: 1 },
        active: !template.endsAt || nextRunAt <= template.endsAt
      }
    })
    return invoice
  }, { timeout: 30000 })
}

export async function runDueRecurringTemplates(db, { now = new Date() } = {}) {
  const due = await db.recurringInvoiceTemplate.findMany({ where: { active: true, nextRunAt: { lte: now } } })
  const results = []

  for (const { id, lastError } of due) {
    try {
      const invoice = await runTemplate(db, id, { now })
      if (invoice) results.push({ templateId: id, ok: true, invoiceId: invoice.id })
    } catch (error) {
      // No se salta el cobro: queda pendiente con el motivo a la vista, y se
      // reintenta en el siguiente ciclo cuando lo corrijan.
      if (error.message !== lastError) await db.recurringInvoiceTemplate.updateMany({ where: { id }, data: { lastError: error.message } })
      results.push({ templateId: id, ok: false, message: error.message })
    }
  }

  return results
}

export async function runDueScheduledInvoices(db, { now = new Date() } = {}) {
  const due = await db.scheduledInvoice.findMany({ where: { status: 'PENDING', scheduledFor: { lte: now } } })
  const results = []

  for (const scheduled of due) {
    try {
      const invoice = await createInvoice(db, buildInvoicePayload(scheduled))
      await db.scheduledInvoice.update({ where: { id: scheduled.id }, data: { status: 'SENT', invoiceId: invoice.id } })
      results.push({ scheduledInvoiceId: scheduled.id, ok: true, invoiceId: invoice.id })
    } catch (error) {
      await db.scheduledInvoice.update({ where: { id: scheduled.id }, data: { status: 'FAILED', errorMessage: error.message } })
      results.push({ scheduledInvoiceId: scheduled.id, ok: false, message: error.message })
    }
  }

  return results
}
