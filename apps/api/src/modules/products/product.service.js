import { parseStock, recordInitialStock } from '../../lib/stockConsumption.js'
import { hasFraction } from '../../lib/quantity.js'
import { productTax } from '../../lib/tax.js'
import { moveStockInTx } from './inventory.service.js'

const TYPES = ['PRODUCT', 'SERVICE', 'RAW_MATERIAL', 'FINISHED_PRODUCT', 'KIT']

// Un servicio no se guarda en bodega: ni existencia, ni mínimos, ni lotes.
export const SERVICE_FIELDS = { minStock: 0, maxStock: null, tracksBatches: false }

// Los renglones del AIU los crea el programa (src/lib/aiu.js): no se ven ni se editan.
export const VISIBLE = { aiuConcept: null }

export async function createProduct(db, { aiuConcept, ...data }, userId) {
  if (data.type !== undefined && !TYPES.includes(data.type)) throw new Error('Elige si es un producto o un servicio')
  if (data.type === 'SERVICE') data = { ...data, ...SERVICE_FIELDS, stock: 0 }
  const stock = parseStock(data.stock, data)
  return db.$transaction(async (tx) => {
    const product = await tx.product.create({ data: { ...data, stock, ...productTax(data.taxKind, data.taxPercent) } })
    await recordInitialStock(tx, product, userId)
    return product
  })
}

export async function listProducts(db, { active } = {}) {
  return db.product.findMany({
    where:
      active === undefined
        ? VISIBLE
        : { active, ...VISIBLE }
  })
}


// Obtener producto por ID
export async function getProductById(db, id) {
  return db.product.findUnique({
    where: { id }
  })
}

async function checkTypeChange(db, product, type) {
  if (product.type === 'KIT' || type === 'KIT') throw new Error('Un kit no se puede convertir en otro tipo de artículo')
  if (type !== 'SERVICE' && product.type !== 'SERVICE') return
  const variants = await db.product.count({ where: { parentId: product.id } })
  if (product.parentId || variants > 0) throw new Error('Tiene variantes: no se puede cambiar entre producto y servicio')
  if (type === 'SERVICE' && product.tracksBatches) throw new Error('Maneja lotes: no se puede convertir en servicio')
}

// Editar producto
export async function updateProduct(db, id, { stock, aiuConcept, ...data }, userId) {
  // Validar que exista
  const product = await db.product.findUnique({
    where: { id }
  })

  if (!product) {
    throw new Error('Producto no encontrado')
  }

  if (product.aiuConcept) throw new Error('Este renglón lo maneja el programa para los contratos con AIU')

  const type = data.type ?? product.type
  if (!TYPES.includes(type)) throw new Error('Elige si es un producto o un servicio')
  if (type !== product.type) await checkTypeChange(db, product, type)
  if (type === 'SERVICE') {
    data = { ...data, ...SERVICE_FIELDS }
    // Lo que tuviera en existencia sale con su movimiento, que queda en el kardex.
    stock = product.type === 'SERVICE' ? undefined : 0
  }

  if (data.taxExcluded !== undefined) data.taxExcluded = Boolean(data.taxExcluded)
  if (data.taxPercent !== undefined || data.taxKind !== undefined) {
    Object.assign(data, productTax(data.taxKind ?? product.taxKind, data.taxPercent !== undefined ? data.taxPercent : product.taxPercent))
  }

  return db.$transaction(async (tx) => {
    if (data.allowsDecimals === false && product.allowsDecimals && hasFraction(stock ?? product.stock)) {
      throw new Error(`No se puede quitar "permite decimales": hay ${stock ?? product.stock} en existencia. Ajusta primero a una cantidad entera`)
    }
    // Primero la marca de decimales: el nuevo stock se valida con ella.
    if (data.allowsDecimals !== undefined && data.allowsDecimals !== product.allowsDecimals) {
      await tx.product.update({ where: { id }, data: { allowsDecimals: Boolean(data.allowsDecimals) } })
    }
    // Al volver a ser producto, primero el tipo: un servicio no recibe existencias.
    if (product.type === 'SERVICE' && type !== 'SERVICE') await tx.product.update({ where: { id }, data: { type } })
    // Cambiar el stock desde la ficha es un conteo: queda en el kardex.
    if (stock !== undefined && Number(stock) !== product.stock) {
      await moveStockInTx(tx, {
        productId: id,
        type: 'ADJUST',
        quantity: stock,
        reason: type === 'SERVICE' ? 'Pasa a ser un servicio' : 'Edición del producto',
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
