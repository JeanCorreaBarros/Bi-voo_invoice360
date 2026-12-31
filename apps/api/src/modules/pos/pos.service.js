import { taxQuality } from '../../lib/parties.js'
import { createInvoiceCore } from '../invoices/invoice.service.js'
import { VISIBLE } from '../products/product.service.js'
import { createPaymentCore } from '../payments/payment.service.js'

// Cliente genérico "consumidor final" cuando el POS no captura un cliente
// puntual — NIT genérico DIAN para ventas sin identificación del comprador.
const DEFAULT_CUSTOMER = {
  name: 'Consumidor Final',
  nit: '222222222222',
  address: '-',
  phone: '',
  email: ''
}

// ===================================================
// CONFIGURACIÓN DEL POS (singleton por empresa)
// ===================================================

// Datos de la empresa para el encabezado del ticket impreso (nombre, NIT,
// dirección) — mismo modelo que usa la generación de PDF de facturas.
export async function getCompanyInfo(db) {
  const profile = await db.companyProfile.findFirst()
  if (!profile) return null
  return {
    businessName: profile.businessName,
    tradeName: profile.tradeName,
    nit: profile.nit,
    dv: profile.dv,
    address: profile.address,
    city: profile.city,
    phone: profile.phone,
    email: profile.email,
    taxQuality: taxQuality(profile)
  }
}

const SETTINGS_INCLUDE = { resolution: true, invoiceResolution: true, warehouse: true }

export async function getPosSettings(db) {
  const settings = await db.posSettings.findUnique({
    where: { id: 1 },
    include: SETTINGS_INCLUDE
  })

  return settings || { id: 1, resolutionId: null, resolution: null, invoiceResolutionId: null, invoiceResolution: null, warehouseId: null, warehouse: null }
}

// Lo que se puede elegir en la configuración, sin exigir además los permisos
// de facturación e inventario.
export async function getPosSettingsOptions(db) {
  const [resolutions, warehouses] = await Promise.all([
    db.resolution.findMany({ where: { active: true, kind: { in: ['INVOICE', 'POS'] } }, orderBy: { prefix: 'asc' } }),
    db.warehouse.findMany({ where: { active: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] })
  ])
  const settings = await db.electronicInvoiceSettings.findFirst({ select: { mode: true, posEnvironment: true } })
  return { resolutions, warehouses, electronicTickets: settings?.mode === 'OWN_SOFTWARE' && settings.posEnvironment === 'PRODUCTION' }
}

const text = (value, max) => String(value ?? '').trim().slice(0, max) || null

export async function updatePosSettings(db, body) {
  const { resolutionId, invoiceResolutionId, warehouseId } = body
  const find = async (id) => {
    const resolution = await db.resolution.findUnique({ where: { id: Number(id) } })
    if (!resolution) throw new Error('La numeración seleccionada no existe')
    if (!resolution.active) throw new Error(`La numeración ${resolution.prefix} está inactiva`)
    if (resolution.kind === 'SUPPORT') throw new Error(`La numeración ${resolution.prefix} es de documentos soporte: elige otra`)
    return resolution
  }
  if (resolutionId) {
    const resolution = await find(resolutionId)
    if (resolution.kind === 'POS') {
      const settings = await db.electronicInvoiceSettings.findFirst()
      if (settings?.mode !== 'OWN_SOFTWARE' || settings.posEnvironment !== 'PRODUCTION') {
        throw new Error('Esa numeración es de tiquetes electrónicos: primero termina de habilitarlos en Configuración → Factura electrónica')
      }
      if (!resolution.resolutionNumber || !resolution.validFrom || !resolution.validTo) throw new Error(`A la numeración ${resolution.prefix} le falta el número o la vigencia de la autorización`)
    }
  }
  if (invoiceResolutionId) {
    if ((await find(invoiceResolutionId)).kind !== 'INVOICE') throw new Error('Para las ventas con factura elige una numeración de facturas')
    if (Number(invoiceResolutionId) === Number(resolutionId)) throw new Error('La numeración de las facturas debe ser distinta a la de las ventas')
  }

  if (warehouseId) {
    const warehouse = await db.warehouse.findUnique({ where: { id: warehouseId } })
    if (!warehouse) throw new Error('La bodega seleccionada no existe')
    if (!warehouse.active) throw new Error('La bodega seleccionada está inactiva')
  }

  const data = {
    resolutionId: resolutionId ? Number(resolutionId) : null,
    warehouseId: warehouseId || null,
    // Lo que no viene en la petición se queda como está.
    ...(invoiceResolutionId !== undefined ? { invoiceResolutionId: invoiceResolutionId ? Number(invoiceResolutionId) : null } : {}),
    ...(body.registerPlate !== undefined ? { registerPlate: text(body.registerPlate, 40) } : {}),
    ...(body.registerLocation !== undefined ? { registerLocation: text(body.registerLocation, 120) } : {}),
    ...(body.registerType !== undefined ? { registerType: text(body.registerType, 60) } : {})
  }
  return db.posSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data }, include: SETTINGS_INCLUDE })
}

