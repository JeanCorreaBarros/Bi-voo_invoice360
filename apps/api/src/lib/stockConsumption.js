import { getOrCreateDefaultWarehouse } from '../modules/warehouses/warehouse.service.js'
import { parseQuantity, roundQty } from './quantity.js'

// Punto único donde se descuenta/devuelve stock por una venta o devolución.
// Sabe manejar dos casos que un `tx.product.update` simple no puede:
//
//  - KIT: el producto vendido no tiene stock propio, así que se "explota"
//    en sus componentes (ProductComponent) y se aplica el mismo movimiento
//    a cada uno, recursivamente (permite kits de kits, con un límite de
//    profundidad defensivo).
//  - Lotes (tracksBatches): en vez de un solo movimiento, se consume por
//    FEFO (el lote que vence primero, sale primero) — puede generar varios
//    InventoryMovement, uno por lote tocado.
//
// Se usa `tx` (cliente dentro de una transacción Prisma) en ambas
// funciones porque siempre se llaman desde dentro de un $transaction en
// invoice.service.js / creditNote.service.js.

const MAX_KIT_DEPTH = 5

export async function consumeStock(tx, {
  productId,
  quantity,
  type = 'SALE',
  reference,
  referenceId,
  warehouseId,
  userId,
  reason,
  depth = 0
}) {
  if (depth > MAX_KIT_DEPTH) {
    throw new Error('Profundidad de kit excedida (¿kits que se referencian entre sí?)')
  }

  const product = await tx.product.findUnique({ where: { id: productId } })
  if (!product) throw new Error('Producto no existe')

  if (product.type === 'SERVICE') return

  if (product.type === 'KIT') {
    const components = await tx.kitComponent.findMany({ where: { kitProductId: productId } })
    if (components.length === 0) {
      throw new Error(`El kit "${product.name}" no tiene componentes configurados`)
    }
    for (const c of components) {
      await consumeStock(tx, {
        productId: c.componentProductId,
        quantity: roundQty(c.quantity * quantity),
        type, reference, referenceId, warehouseId, userId, reason,
        depth: depth + 1
      })
    }
    return
  }

  quantity = parseQuantity(quantity, { product })

  if (product.stock < quantity) {
    throw new Error(`Stock insuficiente de "${product.name}": disponible ${product.stock}, requerido ${quantity}`)
  }

  await tx.product.update({ where: { id: productId }, data: { stock: { decrement: quantity } } })

  if (!product.tracksBatches) {
    await tx.inventoryMovement.create({
      data: { productId, type, quantity, reference, referenceId, warehouseId, userId, reason }
    })
    return
  }

  // Consumo FEFO: lotes con fecha de vencimiento más próxima primero;
  // los que no tienen fecha se consumen de último (orden natural de
  // Postgres para NULLS en ASC).
  let remaining = quantity
  const batches = await tx.productBatch.findMany({
    where: { productId, active: true, quantity: { gt: 0 } },
    orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }]
  })

  for (const batch of batches) {
    if (remaining <= 0) break
    const take = Math.min(batch.quantity, remaining)
    if (take <= 0) continue

    await tx.productBatch.update({ where: { id: batch.id }, data: { quantity: { decrement: take } } })
    await tx.inventoryMovement.create({
      data: { productId, type, quantity: take, reference, referenceId, warehouseId, userId, reason, batchId: batch.id }
    })
    remaining = roundQty(remaining - take)
  }

  // El producto puede tener stock "general" no asignado a ningún lote
  // registrado (por ejemplo, si se ajustó manualmente antes de crear
  // lotes). Ese remanente se descuenta igual, sin lote asociado.
  if (remaining > 0) {
    await tx.inventoryMovement.create({
      data: { productId, type, quantity: remaining, reference, referenceId, warehouseId, userId, reason }
    })
  }
}

export async function returnStock(tx, {
  productId,
  quantity,
  type = 'RETURN',
  reference,
  referenceId,
  warehouseId,
  userId,
  reason,
  depth = 0
}) {
  if (depth > MAX_KIT_DEPTH) {
    throw new Error('Profundidad de kit excedida (¿kits que se referencian entre sí?)')
  }

  const product = await tx.product.findUnique({ where: { id: productId } })
  if (!product) throw new Error('Producto no existe')

  if (product.type === 'SERVICE') return

  if (product.type === 'KIT') {
    const components = await tx.kitComponent.findMany({ where: { kitProductId: productId } })
    for (const c of components) {
      await returnStock(tx, {
        productId: c.componentProductId,
        quantity: roundQty(c.quantity * quantity),
        type, reference, referenceId, warehouseId, userId, reason,
        depth: depth + 1
      })
    }
    return
  }

  quantity = parseQuantity(quantity, { product })

  await tx.product.update({ where: { id: productId }, data: { stock: { increment: quantity } } })

  // Nota: una devolución no intenta adivinar de qué lote salió la
  // mercancía originalmente — para productos con lotes, el stock general
  // sube pero queda "sin lote"; se puede reconciliar manualmente desde
  // Inventario > Lotes si hace falta.
  await tx.inventoryMovement.create({
    data: { productId, type, quantity, reference, referenceId, warehouseId, userId, reason }
  })
}

