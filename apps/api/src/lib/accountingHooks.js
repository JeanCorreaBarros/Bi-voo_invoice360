import { createJournalEntryInTx, round2 } from '../modules/accounting/journalEntry.service.js'

// Causación automática (Fase A): reglas contables deterministas, sin IA real
// todavía. Se activan/desactivan con los mismos toggles de "Eventos de
// Automatización" en Configuración > Integración IA (fact_causacion_automatica,
// cont_causacion_compras, cont_causacion_pagos) — no requieren un proveedor
// de IA configurado, son reglas fijas de causación.
//
// Todas reciben `tx`: la transacción YA ABIERTA por el servicio que llama
// (invoice/purchase/payment .service.js), para que la creación del
// comprobante sea atómica con el documento que lo origina. Si el evento no
// está activo o falta parametrización, devuelven `null` sin error (no
// bloquean la operación de negocio). Si el evento SÍ está activo y falla la
// creación del comprobante, el error se propaga y revierte toda la
// transacción — con causación activada, un documento sin su comprobante
// contable es un error real, no algo que deba pasar en silencio.

async function isEventEnabled(tx, eventId) {
  const settings = await tx.aIIntegrationSettings.findFirst()
  return Boolean(settings?.enabledEvents?.includes(eventId))
}

async function getAccountingSettings(tx) {
  return tx.accountingSettings.findFirst()
}

const WITHHELD = [['retefuente', 'Retención en la fuente'], ['reteica', 'ReteICA'], ['reteiva', 'ReteIVA']]

// Una línea por cada retención, en su cuenta de anticipo de impuestos.
function withheldLines(settings, withheld, side) {
  return WITHHELD.filter(([key]) => withheld?.[key] > 0).map(([key, description]) => {
    const accountId = settings[`${key}AccountId`]
    if (!accountId) throw new Error(`Elige la cuenta de ${description} en Contabilidad → Configuración Contable`)
    return { accountId, debit: 0, credit: 0, [side]: round2(withheld[key]), description }
  })
}

// IVA e impuesto al consumo, cada uno en su cuenta. `tax` trae los dos.
function taxLines(settings, tax, consumption, side, ivaDescription) {
  const inc = round2(consumption || 0)
  if (inc > 0 && !settings.consumptionTaxAccountId) {
    throw new Error('Elige la cuenta del impuesto al consumo en Contabilidad → Configuración Contable')
  }
  return [
    { accountId: settings.salesTaxAccountId, debit: 0, credit: 0, [side]: round2(tax - inc), description: ivaDescription },
    ...(inc > 0 ? [{ accountId: settings.consumptionTaxAccountId, debit: 0, credit: 0, [side]: inc, description: 'Impuesto al consumo' }] : [])
  ]
}

const SERVICES = 'Servicios prestados'
// La cuenta donde quedó el ingreso por servicios de esa venta, si la tuvo.
const servicesAccountOf = (sale) => sale?.lines.find((l) => l.description === SERVICES)?.accountId

// Factura de venta: Débito Cartera (y lo que el cliente retiene), Crédito
// Ventas + IVA generado.
// Si hay costo de mercancía vendida: además Débito Costo de Venta / Crédito Inventario.
export async function causeInvoiceSale(tx, { invoiceId, date, userId, subtotal, services = 0, tax, consumption = 0, costOfGoods, withheld, replacing = false }) {
  if (!replacing && !(await isEventEnabled(tx, 'fact_causacion_automatica'))) return null

  const settings = await getAccountingSettings(tx)
  if (!settings?.accountsReceivableAccountId || !settings?.salesAccountId || !settings?.salesTaxAccountId) {
    return null
  }

  const total = round2(Number(subtotal) + Number(tax) - (withheld?.total ?? 0))

  // Sin cuenta de servicios, todo va a la de ventas.
  const ofServices = settings.servicesAccountId ? Number(services) : 0
  const lines = [
    { accountId: settings.accountsReceivableAccountId, debit: total, credit: 0, description: 'Cartera' },
    ...withheldLines(settings, withheld, 'debit'),
    ...(ofServices < round2(subtotal) || !ofServices ? [{ accountId: settings.salesAccountId, debit: 0, credit: round2(subtotal - ofServices), description: 'Venta' }] : []),
    ...(ofServices > 0 ? [{ accountId: settings.servicesAccountId, debit: 0, credit: ofServices, description: SERVICES }] : []),
    ...taxLines(settings, tax, consumption, 'credit', 'IVA generado').filter((l) => l.credit > 0 || !consumption)
  ]

  if (Number(costOfGoods) > 0 && settings.costOfSalesAccountId && settings.inventoryAccountId) {
    const cost = round2(costOfGoods)
    lines.push(
      { accountId: settings.costOfSalesAccountId, debit: cost, credit: 0, description: 'Costo de venta' },
      { accountId: settings.inventoryAccountId, debit: 0, credit: cost, description: 'Salida de inventario' }
    )
  }

  return createJournalEntryInTx(tx, {
    type: 'DIARIO',
    date,
    description: 'Causación automática de factura de venta',
    source: 'INVOICE',
    sourceId: String(invoiceId),
    createdBy: userId,
    lines
  })
}

