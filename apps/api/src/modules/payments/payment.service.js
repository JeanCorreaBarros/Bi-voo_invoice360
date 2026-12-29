import { causeInvoicePayment } from '../../lib/accountingHooks.js'

// Igual que en invoice.service.js: `createPayment` abre su propia
// transacción, `createPaymentCore` recibe un `tx` ya abierto para poder
// registrar varios pagos (efectivo + tarjeta + ...) junto con la factura
// del POS en una sola transacción atómica.
export async function createPayment(db, data, userId) {
  return db.$transaction(async (tx) => createPaymentCore(tx, data, userId))
}

export async function createPaymentCore(tx, data, userId) {
    const amount = Number(data.amount)
    if (!Number.isFinite(amount) || amount <= 0)
      throw new Error("El valor del pago debe ser mayor a cero")

    // Bloquea la factura hasta terminar: dos pagos simultáneos (doble clic)
    // no pueden pasar los dos la validación de saldo.
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${Number(data.invoiceId)} FOR UPDATE`

    // 1️⃣ buscar factura
    const invoice = await tx.invoice.findUnique({
      where: { id: data.invoiceId },
      include: { payments: true }
    })

    if (!invoice)
      throw new Error("Factura no existe")

    if (invoice.status === "CANCELLED")
      throw new Error("Factura cancelada")

    const alreadyPaid = invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0)
    const totalInvoice = Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax)
    const balance = totalInvoice - alreadyPaid
    if (amount > balance + 0.01) {
      throw new Error(
        balance <= 0
          ? "La factura no tiene saldo pendiente"
          : `El pago (${amount}) supera el saldo pendiente (${balance.toFixed(2)})`
      )
    }

    // Cuenta bancaria donde entró el dinero (opcional; el efectivo va a caja)
    const bankAccount = data.bankAccountId && data.method !== 'CASH'
      ? await tx.bankAccount.findFirst({ where: { id: String(data.bankAccountId), active: true } })
      : null
    if (data.bankAccountId && data.method !== 'CASH' && !bankAccount)
      throw new Error("La cuenta bancaria elegida no existe o está inactiva")

    // 2️⃣ crear pago
    const payment = await tx.payment.create({
      data: {
        invoiceId: data.invoiceId,
        amount,
        method: data.method,
        reference: data.reference || null,
        note: data.note || null,
        bankAccountId: bankAccount?.id ?? null,
        createdBy: userId || null,
        posSessionId: data.posSessionId || null
      }
    })

    // CAUSACIÓN CONTABLE AUTOMÁTICA (si el evento está activo)
    await causeInvoicePayment(tx, {
      paymentId: payment.id,
      date: new Date(),
      userId,
      amount: data.amount,
      method: data.method,
      bankLedgerAccountId: bankAccount?.accountId
    })

    // 3️⃣ calcular total pagado
    const totalPaid = Math.round((alreadyPaid + amount) * 100) / 100

    let status = "PENDING"

    if (totalPaid === 0) {
      status = "PENDING"
    }

    else if (totalPaid < totalInvoice) {
      status = "PARTIAL"
    }

    else {
      status = "PAID"
    }

    // 4️⃣ actualizar factura
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        orderAmountPaid: totalPaid,
        status
      }
    })

    return payment
}
