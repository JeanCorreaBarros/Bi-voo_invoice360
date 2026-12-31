import type { WithholdingPercents } from "@/lib/tax"

/** Lo que la empresa suele retener: solo se sugiere, en cada compra se puede cambiar. */
export type WithholdingSettings = { retefuente: number; reteica: number; reteiva: number; retefuenteBase: number; reteicaBase: number; reteivaBase: number; expenses?: Record<ExpenseKind, ExpenseRates> }
export type ExpenseKind = "SERVICES" | "FEES" | "RENT"
export type ExpenseRates = { retefuente: number; retefuenteBase: number; reteica: number; reteicaBase: number }
export const EXPENSE_KINDS: [ExpenseKind, string][] = [["SERVICES", "Servicios"], ["FEES", "Honorarios"], ["RENT", "Arriendo"]]
export type HeldKey = "retefuente" | "reteica" | "reteiva"
export type SupplierRates = Partial<Record<HeldKey, number | null>> & { taxResponsibility?: string | null }
/** Solo lo que la persona escribió: lo que falta sigue la sugerencia. */
export type HeldForm = Partial<Record<HeldKey, string>>

export const HELD_LABELS: [HeldKey, string][] = [["retefuente", "Retención en la fuente"], ["reteica", "ReteICA"], ["reteiva", "ReteIVA"]]
export const NO_SETTINGS: WithholdingSettings = { retefuente: 0, reteica: 0, reteiva: 0, retefuenteBase: 0, reteicaBase: 0, reteivaBase: 0 }

/** Cada clase de gasto tiene lo suyo; en servicios públicos y otros no se sugiere retención en la fuente ni reteICA. */
export const expenseSettings = (settings: WithholdingSettings, category: string): WithholdingSettings =>
  ({ ...settings, retefuente: 0, retefuenteBase: 0, reteica: 0, reteicaBase: 0, ...settings.expenses?.[category as ExpenseKind] })

/** Porcentajes para esta compra y, si a este proveedor no se le retiene, por qué. */
export function suggestWithholdings(settings: WithholdingSettings, supplier: SupplierRates | null, base: number, iva: number) {
  const responsibilities = (supplier?.taxResponsibility ?? "").split(";")
  const isSimple = responsibilities.includes("O-47")
  const isSelf = responsibilities.includes("O-15")
  const exempt: Record<HeldKey, boolean> = { retefuente: isSimple || isSelf, reteica: isSimple, reteiva: false }
  const percent = (key: HeldKey) => {
    if (base < settings[`${key}Base`] || (key === "reteiva" && iva <= 0)) return 0
    // El porcentaje escrito en la ficha del proveedor manda sobre lo demás.
    return supplier?.[key] ?? (exempt[key] ? 0 : settings[key])
  }
  return {
    percents: { retefuente: percent("retefuente"), reteica: percent("reteica"), reteiva: percent("reteiva") },
    reason: isSimple ? "Es del régimen simple: no se le sugiere retención en la fuente ni reteICA." : isSelf ? "Es autorretenedor: no se le sugiere retención en la fuente." : "",
  }
}

export const heldPercents = (form: HeldForm, suggested: Record<HeldKey, number>) => ({
  retefuente: form.retefuente ?? String(suggested.retefuente), reteica: form.reteica ?? String(suggested.reteica), reteiva: form.reteiva ?? String(suggested.reteiva),
})
export const asPercents = (p: Record<HeldKey, string>): WithholdingPercents => ({ retencion: p.retefuente, reteica: p.reteica, reteiva: p.reteiva })
/** Como los recibe la API. */
export const heldBody = (p: Record<HeldKey, string>) => ({ reteFuentePercent: Number(p.retefuente || 0), reteIcaPercent: Number(p.reteica || 0), reteIvaPercent: Number(p.reteiva || 0) })
