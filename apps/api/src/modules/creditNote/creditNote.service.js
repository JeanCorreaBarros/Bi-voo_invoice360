import { returnStock } from '../../lib/stockConsumption.js'
import { parseQuantity } from '../../lib/quantity.js'
import { causeCashRefund, causeCreditNote } from '../../lib/accountingHooks.js'
import { settledStatus } from '../invoices/invoiceStatus.js'
import { withholdingAmounts, withholdingPercents } from '../../lib/withholdings.js'
import { consumptionOf } from '../../lib/tax.js'
import { withholdingBase } from '../../lib/aiu.js'
import { round2 } from '../accounting/journalEntry.service.js'

// Lo vendido por producto en la factura, con su descuento e IVA reales. Los
// valores de la nota salen de aquí, no de lo que mande la pantalla.
function soldByProduct(invoice) {
  const sold = new Map()
  for (const d of invoice.details) {
    if (!d.productId) continue
    const line = sold.get(d.productId) ?? { product: d.product, quantity: 0, net: 0, tax: 0, taxKind: d.taxKind, taxPercent: d.taxPercent }
    line.quantity += Number(d.orderItemQuantity)
    line.net += Number(d.orderItemPrice) * Number(d.orderItemQuantity) - Number(d.orderItemDesc || 0)
    line.tax += Number(d.orderItemIva || 0)
    if (d.taxPercent !== line.taxPercent) line.taxPercent = null // dos tarifas del mismo producto
    sold.set(d.productId, line)
  }
  return sold
}

// Descuento general de la factura (si lo tiene), repartido en proporción.
function discountFactorOf(invoice, sold) {
  const gross = [...sold.values()].reduce((sum, l) => sum + l.net, 0)
  return gross > 0 ? 1 - Number(invoice.orderTotalDesc || 0) / gross : 1
}

const returnedOf = (invoice, productId) => round2(invoice.creditNotes
  .flatMap((n) => n.details)
  .filter((d) => d.productId === productId)
  .reduce((sum, d) => sum + Number(d.quantity), 0))

const isEverythingReturned = (invoice, sold, requested) => [...sold.entries()]
  .every(([productId, l]) => round2(returnedOf(invoice, productId) + (requested.get(productId) || 0)) >= round2(l.quantity))

// Al devolver lo último, los centavos del redondeo se van con la nota.
function capWithheld(amounts, remaining, last) {
  const difference = round2(remaining - amounts.total)
  if (difference === 0 || (difference > 0 && !last)) return amounts
  const key = ['retefuente', 'reteica', 'reteiva'].find((k) => amounts[k] > 0 && amounts[k] + difference >= 0)
  return key ? { ...amounts, [key]: round2(amounts[key] + difference), total: remaining } : amounts
}

const WITH_LINES = { details: { include: { product: true } }, creditNotes: { include: { details: true } } }

/** Lo que aún se puede devolver de una factura, para el formulario. */
export async function getReturnable(db, invoiceId) {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId }, include: WITH_LINES })
  if (!invoice) throw new Error('Factura no existe')
  const sold = soldByProduct(invoice)
  const factor = discountFactorOf(invoice, sold)
  return [...sold.entries()].map(([productId, l]) => ({
    productId,
    name: l.product.name,
    allowsDecimals: l.product.allowsDecimals,
    sold: round2(l.quantity),
    returned: returnedOf(invoice, productId),
    net: l.net * factor,
    tax: l.tax,
    taxKind: l.taxKind ?? 'IVA',
    aiu: Boolean(l.product.aiuConcept)
  }))
}

/** Para ofrecer la devolución en efectivo: solo en ventas del punto de venta. */
export async function getPosSale(db, invoiceId) {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId }, select: { posSessionId: true, orderTotalAmountDue: true, orderTotalAfterTax: true, payments: { select: { amount: true } } } })
  if (!invoice?.posSessionId) return null
  return {
    due: Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax),
    paid: round2(invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0)),
    shiftOpen: await db.posSession.count({ where: { status: 'OPEN' } }) > 0
  }
}

