// IVA por producto. `null` = sin definir: se conserva el 19 % que el programa
// ha usado siempre en el POS y en compras.
export const DEFAULT_TAX = 19

export function parseTaxPercent(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('El porcentaje de IVA debe estar entre 0 y 100')
  return n
}

/** El IVA de una línea: el que se eligió, si no el del producto, si no 19 %. */
export const taxPercentOf = (product, chosen) => parseTaxPercent(chosen) ?? product?.taxPercent ?? DEFAULT_TAX