// Suma en `totals` lo que un ítem descuenta de inventario, abriendo los kits
// en sus componentes.
async function addLeafQuantities(tx, totals, productId, quantity, depth = 0) {
  if (depth > MAX_KIT_DEPTH) return
  const product = await tx.product.findUnique({ where: { id: productId } })
  if (!product || product.type === 'SERVICE') return
  if (product.type !== 'KIT') {
    totals.set(productId, roundQty((totals.get(productId) || 0) + quantity))
    return
  }
  const components = await tx.kitComponent.findMany({ where: { kitProductId: productId } })
  for (const c of components) {
    await addLeafQuantities(tx, totals, c.componentProductId, roundQty(c.quantity * quantity), depth + 1)
  }
}

// Deshace la salida de inventario de una factura (al anularla o antes de
// reemplazar sus ítems). Parte de los movimientos que la factura SÍ generó,
// así cada unidad vuelve a la bodega y al lote de donde salió, y la receta
// de un kit puede haber cambiado desde la venta sin afectar la devolución.
export async function reverseInvoiceStock(tx, { invoice, userId }) {
  const movements = await tx.inventoryMovement.findMany({
    where: {
      referenceId: invoice.id,
      reference: { in: ['INVOICE', 'INVOICE-UPDATE', 'INVOICE_REVERT'] }
    }
  })

  const groups = new Map()
  for (const m of movements) {
    const key = `${m.productId}|${m.warehouseId}|${m.batchId}`
    const group = groups.get(key) || { productId: m.productId, warehouseId: m.warehouseId, batchId: m.batchId, quantity: 0 }
    group.quantity = roundQty(group.quantity + (m.type === 'SALE' ? m.quantity : -m.quantity))
    groups.set(key, group)
  }
  const pending = [...groups.values()].filter((g) => g.quantity > 0)

  // Facturas editadas con versiones anteriores: la edición devolvía el stock
  // sin dejar movimiento. Ahí el kardex necesita la devolución completa, pero
  // al stock solo le falta lo que la factura tiene hoy.
  const isLegacyEdit =
    movements.some((m) => m.reference === 'INVOICE-UPDATE') &&
    !movements.some((m) => m.reference === 'INVOICE_REVERT')

  const stockToReturn = new Map()
  if (isLegacyEdit || movements.length === 0) {
    for (const d of invoice.details) {
      if (d.productId) await addLeafQuantities(tx, stockToReturn, d.productId, Number(d.orderItemQuantity))
    }
  } else {
    for (const g of pending) stockToReturn.set(g.productId, roundQty((stockToReturn.get(g.productId) || 0) + g.quantity))
  }

  for (const [productId, quantity] of stockToReturn) {
    await tx.product.update({ where: { id: productId }, data: { stock: { increment: quantity } } })
  }

  for (const g of pending) {
    if (g.batchId) {
      await tx.productBatch.update({ where: { id: g.batchId }, data: { quantity: { increment: g.quantity } } })
    }
    await tx.inventoryMovement.create({
      data: { ...g, type: 'RETURN', reference: 'INVOICE_REVERT', referenceId: invoice.id, userId: userId || undefined }
    })
  }
}

// Devuelve lo que salió con un documento que se anula completo (una remisión),
// a la misma bodega y al mismo lote de donde salió.
export async function returnDocumentStock(tx, { reference, referenceId, userId }) {
  const movements = await tx.inventoryMovement.findMany({ where: { reference, referenceId, type: 'SALE' } })
  for (const m of movements) {
    await tx.product.update({ where: { id: m.productId }, data: { stock: { increment: m.quantity } } })
    if (m.batchId) await tx.productBatch.update({ where: { id: m.batchId }, data: { quantity: { increment: m.quantity } } })
    await tx.inventoryMovement.create({
      data: {
        productId: m.productId, quantity: m.quantity, warehouseId: m.warehouseId, batchId: m.batchId,
        type: 'RETURN', reference: `${reference}_REVERT`, referenceId, userId: userId || undefined
      }
    })
  }
}

// Existencias con las que nace un producto o variante: dejan su movimiento
// en la bodega, si no el kardex arranca en cero y no cuadra con el stock.
export async function recordInitialStock(tx, product, userId) {
  if (product.stock <= 0 || ['SERVICE', 'KIT'].includes(product.type)) return
  const warehouse = await getOrCreateDefaultWarehouse(tx)
  await tx.inventoryMovement.create({
    data: {
      productId: product.id,
      type: 'IN',
      quantity: product.stock,
      reference: 'INITIAL_STOCK',
      reason: 'Existencia inicial',
      warehouseId: warehouse.id,
      userId: userId || undefined
    }
  })
}

// Existencias (se permite cero). `product` define si acepta decimales.
export function parseStock(value, product, label = 'El stock') {
  return parseQuantity(value ?? 0, { product, label, allowZero: true })
}