// `db` debe ser el TenantPrismaClient de la empresa (req.db).
export async function createCreditNote(db, data, userId) {
  return db.$transaction(async (tx) => {
    // Bloquea la factura: dos notas a la vez no pueden devolver lo mismo.
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${Number(data.invoiceId) || 0} FOR UPDATE`
    const invoice = await tx.invoice.findUnique({
      where: { id: Number(data.invoiceId) || 0 },
      include: { ...WITH_LINES, payments: true }
    })
    if (!invoice) throw new Error('Factura no existe')

    // Nota: mientras no exista integración real con la DIAN no hay un estado
    // "aprobada por DIAN" alcanzable: solo se exige que no esté anulada.
    if (invoice.status === 'CANCELLED') throw new Error('No se puede hacer una nota crédito a una factura anulada')
    if (!data.reason?.trim()) throw new Error('Escribe el motivo de la nota crédito')
    if (!data.items?.length) throw new Error('Indica al menos una cantidad a devolver')

    const sold = soldByProduct(invoice)
    const requested = new Map()
    for (const item of data.items) {
      const line = sold.get(item.productId)
      if (!line) throw new Error('El producto no está en esta factura')
      const quantity = parseQuantity(item.quantity, { product: line.product })
      requested.set(item.productId, round2((requested.get(item.productId) || 0) + quantity))
    }

    const discountFactor = discountFactorOf(invoice, sold)

    const lines = []
    for (const [productId, quantity] of requested) {
      const { product, quantity: total, net, tax, taxKind, taxPercent } = sold.get(productId)
      const before = returnedOf(invoice, productId)
      const available = round2(total - before)
      if (quantity > available) {
        throw new Error(`De "${product.name}" se pueden devolver máximo ${available}: se vendieron ${round2(total)} y ya se devolvieron ${before}`)
      }
      // Diferencia de acumulados: varias devoluciones parciales suman
      // exactamente lo facturado, sin centavos sueltos.
      const upTo = (value, q) => round2((value * q) / total)
      const lineNet = round2(upTo(net * discountFactor, before + quantity) - upTo(net * discountFactor, before))
      const lineTax = round2(upTo(tax, before + quantity) - upTo(tax, before))
      lines.push({ product, quantity, net: lineNet, tax: lineTax, taxKind, taxPercent })
    }

    const subtotal = round2(lines.reduce((sum, l) => sum + l.net, 0))
    const tax = round2(lines.reduce((sum, l) => sum + l.tax, 0))
    const consumption = consumptionOf(lines)
    // En los contratos del 462-1 lo retenido se calculó solo sobre el AIU.
    const aiuPart = round2(lines.filter((l) => l.product.aiuConcept).reduce((sum, l) => sum + l.net, 0))
    const withheldBase = withholdingBase(invoice.aiu && { ...invoice.aiu, base: aiuPart }, subtotal)
    const due = Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax)
    // Lo que el cliente había retenido por esta parte también se devuelve: la
    // nota vale completa, pero la cartera solo baja lo que se le iba a cobrar.
    const wasWithheld = Number(invoice.withheldAmount)
    const withheld = wasWithheld > 0
      ? capWithheld(withholdingAmounts(withholdingPercents(invoice), { base: withheldBase, tax: round2(tax - consumption) }), wasWithheld, isEverythingReturned(invoice, sold, requested))
      : { total: 0 }
    const amount = Math.min(round2(subtotal + tax), round2(Math.max(0, due) + withheld.total))
    if (amount <= 0) throw new Error('La factura ya no tiene valor por acreditar')

    const creditNote = await tx.creditNote.create({
      data: {
        invoiceId: invoice.id,
        reason: data.reason.trim(),
        amount,
        tax,
        consumptionTax: consumption,
        createdBy: userId || undefined,
        details: {
          create: lines.map((l) => ({
            productId: l.product.id,
            quantity: l.quantity,
            price: l.net / l.quantity,
            tax: l.tax,
            taxKind: l.taxKind,
            taxPercent: l.taxPercent
          }))
        }
      }
    })

    // La mercancía vuelve a la bodega de donde salió.
    const sale = await tx.inventoryMovement.findFirst({
      where: { referenceId: invoice.id, type: 'SALE', reference: { in: ['INVOICE', 'INVOICE-UPDATE'] }, warehouseId: { not: null } },
      orderBy: { createdAt: 'desc' }
    })
    // Si salió con remisión, el movimiento es de la remisión y no de la factura.
    const delivered = !sale && await tx.salesDocumentInvoiceLine.findFirst({
      where: { invoiceId: invoice.id, line: { document: { type: 'DELIVERY_NOTE' } } },
      select: { line: { select: { document: { select: { warehouseId: true } } } } }
    })
    const warehouseId = sale?.warehouseId ?? (delivered ? delivered.line.document.warehouseId : null) ?? (await tx.warehouse.findFirst({ where: { isDefault: true } }))?.id
    for (const l of lines) {
      await returnStock(tx, {
        productId: l.product.id,
        quantity: l.quantity,
        type: 'RETURN',
        reference: 'CREDIT_NOTE',
        referenceId: creditNote.id,
        warehouseId,
        userId
      })
    }

    const costOf = (product, quantity) => (product.type === 'SERVICE' ? 0 : Number(product.cost || 0) * quantity)
    const soldCost = [...sold.values()].reduce((sum, l) => sum + costOf(l.product, l.quantity), 0)
    await causeCreditNote(tx, {
      creditNoteId: creditNote.id,
      invoiceId: invoice.id,
      userId,
      amount,
      tax: Math.min(tax, amount),
      consumption: Math.min(consumption, tax, amount),
      servicesShare: subtotal > 0 ? lines.filter((l) => l.product.type === 'SERVICE').reduce((sum, l) => sum + l.net, 0) / subtotal : 0,
      withheld,
      costShare: soldCost > 0 ? lines.reduce((sum, l) => sum + costOf(l.product, l.quantity), 0) / soldCost : 0
    })

    const newDue = round2(due - (amount - withheld.total))
    const paid = round2(invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0))
    // Dinero ya recibido por encima del nuevo valor: se devuelve de la caja o queda a favor.
    const refundDue = Math.max(0, round2(paid - newDue))
    const refunded = data.refundCash && refundDue > 0 ? refundDue : 0
    if (refunded) {
      if (!invoice.posSessionId) throw new Error('Solo se devuelve efectivo de la caja en ventas del punto de venta')
      const session = await tx.posSession.findFirst({ where: { status: 'OPEN' }, orderBy: { openedAt: 'desc' } })
      if (!session) throw new Error('Abre el turno de caja en el POS para poder devolver el dinero')
      // Un pago en negativo baja lo esperado en la caja de este turno y lo pagado de la venta.
      const payment = await tx.payment.create({
        data: { invoiceId: invoice.id, amount: -refunded, method: 'CASH', reference: `NC${creditNote.id}`, note: 'Devolución de dinero al cliente', createdBy: userId || null, posSessionId: session.id }
      })
      await causeCashRefund(tx, { paymentId: payment.id, userId, amount: refunded })
    }
    const kept = round2(paid - refunded)
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        orderTotalAmountDue: newDue, withheldAmount: round2(wasWithheld - withheld.total), status: settledStatus(invoice.status, newDue, kept),
        ...(refunded ? { orderAmountPaid: kept } : {})
      }
    })

    const full = await tx.creditNote.findUnique({ where: { id: creditNote.id }, include: { details: true, invoice: true } })
    return { ...full, refundDue: round2(refundDue - refunded), refunded }
  })
}

export async function listCreditNotes(db) {
  return db.creditNote.findMany({
    include: {
      invoice: { select: { id: true, orderPrefix: true, orderId: true, orderReceiverName: true, orderReceiverEmail: true, dianStatus: true } },
      details: { include: { product: { select: { id: true, name: true, sku: true } } } },
      user: { select: { name: true } },
      dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { id: true, number: true, status: true, message: true, errors: true, emailedTo: true } }
    },
    orderBy: { createdAt: 'desc' }
  })
}

export async function getCreditNoteById(db, id) {
  return db.creditNote.findUnique({
    where: { id },
    include: {
      invoice: true,
      details: { include: { product: true } },
      user: { select: { name: true } }
    }
  })
}
