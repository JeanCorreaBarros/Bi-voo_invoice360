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

export type WithholdingPercents = { retencion: string; reteica: string; reteiva: string }

/** Igual que en la API (src/lib/withholdings.js): retefuente y reteICA sobre la base, reteIVA sobre el IVA. */
export function withholdings(base: number, iva: number, percents: WithholdingPercents) {
  const of = (value: number, percent: string) => round2((value * (Number(percent) || 0)) / 100)
  const amounts = { retencion: of(base, percents.retencion), reteica: of(base, percents.reteica), reteiva: of(iva, percents.reteiva) }
  return { ...amounts, total: round2(amounts.retencion + amounts.reteica + amounts.reteiva) }
}
