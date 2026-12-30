import { round2 } from '../modules/accounting/journalEntry.service.js'

// Impuesto por producto. `null` = sin definir: se conserva el IVA del 19 % que
// el programa ha usado siempre en el POS y en compras.
export const DEFAULT_TAX = 19

// Impuesto nacional al consumo: 8 % restaurantes y bares, 4 % telefonía móvil,
// 8 y 16 % vehículos. No se mezcla con el IVA: va en su propio renglón,
// su propia cuenta y no es base del reteIVA.
export const CONSUMPTION_RATES = [8, 4, 16]
const KINDS = ['IVA', 'INC', 'NONE']

export function parseTaxPercent(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('El porcentaje de impuesto debe estar entre 0 y 100')
  return n
}

/** Lo que se guarda en la ficha del producto. */
export function productTax(taxKind, taxPercent) {
  const percent = parseTaxPercent(taxPercent)
  if (!taxKind || taxKind === 'IVA') return { taxKind: 'IVA', taxPercent: percent }
  if (taxKind !== 'INC') throw new Error('Elige si el producto lleva IVA o impuesto al consumo')
  if (!CONSUMPTION_RATES.includes(percent)) throw new Error('La tarifa del impuesto al consumo es 8 %, 4 % o 16 %')
  return { taxKind: 'INC', taxPercent: percent, taxExcluded: false }
}

/** El impuesto de una línea: el que se eligió, si no el del producto, si no IVA 19 %. */
export function taxOf(product, item = {}) {
  const chosen = parseTaxPercent(item.taxPercent)
  if (item.taxKind && !KINDS.includes(item.taxKind)) throw new Error('El impuesto de la línea no es válido')
  if (item.taxKind === 'NONE') return { taxKind: 'NONE', taxPercent: 0 }
  const taxPercent = chosen ?? product?.taxPercent ?? DEFAULT_TAX
  const taxKind = item.taxKind ?? (product?.taxKind === 'INC' && CONSUMPTION_RATES.includes(taxPercent) ? 'INC' : 'IVA')
  if (taxKind === 'INC' && !CONSUMPTION_RATES.includes(taxPercent)) throw new Error('La tarifa del impuesto al consumo es 8 %, 4 % o 16 %')
  return { taxKind, taxPercent }
}

export const lineTax = (net, percent) => round2(net * percent / 100)

/** Cuánto del impuesto de unas líneas `{ taxKind, tax }` es impuesto al consumo. */
export const consumptionOf = (lines) => round2(lines.reduce((sum, l) => sum + (l.taxKind === 'INC' ? Number(l.tax) : 0), 0))