// Nota crédito: lo contrario de la venta. Solo si la venta tiene comprobante:
// sin él, bajar cartera e ingresos dejaría cuentas en negativo.
// `costShare` es la parte del costo de la venta que vuelve al inventario.
export async function causeCreditNote(tx, { creditNoteId, invoiceId, userId, amount, tax, consumption = 0, servicesShare = 0, withheld, costShare }) {
  const sale = await tx.journalEntry.findFirst({
    where: { source: 'INVOICE', sourceId: String(invoiceId), status: 'POSTED' },
    include: { lines: true }
  })
  if (!sale) return null

  const settings = await getAccountingSettings(tx)
  if (!settings?.accountsReceivableAccountId || !settings?.salesAccountId || !settings?.salesTaxAccountId) {
    throw new Error('Completa las cuentas en Contabilidad → Configuración Contable antes de crear la nota crédito')
  }

  const servicesAccountId = servicesAccountOf(sale)
  const ofServices = servicesAccountId ? round2((amount - tax) * servicesShare) : 0
  const lines = [
    { accountId: settings.salesAccountId, debit: round2(amount - tax - ofServices), credit: 0, description: 'Devolución en venta' },
    { accountId: servicesAccountId, debit: ofServices, credit: 0, description: 'Devolución de servicios' },
    ...taxLines(settings, tax, consumption, 'debit', 'IVA de la devolución'),
    { accountId: settings.accountsReceivableAccountId, debit: 0, credit: round2(amount - (withheld?.total ?? 0)), description: 'Cartera' },
    ...withheldLines(settings, withheld, 'credit')
  ].filter((l) => l.debit > 0 || l.credit > 0)

  // El costo sale del comprobante de la venta: el del producto pudo cambiar.
  const soldCost = sale.lines
    .filter((l) => l.accountId === settings.inventoryAccountId)
    .reduce((sum, l) => sum + Number(l.credit), 0)
  const cost = round2(soldCost * costShare)
  if (cost > 0 && settings.costOfSalesAccountId) {
    lines.push(
      { accountId: settings.inventoryAccountId, debit: cost, credit: 0, description: 'Entrada de inventario' },
      { accountId: settings.costOfSalesAccountId, debit: 0, credit: cost, description: 'Costo de venta' }
    )
  }

  return createJournalEntryInTx(tx, {
    type: 'DIARIO',
    date: new Date(),
    description: 'Causación automática de nota crédito',
    source: 'CREDIT_NOTE',
    sourceId: String(creditNoteId),
    createdBy: userId,
    lines
  })
}

// Nota débito: Débito Cartera, Crédito Ventas + IVA. Las facturas del programa
// anterior tienen su cartera en el comprobante de saldos iniciales.
export async function causeDebitNote(tx, { debitNoteId, invoice, userId, subtotal, tax, consumption = 0 }) {
  const sale = invoice.openingBalanceId ? null : await tx.journalEntry.findFirst({
    where: { source: 'INVOICE', sourceId: String(invoice.id), status: 'POSTED' },
    include: { lines: true }
  })
  if (invoice.openingBalanceId ? !(await isEventEnabled(tx, 'fact_causacion_automatica')) : !sale) return null

  const settings = await getAccountingSettings(tx)
  if (!settings?.accountsReceivableAccountId || !settings?.salesAccountId || !settings?.salesTaxAccountId) {
    throw new Error('Completa las cuentas en Contabilidad → Configuración Contable antes de crear la nota débito')
  }
  // Si la factura era solo de servicios, el cobro adicional también lo es.
  const onlyServices = !sale?.lines.some((l) => l.description === 'Venta') && servicesAccountOf(sale)
  const incomeAccountId = onlyServices || settings.salesAccountId

  return createJournalEntryInTx(tx, {
    type: 'DIARIO',
    date: new Date(),
    description: 'Causación automática de nota débito',
    source: 'DEBIT_NOTE',
    sourceId: String(debitNoteId),
    createdBy: userId,
    lines: [
      { accountId: settings.accountsReceivableAccountId, debit: round2(subtotal + tax), credit: 0, description: 'Cartera' },
      { accountId: incomeAccountId, debit: 0, credit: round2(subtotal), description: 'Cobro adicional' },
      ...taxLines(settings, tax, consumption, 'credit', 'IVA generado')
    ].filter((l) => l.debit > 0 || l.credit > 0)
  })
}

