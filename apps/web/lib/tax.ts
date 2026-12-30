/** IVA que usan el POS y las compras cuando el producto no lo tiene definido. */
export const DEFAULT_TAX = 19

export type TaxKind = "IVA" | "INC" | "NONE"
export type Tax = { taxKind?: TaxKind | null; taxPercent?: number | null }

const round2 = (n: number) => Math.round(n * 100) / 100

/* El impuesto de una línea, escrito en un solo valor para las listas: «19%» es IVA, «INC 8%» consumo. */
export const TAX_CODES = ["19%", "5%", "0%", "INC 8%", "INC 4%", "INC 16%"]
export const DEFAULT_TAX_CODE = `${DEFAULT_TAX}%`
export const taxCode = (t: Tax) => `${t.taxKind === "INC" ? "INC " : ""}${t.taxPercent ?? DEFAULT_TAX}%`
export const readTax = (code: string): { taxKind: "IVA" | "INC"; taxPercent: number } => ({
  taxKind: code.startsWith("INC") ? "INC" : "IVA", taxPercent: Number(code.replace(/[^\d.]/g, "")) || 0,
})
/** «IVA 19 %», «Consumo 8 %», o «Sin IVA» en el costo directo de un contrato con AIU. */
export const taxLabel = (t: Tax) =>
  t.taxKind === "NONE" ? "Sin IVA" : `${t.taxKind === "INC" ? "Consumo" : "IVA"} ${t.taxPercent ?? DEFAULT_TAX} %`

/** Igual que en la API (src/lib/tax.js): el impuesto se redondea línea por línea. */
export const lineTax = (net: number, taxPercent?: number | null) => round2((net * (taxPercent ?? DEFAULT_TAX)) / 100)

/** IVA y consumo por aparte; `consumption` trae una fila por tarifa. */
export function sumLines(lines: (Tax & { net: number; tax?: number })[]) {
  let iva = 0
  const rates = new Map<number, number>()
  for (const l of lines) {
    const tax = l.taxKind === "NONE" ? 0 : l.tax ?? lineTax(l.net, l.taxPercent)
    if (l.taxKind === "INC") rates.set(l.taxPercent ?? 0, (rates.get(l.taxPercent ?? 0) ?? 0) + tax)
    else iva += tax
  }
  const consumption = [...rates].map(([rate, value]) => [rate, round2(value)] as [number, number])
  const tax = round2(iva + consumption.reduce((s, [, value]) => s + value, 0))
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0))
  return { subtotal, iva: round2(iva), consumption, tax, total: round2(subtotal + tax) }
}

/** Renglones de impuestos para un resumen de totales. */
export const taxRows = ({ iva, consumption }: { iva: number; consumption: [number, number][] }): [string, number][] => [
  ...(iva > 0 || consumption.length === 0 ? [["IVA", iva] as [string, number]] : []),
  ...consumption.map(([rate, value]) => [rate ? `Consumo ${rate} %` : "Impuesto al consumo", value] as [string, number]),
]

/* ───────────── Contratos con AIU ───────────── */

export type SavedAiu = {
  mode: "SERVICES" | "CONSTRUCTION"; included: boolean; administration: number; contingency: number; profit: number
  contract: string; base: number; inputs: { price: number; discount: number }[]
}
export type AiuForm = { mode: SavedAiu["mode"]; included: boolean; administration: string; contingency: string; profit: string; contract: string }

export const EMPTY_AIU: AiuForm = { mode: "SERVICES", included: true, administration: "", contingency: "", profit: "", contract: "" }
export const aiuForm = (saved?: Partial<SavedAiu> | null): AiuForm | null => saved ? {
  mode: saved.mode ?? "SERVICES", included: Boolean(saved.included), contract: saved.contract ?? "",
  administration: String(saved.administration || ""), contingency: String(saved.contingency || ""), profit: String(saved.profit || ""),
} : null

