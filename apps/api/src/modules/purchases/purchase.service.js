import { causePurchase } from '../../lib/accountingHooks.js'
import { parseQuantity } from '../../lib/quantity.js'
import { endOfRange } from '../../lib/dates.js'
import { DEFAULT_TAX, lineTax, parseTaxPercent, taxOf } from '../../lib/tax.js'
import { round2, voidEntriesOfDocument } from '../accounting/journalEntry.service.js'

function priceLine(item, product) {
  const cost = Number(item.cost)
  if (!Number.isFinite(cost) || cost < 0) throw new Error(`El costo de "${product.name}" no es válido`)
  // Un producto que se vende con consumo se compra casi siempre con IVA.
  const sellsWithConsumption = product.taxKind === 'INC' && !item.taxKind
  const { taxKind, taxPercent } = taxOf(product, sellsWithConsumption
    ? { taxKind: 'IVA', taxPercent: parseTaxPercent(item.taxPercent) ?? DEFAULT_TAX }
    : { taxKind: item.taxKind, taxPercent: item.taxPercent })
  const net = round2(cost * item.quantity)
  const tax = lineTax(net, taxPercent)
  return { cost, taxKind, taxPercent, net, tax, consumption: taxKind === 'INC' ? tax : 0 }
}

// Devolver más mercancía de la que queda dejaría existencias negativas.
async function assertStockNotNegative(tx, productIds) {
  const missing = await tx.product.findFirst({ where: { id: { in: productIds }, stock: { lt: 0 } } })
  if (missing) throw new Error(`Ya se vendió o se usó parte de "${missing.name}": no hay existencias suficientes para devolver esta compra`)
}

// La compra no puede quedar distinta de lo que se le reportó a la DIAN.
async function assertNoSupportDocument(tx, purchaseId) {
  const doc = await tx.supportDocument.findFirst({
    where: { purchaseId, status: { not: 'CANCELLED' } },
    include: { adjustments: { where: { status: 'ACTIVE' }, select: { subtotal: true } } }
  })
  if (!doc || doc.subtotal - doc.adjustments.reduce((sum, a) => sum + a.subtotal, 0) < 0.01) return
  const name = doc.number ? `${doc.prefix}-${doc.number}` : 'en borrador'
  throw new Error(doc.dianStatus === 'ACCEPTED'
    ? `La DIAN ya aceptó el documento soporte ${name} de esta compra: anúlalo primero con una nota de ajuste`
    : `Esta compra tiene el documento soporte ${name}: anúlalo primero en Documento Soporte`)
}

const paidAmount = async (tx, purchaseId) =>
  Number((await tx.purchasePayment.aggregate({ where: { purchaseId }, _sum: { amount: true } }))._sum.amount || 0)

export const createPurchase = async (db, data, userId) => {

  return db.$transaction(async (tx) => {

    let subtotal = 0
    let tax = 0
    let consumption = 0
    let total = 0

    const productsCache = []

    for (const item of data.items) {

      const product = await tx.product.findUnique({
        where: { id: item.productId }
      })

      if (!product)
        throw new Error('Producto no existe')

      if (product.type === "SERVICE")
        throw new Error('No se puede comprar un servicio')

      item.quantity = parseQuantity(item.quantity, { product })

      const line = priceLine(item, product)
      subtotal = round2(subtotal + line.net)
      tax = round2(tax + line.tax)
      consumption = round2(consumption + line.consumption)
      total = round2(subtotal + tax)

      productsCache.push({
        product,
        quantity: item.quantity,
        cost: line.cost,
        taxKind: line.taxKind,
        taxPercent: line.taxPercent,
        total: line.net
      })
    }

    const purchase = await tx.purchase.create({
      data: {
        supplierName: data.supplierName,
        supplierNit: data.supplierNit,
        invoiceNumber: data.invoiceNumber,
        subtotal,
        tax,
        consumptionTax: consumption,
        total,
        status: 'DRAFT'
      }
    })

    const defaultWarehouse = await tx.warehouse.findFirst({ where: { isDefault: true } })

    for (const item of productsCache) {

      await tx.purchaseDetail.create({
        data: {
          purchaseId: purchase.id,
          productId: item.product.id,
          quantity: item.quantity,
          cost: item.cost,
          taxKind: item.taxKind,
          taxPercent: item.taxPercent,
          total: item.total
        }
      })

      // AUMENTAR STOCK
      await tx.product.update({
        where: { id: item.product.id },
        data: {
          stock: {
            increment: item.quantity
          }
        }
      })

      // MOVIMIENTO INVENTARIO
      await tx.inventoryMovement.create({
        data: {
          productId: item.product.id,
          type: "PURCHASE",
          quantity: item.quantity,
          reference: "PURCHASE",
          referenceId: purchase.id,
          warehouseId: defaultWarehouse?.id
        }
      })
    }

    // CAUSACIÓN CONTABLE AUTOMÁTICA (si el evento está activo)
    await causePurchase(tx, {
      purchaseId: purchase.id,
      date: purchase.date,
      userId,
      subtotal,
      tax,
      consumption
    })

    return purchase
  })
}

