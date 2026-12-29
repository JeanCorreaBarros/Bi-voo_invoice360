/** IVA que usan el POS y las compras cuando el producto no lo tiene definido. */
export const DEFAULT_TAX = 19
export const TAX_RATES = [19, 5, 0]

const round2 = (n: number) => Math.round(n * 100) / 100

/** Igual que en la API (src/lib/tax.js): el IVA se redondea línea por línea. */
export function lineTax(net: number, taxPercent?: number | null) {
  return round2((net * (taxPercent ?? DEFAULT_TAX)) / 100)
}

export function sumLines(lines: { net: number; taxPercent?: number | null }[]) {
  const subtotal = lines.reduce((s, l) => s + l.net, 0)
  const iva = round2(lines.reduce((s, l) => s + lineTax(l.net, l.taxPercent), 0))
  return { subtotal, iva, total: round2(subtotal + iva) }
}

/** Tarifas para una lista, incluyendo la actual aunque no sea de las comunes. */
export const taxRatesWith = (current?: number | null) =>
  current == null || TAX_RATES.includes(Number(current)) ? TAX_RATES : [Number(current), ...TAX_RATES]
