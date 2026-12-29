import { parseStock, recordInitialStock } from '../../lib/stockConsumption.js'
import { hasFraction } from '../../lib/quantity.js'
import { parseTaxPercent } from '../../lib/tax.js'
import { moveStockInTx } from './inventory.service.js'

export async function createProduct(db, data, userId) {
  const stock = parseStock(data.stock, data)
  return db.$transaction(async (tx) => {
    const product = await tx.product.create({ data: { ...data, stock, taxPercent: parseTaxPercent(data.taxPercent) } })
    await recordInitialStock(tx, product, userId)
    return product
  })
}

export async function listProducts(db, { active } = {}) {
  return db.product.findMany({
    where:
      active === undefined
        ? {}
        : { active }
  })
}


// Obtener producto por ID
export async function getProductById(db, id) {
  return db.product.findUnique({
    where: { id }
  })
}

// Editar producto
export async function updateProduct(db, id, { stock, ...data }, userId) {
  // Validar que exista
  const product = await db.product.findUnique({
    where: { id }
  })

  if (!product) {
    throw new Error('Producto no encontrado')
  }

  if (data.taxPercent !== undefined) data.taxPercent = parseTaxPercent(data.taxPercent)
  if (data.taxExcluded !== undefined) data.taxExcluded = Boolean(data.taxExcluded)

  return db.$transaction(async (tx) => {
    if (data.allowsDecimals === false && product.allowsDecimals && hasFraction(stock ?? product.stock)) {
      throw new Error(`No se puede quitar "permite decimales": hay ${stock ?? product.stock} en existencia. Ajusta primero a una cantidad entera`)
    }
    // Primero la marca de decimales: el nuevo stock se valida con ella.
    if (data.allowsDecimals !== undefined && data.allowsDecimals !== product.allowsDecimals) {
      await tx.product.update({ where: { id }, data: { allowsDecimals: Boolean(data.allowsDecimals) } })
    }
    // Cambiar el stock desde la ficha es un conteo: queda en el kardex.
    if (stock !== undefined && Number(stock) !== product.stock) {
      await moveStockInTx(tx, {
        productId: id,
        type: 'ADJUST',
        quantity: stock,
        reason: 'Edición del producto',
        userId
      })
    }
    return tx.product.update({ where: { id }, data })
  })
}

export async function activateProduct(db, id) {
  return db.product.update({
    where: { id },
    data: { active: true }
  })
}

export async function deactivateProduct(db, id) {
  return db.product.update({
    where: { id },
    data: { active: false }
  })
}