// ===================================================
// CATÁLOGO RÁPIDO (búsqueda por nombre / SKU / código de barras)
// ===================================================

export async function searchProducts(db, { q, limit } = {}) {
  const take = Math.min(Number(limit) || 30, 100)
  const query = (q || '').trim()

  const where = {
    active: true,
    ...VISIBLE,
    ...(query
      ? {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { sku: { contains: query, mode: 'insensitive' } },
            { barcode: { equals: query } }
          ]
        }
      : {})
  }

  return db.product.findMany({
    where,
    orderBy: { name: 'asc' },
    take,
    select: {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      type: true,
      unit: true,
      price: true,
      stock: true,
      allowsDecimals: true,
      category: true,
      taxPercent: true,
      taxKind: true
    }
  })
}

// ===================================================
// TURNO DE CAJA
// ===================================================

export async function getCurrentSession(db) {
  return db.posSession.findFirst({
    where: { status: 'OPEN' },
    include: { openedBy: { select: { id: true, name: true } } },
    orderBy: { openedAt: 'desc' }
  })
}

export async function openSession(db, { userId, openingAmount, note }) {
  const existing = await getCurrentSession(db)
  if (existing) throw new Error('Ya hay un turno de caja abierto')

  return db.$transaction(async (tx) => {
    const session = await tx.posSession.create({
      data: {
        openingAmount: Number(openingAmount) || 0,
        note: note || null,
        openedById: userId
      }
    })

    await tx.cashMovement.create({
      data: {
        type: 'OPEN',
        amount: Number(openingAmount) || 0,
        note: 'Apertura de turno POS',
        userId,
        posSessionId: session.id
      }
    })

    return session
  })
}

async function computeExpectedCash(tx, sessionId, openingAmount) {
  const [cashPayments, cashIn, cashOut] = await Promise.all([
    tx.payment.aggregate({
      where: { posSessionId: sessionId, method: 'CASH' },
      _sum: { amount: true }
    }),
    tx.cashMovement.aggregate({
      where: { posSessionId: sessionId, type: 'IN' },
      _sum: { amount: true }
    }),
    tx.cashMovement.aggregate({
      where: { posSessionId: sessionId, type: 'OUT' },
      _sum: { amount: true }
    })
  ])

  return (
    Number(openingAmount) +
    Number(cashPayments._sum.amount || 0) +
    Number(cashIn._sum.amount || 0) -
    Number(cashOut._sum.amount || 0)
  )
}

export async function addCashMovement(db, { sessionId, userId, type, amount, reference, note }) {
  if (!['IN', 'OUT'].includes(type)) {
    throw new Error('Tipo de movimiento inválido')
  }

  return db.$transaction(async (tx) => {
    const session = await tx.posSession.findUnique({ where: { id: sessionId } })
    if (!session) throw new Error('Turno no encontrado')
    if (session.status !== 'OPEN') throw new Error('El turno ya está cerrado')

    return tx.cashMovement.create({
      data: {
        type,
        amount: Number(amount),
        reference: reference || null,
        note: note || null,
        userId,
        posSessionId: sessionId
      }
    })
  })
}

export async function closeSession(db, { sessionId, userId, countedCashAmount, note }) {
  return db.$transaction(async (tx) => {
    const session = await tx.posSession.findUnique({ where: { id: sessionId } })
    if (!session) throw new Error('Turno no encontrado')
    if (session.status !== 'OPEN') throw new Error('El turno ya está cerrado')

    const expected = await computeExpectedCash(tx, sessionId, session.openingAmount)
    const counted = Number(countedCashAmount)
    const difference = counted - expected

    await tx.cashMovement.create({
      data: {
        type: 'CLOSE',
        amount: counted,
        note: 'Cierre de turno POS',
        userId,
        posSessionId: sessionId
      }
    })

    return tx.posSession.update({
      where: { id: sessionId },
      data: {
        status: 'CLOSED',
        closedById: userId,
        closedAt: new Date(),
        expectedCashAmount: expected,
        countedCashAmount: counted,
        cashDifference: difference,
        note: note ?? session.note
      }
    })
  })
}