// Compra: Débito Inventario + IVA descontable, Crédito Proveedores.
// Simplificación de fase A: el IVA de la compra se lleva a la misma cuenta
// "IVA por pagar" (posición neta), no a una cuenta de IVA descontable separada.
// El impuesto al consumo nunca se descuenta, y el IVA tampoco si la empresa no
// es responsable de IVA (restaurantes, por ejemplo): los dos van al costo.
export async function causePurchase(tx, { purchaseId, date, userId, subtotal, tax: taxes, consumption = 0, replacing = false }) {
  if (!replacing && !(await isEventEnabled(tx, 'cont_causacion_compras'))) return null

  const settings = await getAccountingSettings(tx)
  if (!settings?.inventoryAccountId || !settings?.accountsPayableAccountId) return null

  const tax = settings.purchaseTaxToCost ? 0 : round2(taxes - consumption)
  const total = round2(Number(subtotal) + Number(taxes))
  const lines = [
    { accountId: settings.inventoryAccountId, debit: round2(total - (settings.salesTaxAccountId ? tax : 0)), credit: 0, description: 'Compra de mercancía' }
  ]

  if (Number(tax) > 0 && settings.salesTaxAccountId) {
    lines.push({ accountId: settings.salesTaxAccountId, debit: round2(tax), credit: 0, description: 'IVA descontable' })
  }

  lines.push({
    accountId: settings.accountsPayableAccountId,
    debit: 0,
    credit: total,
    description: 'Proveedores'
  })

  return createJournalEntryInTx(tx, {
    type: 'DIARIO',
    date,
    description: 'Causación automática de compra',
    source: 'PURCHASE',
    sourceId: String(purchaseId),
    createdBy: userId,
    lines
  })
}

// Pago recibido de un cliente: Débito Caja/Bancos (según método), Crédito Cartera.
export async function causeInvoicePayment(tx, { paymentId, date, userId, amount, method, bankLedgerAccountId }) {
  if (!(await isEventEnabled(tx, 'cont_causacion_pagos'))) return null

  const settings = await getAccountingSettings(tx)
  // Si el banco elegido tiene su propia cuenta del PUC, el dinero entra a esa.
  const debitAccountId = method === 'CASH' ? settings?.cashAccountId : bankLedgerAccountId || settings?.bankAccountId
  if (!debitAccountId || !settings?.accountsReceivableAccountId) return null

  const lines = [
    { accountId: debitAccountId, debit: round2(amount), credit: 0, description: 'Recaudo' },
    { accountId: settings.accountsReceivableAccountId, debit: 0, credit: round2(amount), description: 'Aplicación a cartera' }
  ]

  return createJournalEntryInTx(tx, {
    type: 'INGRESO',
    date,
    description: 'Causación automática de pago recibido',
    source: 'PAYMENT',
    sourceId: String(paymentId),
    createdBy: userId,
    lines
  })
}

// Pago A un proveedor: Débito Proveedores, Crédito Caja/Bancos (según método).
// Reutiliza el mismo evento que el pago recibido de cliente (ambos son
// "causación automática de pagos", solo cambia el sentido del asiento).
export async function causePurchasePayment(tx, { purchasePaymentId, date, userId, amount, method }) {
  if (!(await isEventEnabled(tx, 'cont_causacion_pagos'))) return null

  const settings = await getAccountingSettings(tx)
  const creditAccountId = method === 'CASH' ? settings?.cashAccountId : settings?.bankAccountId
  if (!creditAccountId || !settings?.accountsPayableAccountId) return null

  const lines = [
    { accountId: settings.accountsPayableAccountId, debit: round2(amount), credit: 0, description: 'Aplicación a cuentas por pagar' },
    { accountId: creditAccountId, debit: 0, credit: round2(amount), description: 'Pago a proveedor' }
  ]

  return createJournalEntryInTx(tx, {
    type: 'EGRESO',
    date,
    description: 'Causación automática de pago a proveedor',
    source: 'PURCHASE_PAYMENT',
    sourceId: String(purchasePaymentId),
    createdBy: userId,
    lines
  })
}
