import { roundQty } from '../../lib/quantity.js'

/** Lo que hace falta de cada línea para saber cuánto falta por convertir. */
export const LINE_USAGE = {
  children: { select: { quantity: true, discount: true, document: { select: { status: true } } } },
  invoiceLines: { where: { active: true }, select: { quantity: true, discount: true } }
}

const activeUses = (line) => [
  ...line.children.filter((c) => c.document.status !== 'CANCELLED'),
  ...line.invoiceLines
]
const sum = (rows, field) => roundQty(rows.reduce((total, r) => total + Number(r[field]), 0))

/** Cantidad y descuento que esta línea todavía no ha pasado a otro documento. */
export function pendingOf(line) {
  const uses = activeUses(line)
  return {
    quantity: roundQty(Number(line.quantity) - sum(uses, 'quantity')),
    discount: roundQty(Number(line.discount) - sum(uses, 'discount'))
  }
}

export async function refreshProgress(tx, documentIds) {
  for (const id of new Set(documentIds.filter(Boolean))) {
    const lines = await tx.salesDocumentLine.findMany({ where: { documentId: id }, include: LINE_USAGE })
    const progress = lines.every((l) => pendingOf(l).quantity <= 0) ? 'DONE'
      : lines.some((l) => activeUses(l).length > 0) ? 'PARTIAL' : 'NONE'
    await tx.salesDocument.update({ where: { id }, data: { progress } })
  }
}

/** Al anular una factura, lo que cubría vuelve a quedar por facturar. */
export async function releaseInvoiceDocuments(tx, invoiceId) {
  const links = await tx.salesDocumentInvoiceLine.findMany({
    where: { invoiceId, active: true },
    select: { line: { select: { documentId: true } } }
  })
  if (links.length === 0) return
  await tx.salesDocumentInvoiceLine.updateMany({ where: { invoiceId }, data: { active: false } })
  await refreshProgress(tx, links.map((l) => l.line.documentId))
}