// ===================================================
// VENTA (factura + pagos + descuento de stock, todo atómico)
// ===================================================

// `data.items`: [{ productId, quantity, price?, discount? }]
// `data.payments`: [{ method, amount, reference?, note? }]
// `data.asInvoice`: el cliente pidió factura; sale con la numeración de facturas.
// `data.customer`: { name?, nit?, address?, phone?, email? } (opcional, si no se manda se usa Consumidor Final)
export async function createSale(db, data, userId) {
  const session = await getCurrentSession(db)
  if (!session) {
    throw new Error('Debes abrir un turno de caja antes de vender')
  }

  const settings = await getPosSettings(db)
  if (!settings.resolutionId || !settings.resolution) {
    throw new Error('Falta elegir la numeración del POS en Configuración → Punto de venta')
  }

  if (data.asInvoice && !settings.invoiceResolution) {
    throw new Error('Falta elegir con qué numeración salen las facturas en Configuración → Punto de venta')
  }
  const resolution = data.asInvoice ? settings.invoiceResolution : settings.resolution
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error('El carrito está vacío')
  }
  if (!Array.isArray(data.payments) || data.payments.length === 0) {
    throw new Error('Debes registrar al menos un pago')
  }

  const customer = { ...DEFAULT_CUSTOMER, ...(data.customer || {}) }

  const invoiceItems = data.items.map((item) => ({
    productId: item.productId,
    orderItemQuantity: Number(item.quantity),
    ...(item.price !== undefined ? { orderItemPrice: Number(item.price) } : {}),
    ...(item.discount !== undefined ? { orderItemDesc: Number(item.discount) } : {})
  }))

  return db.$transaction(async (tx) => {
    const invoice = await createInvoiceCore(tx, {
      userId,
      orderPrefix: resolution.prefix,
      orderReceiverName: customer.name,
      orderReceiverNit: customer.nit,
      priceCustomerId: customer.id,
      orderReceiverAddress: customer.address,
      orderReceiverPhone: customer.phone,
      orderReceiverEmail: customer.email,
      note: data.note || 'Venta POS',
      items: invoiceItems,
      posSessionId: session.id,
      warehouseId: settings.warehouseId || undefined
    }, { numbering: ['INVOICE', 'POS'] })

    // Total a cubrir por los pagos: lo que la factura recién creada
    // determinó que se debe (ya con descuentos/retenciones aplicados).
    let remaining = Number(invoice.orderTotalAmountDue)
    let changeDue = 0
    const recordedPayments = []

    for (const p of data.payments) {
      const amount = Number(p.amount)
      if (!amount || amount <= 0) continue

      if (remaining <= 0.0001) {
        if (p.method !== 'CASH') {
          throw new Error(`No se puede pagar más del total con ${p.method}`)
        }
        changeDue += amount
        continue
      }

      const applied = Math.min(amount, remaining)
      const leftover = amount - applied

      if (leftover > 0.0001) {
        if (p.method !== 'CASH') {
          throw new Error(`El pago con ${p.method} no puede exceder el saldo pendiente`)
        }
        changeDue += leftover
      }

      recordedPayments.push({
        method: p.method,
        amount: applied,
        reference: p.reference || null,
        note: p.note || null
      })
      remaining -= applied
    }

    if (remaining > 0.01) {
      throw new Error(`Pago insuficiente: falta ${remaining.toFixed(2)} por cubrir`)
    }

    const payments = []
    for (const p of recordedPayments) {
      const payment = await createPaymentCore(
        tx,
        { invoiceId: invoice.id, ...p, posSessionId: session.id },
        userId
      )
      payments.push(payment)
    }

    const finalInvoice = await tx.invoice.findUnique({
      where: { id: invoice.id },
      include: { details: { include: { product: true } }, payments: true }
    })

    return { invoice: finalInvoice, payments, change: Math.round(changeDue * 100) / 100 }
  })
}