export const AIU_CONCEPTS = [["administration", "Administración"], ["contingency", "Imprevistos"], ["profit", "Utilidad"]] as const
export const aiuPercent = (aiu: AiuForm) => AIU_CONCEPTS.reduce((s, [key]) => s + (Number(aiu[key]) || 0), 0)

type Money = { quantity: number; price: number; discount: number }
const netOf = (l: Money) => round2(round2(l.price * l.quantity) - l.discount)

/** La misma cuenta de la API (src/lib/aiu.js, `splitAiu`): el servidor la vuelve a hacer al guardar. */
function splitAiu(lines: Money[], aiu: AiuForm) {
  const percent = aiuPercent(aiu)
  const value = round2(lines.reduce((s, l) => s + netOf(l), 0))
  if (value <= 0 || percent <= 0 || (aiu.included && percent >= 100)) return { direct: lines, extras: [], base: 0 }
  const direct = !aiu.included ? lines : lines.map((l) => {
    const price = Math.floor(((l.price * (100 - percent)) / 100) * 100 + 1e-6) / 100
    return { ...l, price, discount: Math.min(round2(price * l.quantity), Math.ceil(l.discount * (100 - percent) - 1e-6) / 100) }
  })
  const base = aiu.included ? round2(value - direct.reduce((s, l) => s + netOf(l), 0)) : round2((value * percent) / 100)
  const used = AIU_CONCEPTS.filter(([key]) => Number(aiu[key]) > 0)
  const amounts = used.map(([key]) => round2((value * Number(aiu[key])) / 100))
  amounts[0] = round2(base - amounts.slice(1).reduce((s, n) => s + n, 0))
  const extras = used.map(([key, label], i) => ({
    name: `${label} (${Number(aiu[key]).toLocaleString("es-CO", { maximumFractionDigits: 4 })} %)`,
    price: amounts[i], taxed: aiu.mode === "SERVICES" || key === "profit",
  })).filter((e) => e.price > 0)
  return { direct, extras, base }
}

/** Totales de una factura, cotización o prefactura como los va a guardar la API. */
export function documentTotals(lines: (Money & { tax: string })[], aiu: AiuForm | null) {
  const split = aiu && splitAiu(lines, aiu)
  const rows: (Money & Tax & { name?: string })[] = split
    ? [
        ...split.direct.map((l) => ({ ...l, taxKind: "NONE" as const })),
        ...split.extras.map((e) => ({ name: e.name, quantity: 1, price: e.price, discount: 0, ...(e.taxed ? { taxKind: "IVA" as const, taxPercent: DEFAULT_TAX } : { taxKind: "NONE" as const }) })),
      ]
    : lines.map((l) => ({ ...l, ...readTax(l.tax) }))
  const discount = round2(rows.reduce((s, l) => s + l.discount, 0))
  const { subtotal: net, ...taxes } = sumLines(rows.map((l) => ({ ...l, net: netOf(l), tax: undefined })))
  const taxable = split ? round2(split.extras.reduce((s, e) => s + (e.taxed ? e.price : 0), 0)) : 0
  return {
    ...taxes, rows, net, discount, gross: round2(net + discount),
    extras: split ? split.extras : [], taxable,
    // Art. 462-1, parágrafo: en esos contratos las retenciones van sobre el AIU.
    withholdingBase: split && aiu.mode === "SERVICES" ? Math.min(split.base, net) : net,
  }
}
export type DocumentTotals = ReturnType<typeof documentTotals>

/* ───────────── Retenciones ───────────── */

export type WithholdingPercents = { retencion: string; reteica: string; reteiva: string }

/** Igual que en la API (src/lib/withholdings.js): retefuente y reteICA sobre la base, reteIVA sobre el IVA. */
export function withholdings(base: number, iva: number, percents: WithholdingPercents) {
  const of = (value: number, percent: string) => round2((value * (Number(percent) || 0)) / 100)
  const amounts = { retencion: of(base, percents.retencion), reteica: of(base, percents.reteica), reteiva: of(iva, percents.reteiva) }
  return { ...amounts, total: round2(amounts.retencion + amounts.reteica + amounts.reteiva) }
}
