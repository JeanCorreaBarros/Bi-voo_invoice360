import { parseStock } from '../../lib/stockConsumption.js'
import { roundQty } from '../../lib/quantity.js'
import { getOrCreateDefaultWarehouse } from '../warehouses/warehouse.service.js'

export async function moveStock(db, data) {
  return db.$transaction((tx) => moveStockInTx(tx, data))
}

export async function moveStockInTx(tx, { productId, type, quantity, reason, warehouseId, userId }) {
  if (!['IN', 'OUT', 'ADJUST'].includes(type)) throw new Error('Tipo de movimiento inválido')
  const product = await tx.product.findUnique({
    where: { id: productId }
  })

  if (!product) throw new Error('Producto no existe')
  if (product.type === 'SERVICE') throw new Error(`"${product.name}" es un servicio: no lleva existencias`)
  const amount = parseStock(quantity, product, type === 'ADJUST' ? 'El nuevo stock' : 'La cantidad')
  if (type !== 'ADJUST' && amount === 0) throw new Error('La cantidad debe ser mayor a cero')
  if (type === 'OUT' && product.stock < amount) throw new Error('Stock insuficiente')

  // El movimiento guarda siempre la DIFERENCIA. En un conteo (ADJUST) lo que
  // llega es el stock final: guardarlo tal cual lo sumaba entero al kardex.
  const delta = type === 'IN' ? amount : type === 'OUT' ? -amount : roundQty(amount - product.stock)
  if (delta === 0) return [product, null]

  const movementType = type !== 'ADJUST' ? type : delta > 0 ? 'ADJUST' : 'ADJUSTMENT'
  const resolvedWarehouseId = warehouseId || (await getOrCreateDefaultWarehouse(tx)).id

  const updated = await tx.product.update({
    where: { id: productId },
    data: { stock: { increment: delta } }
  })
  const movement = await tx.inventoryMovement.create({
    data: {
      productId,
      type: movementType,
      quantity: Math.abs(delta),
      reason,
      warehouseId: resolvedWarehouseId,
      userId: userId || undefined
    }
  })

  return [updated, movement]
}