export const getPurchases = async (db, query) => {
  const {
    page = 1,
    limit = 10,
    supplier,
    startDate,
    endDate,
    status
  } = query

  const where = {}

  if (supplier) {
    where.supplierName = {
      contains: supplier,
      mode: 'insensitive'
    }
  }

  if (status) {
    where.status = status
  }

  if (startDate && endDate) {
    where.date = {
      gte: new Date(startDate),
      lte: endOfRange(endDate)
    }
  }

  const purchases = await db.purchase.findMany({
    where,
    include: {
      details: {
        include: { product: true }
      },
      supportDocuments: { where: { status: { not: 'CANCELLED' } }, select: { id: true, prefix: true, number: true, dianStatus: true } }
    },
    skip: (page - 1) * Number(limit),
    take: Number(limit),
    orderBy: { date: 'desc' }
  })

  const total = await db.purchase.count({ where })

  return {
    total,
    page: Number(page),
    totalPages: Math.ceil(total / Number(limit)),
    data: purchases
  }
}

export const getPurchaseById = async (db, id) => {
  return db.purchase.findUnique({
    where: { id: Number(id) },
    include: {
      details: {
        include: { product: true }
      }
    }
  })
}

export const cancelPurchase = async (db, id, userId) => {

  return db.$transaction(async (tx) => {

    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id} FOR UPDATE`
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: { details: true }
    })

    if (!purchase)
      throw new Error('Compra no existe')

    if (purchase.status === 'CANCELLED')
      throw new Error('La compra ya está cancelada')

    if (purchase.openingBalanceId)
      throw new Error('Es un saldo inicial del programa anterior: se corrige deshaciendo la carga en Saldos Iniciales')

    if (await paidAmount(tx, id) > 0)
      throw new Error('La compra tiene pagos registrados: no se puede anular')

    await assertNoSupportDocument(tx, id)

    // Condicionado: si dos personas anulan a la vez, solo una sigue.
    const { count } = await tx.purchase.updateMany({
      where: { id, status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED' }
    })
    if (count === 0) throw new Error('La compra ya está cancelada')

    // 🔥 Revertir inventario
    const defaultWarehouseCancel = await tx.warehouse.findFirst({ where: { isDefault: true } })

    for (const detail of purchase.details) {

      await tx.product.update({
        where: { id: detail.productId },
        data: {
          stock: {
            decrement: Number(detail.quantity)
          }
        }
      })

      await tx.inventoryMovement.create({
        data: {
          productId: detail.productId,
          type: 'ADJUSTMENT',
          quantity: Number(detail.quantity),
          reference: 'PURCHASE_CANCEL',
          referenceId: purchase.id,
          userId,
          warehouseId: defaultWarehouseCancel?.id
        }
      })
    }

    await assertStockNotNegative(tx, purchase.details.map((d) => d.productId))
    await voidEntriesOfDocument(tx, { source: 'PURCHASE', sourceId: id })

    return tx.purchase.findUnique({ where: { id } })
  })
}

export const updatePurchase = async (db, id, data, userId) => {

  return db.$transaction(async (tx) => {

    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id} FOR UPDATE`
    const existing = await tx.purchase.findUnique({
      where: { id },
      include: { details: true }
    })

    if (!existing)
      throw new Error('Compra no existe')

    if (existing.status === 'CANCELLED')
      throw new Error('No se puede editar una compra cancelada')

    if (existing.openingBalanceId)
      throw new Error('Es un saldo inicial del programa anterior: se corrige deshaciendo la carga en Saldos Iniciales')

    if (existing.status !== 'DRAFT')
      throw new Error('Solo se puede editar compras en estado DRAFT')

    if (!data.items?.length)
      throw new Error('Agrega al menos un producto')

    await assertNoSupportDocument(tx, id)

    // 🔥 1. Revertir inventario anterior
    const defaultWarehouseUpdate = await tx.warehouse.findFirst({ where: { isDefault: true } })

    for (const detail of existing.details) {
      await tx.product.update({
        where: { id: detail.productId },
        data: {
          stock: {
            decrement: Number(detail.quantity)
          }
        }
      })
      await tx.inventoryMovement.create({
        data: {
          productId: detail.productId,
          type: 'ADJUSTMENT',
          quantity: Number(detail.quantity),
          reference: 'PURCHASE_UPDATE_REVERT',
          referenceId: id,
          warehouseId: defaultWarehouseUpdate?.id
        }
      })
    }

    // 🔥 2. Eliminar detalles anteriores
    await tx.purchaseDetail.deleteMany({
      where: { purchaseId: id }
    })

    let subtotal = 0
    let tax = 0
    let consumption = 0
    let total = 0

    // 🔥 3. Insertar nuevos detalles y actualizar stock
    for (const item of data.items) {

      const product = await tx.product.findUnique({
        where: { id: item.productId }
      })

      if (!product)
        throw new Error('Producto no existe')

      if (product.type === "SERVICE")
        throw new Error('No se puede comprar un servicio')

      item.quantity = parseQuantity(item.quantity, { product })
      const line = priceLine(item, product)
      subtotal = round2(subtotal + line.net)
      tax = round2(tax + line.tax)
      consumption = round2(consumption + line.consumption)
      total = round2(subtotal + tax)

      await tx.purchaseDetail.create({
        data: {
          purchaseId: id,
          productId: item.productId,
          quantity: item.quantity,
          cost: line.cost,
          taxKind: line.taxKind,
          taxPercent: line.taxPercent,
          total: line.net
        }
      })

      await tx.product.update({
        where: { id: item.productId },
        data: {
          stock: {
            increment: item.quantity
          }
        }
      })

      await tx.inventoryMovement.create({
        data: {
          productId: item.productId,
          type: 'PURCHASE', // entrada: ADJUSTMENT la restaba del kardex
          quantity: item.quantity,
          reference: 'PURCHASE_UPDATE',
          referenceId: id,
          warehouseId: defaultWarehouseUpdate?.id
        }
      })
    }

    await assertStockNotNegative(tx, existing.details.map((d) => d.productId))
    const paid = await paidAmount(tx, id)
    if (total < paid - 0.01)
      throw new Error(`Ya se pagaron ${paid.toFixed(2)} de esta compra: el total no puede quedar en ${total.toFixed(2)}`)

    // El comprobante automático se reemplaza por uno con los valores nuevos.
    if (await voidEntriesOfDocument(tx, { source: 'PURCHASE', sourceId: id }) > 0) {
      const entry = await causePurchase(tx, { purchaseId: id, date: existing.date, userId, subtotal, tax, consumption, replacing: true })
      if (!entry) throw new Error('Completa las cuentas en Contabilidad → Configuración Contable antes de editar esta compra')
    }

    // 🔥 4. Actualizar compra
    const updated = await tx.purchase.update({
      where: { id },
      data: {
        supplierName: data.supplierName,
        supplierNit: data.supplierNit,
        invoiceNumber: data.invoiceNumber,
        subtotal,
        tax,
        consumptionTax: consumption,
        total
      }
    })

    return updated
  })
}
