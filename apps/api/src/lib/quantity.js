// Cantidades de inventario. En la base son DECIMAL(14,2) exactos; en el código
// se manejan como número y toda suma pasa por roundQty para que 0.1 + 0.2 no
// termine en 0.30000000000000004.

export function roundQty(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

export function hasFraction(n) {
  return !Number.isInteger(roundQty(n))
}

const MAX_QTY = 999999999999

// Valida una cantidad según el producto: los servicios (horas, por ejemplo) y
// los productos marcados con "permite decimales" aceptan hasta 2; el resto,
// solo enteros.
export function parseQuantity(value, { product, label = 'La cantidad', allowZero = false } = {}) {
  const quantity = value === '' || value === null || value === undefined ? NaN : Number(value)
  const of = product?.name ? ` de "${product.name}"` : ''

  if (!Number.isFinite(quantity) || Math.abs(quantity) > MAX_QTY) throw new Error(`${label}${of} no es un número válido`)
  if (quantity < 0 || (quantity === 0 && !allowZero)) {
    throw new Error(`${label}${of} debe ser ${allowZero ? 'cero o mayor' : 'mayor a cero'}`)
  }
  if (Math.abs(quantity - roundQty(quantity)) > 1e-6) {
    throw new Error(`${label}${of} admite máximo 2 decimales`)
  }
  if (product && product.type !== 'SERVICE' && !product.allowsDecimals && hasFraction(quantity)) {
    throw new Error(`${label}${of} debe ser un número entero: el producto no permite decimales`)
  }
  return roundQty(quantity)
}
