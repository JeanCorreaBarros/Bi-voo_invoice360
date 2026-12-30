import { causeDebitNote } from '../../lib/accountingHooks.js'
import { lineTax, taxOf } from '../../lib/tax.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { settledStatus } from '../invoices/invoiceStatus.js'

// Nota débito: aumenta el valor de una factura ya emitida (cobros
// adicionales, intereses de mora, correcciones al alza). No toca
// inventario — es un ajuste puramente financiero.
export async function createDebitNote(db, data, userId) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${Number(data.invoiceId) || 0} FOR UPDATE`
    const invoice = await tx.invoice.findUnique({ where: { id: Number(data.invoiceId) || 0 }, include: { payments: true } })
    if (!invoice) throw new Error('Factura no existe')
    if (invoice.status === 'CANCELLED') {
      throw new Error('No se puede hacer una nota débito a una factura anulada')
    }

    if (!data.items || data.items.length === 0) {
      throw new Error('Debe enviar al menos un ítem para la nota débito')
    }

    if (!data.reason?.trim()) throw new Error('Escribe el motivo de la nota débito')

    let subtotal = 0
    let tax = 0
    let consumption = 0
    const lines = data.items.map((item) => {
      const quantity = Number(item.quantity || 1)
      const price = Number(item.price)
      if (!(quantity > 0) || !(price > 0)) throw new Error('La cantidad y el valor de cada ítem deben ser mayores a cero')
      const { taxKind, taxPercent } = taxOf(null, { taxKind: item.taxKind, taxPercent: item.taxPercent ?? 0 })
      const net = round2(quantity * price)
      subtotal += net
      const amount = lineTax(net, taxPercent)
      tax += amount
      if (taxKind === 'INC') consumption += amount
      return {
        productId: item.productId || undefined,
        description: item.description,
        quantity,
        price,
        taxPercent,
        taxKind
      }
    })

    subtotal = round2(subtotal)
    tax = round2(tax)
    consumption = round2(consumption)
    const total = round2(subtotal + tax)

    const debitNote = await tx.debitNote.create({
      data: {
        invoiceId: invoice.id,
        reason: data.reason,
        concept: data.concept || undefined,
        amount: total,
        tax,
        consumptionTax: consumption,
        createdBy: userId || undefined
      }
    })

    await tx.debitNoteDetail.createMany({
      data: lines.map((l) => ({ ...l, debitNoteId: debitNote.id }))
    })

    await causeDebitNote(tx, { debitNoteId: debitNote.id, invoice, userId, subtotal, tax, consumption })

    const newTotal = round2(Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax) + total)
    const paid = round2(invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0))
    await tx.invoice.update({
      where: { id: invoice.id },
      data: { orderTotalAmountDue: newTotal, status: settledStatus(invoice.status, newTotal, paid) }
    })

    return tx.debitNote.findUnique({
      where: { id: debitNote.id },
      include: { details: true, invoice: true }
    })
  })
}

export async function listDebitNotes(db) {
  return db.debitNote.findMany({
    include: {
      invoice: { select: { id: true, orderPrefix: true, orderId: true, orderReceiverName: true, orderReceiverEmail: true, dianStatus: true } },
      details: true,
      user: { select: { name: true } },
      dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { id: true, number: true, status: true, message: true, errors: true, emailedTo: true } }
    },
    orderBy: { createdAt: 'desc' }
  })
}

export async function getDebitNoteById(db, id) {
  return db.debitNote.findUnique({
    where: { id },
    include: { invoice: true, details: { include: { product: true } }, user: { select: { name: true } } }
  })
}
