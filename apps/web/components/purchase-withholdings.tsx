"use client"

import { FIELD, LABEL } from "@/components/party-fields"
import { HELD_LABELS, asPercents, heldPercents, suggestWithholdings, type HeldForm, type HeldKey, type SupplierRates, type WithholdingSettings } from "@/lib/purchase-withholdings"
import { pesos } from "@/lib/sales-documents"
import { withholdings } from "@/lib/tax"

const HINTS: Record<HeldKey, string> = { retefuente: "Sobre el subtotal. Ej: 2,5", reteica: "9,66 por mil se escribe 0,966", reteiva: "Sobre el IVA. Ej: 15" }
const text = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 4 })

/** Lo que se le retiene al proveedor en una compra y lo que de verdad se le paga. */
export function PurchaseWithholdings({ value, onChange, settings, supplier, subtotal, iva, total }: {
  value: HeldForm; onChange: (v: HeldForm) => void; settings: WithholdingSettings; supplier: SupplierRates | null; subtotal: number; iva: number; total: number
}) {
  const { percents: suggested, reason } = suggestWithholdings(settings, supplier, subtotal, iva)
  const percents = heldPercents(value, suggested)
  const held = withholdings(subtotal, iva, asPercents(percents))
  const isChanged = HELD_LABELS.some(([key]) => Number(percents[key] || 0) !== suggested[key])

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-gray-600 flex-1 min-w-[14rem]">Se descuentan de lo que le pagas al proveedor y las debes a la DIAN o al municipio. Si no aplican, déjalas en 0.{reason && ` ${reason}`}</p>
        {isChanged && <button type="button" onClick={() => onChange({})} className="text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline">Usar lo sugerido</button>}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {HELD_LABELS.map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`pw-${key}`} className={LABEL}>{label} (%)</label>
            <input id={`pw-${key}`} type="number" inputMode="decimal" min="0" max="100" step="any" value={percents[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} className={FIELD} />
            <p className="text-xs text-gray-500 mt-1">{Number(percents[key] || 0) !== suggested[key] ? `Sugerido: ${text(suggested[key])}` : HINTS[key]}</p>
          </div>
        ))}
      </div>
      {held.total > 0 && (
        <dl className="sm:ml-auto sm:w-80 space-y-1 text-sm text-gray-700">
          <div className="flex justify-between gap-4"><dt>Total de la factura</dt><dd className="tabular-nums">{pesos(total)}</dd></div>
          {([["Retención en la fuente", held.retencion], ["ReteICA", held.reteica], ["ReteIVA", held.reteiva]] as const).filter(([, v]) => v > 0).map(([label, v]) => (
            <div key={label} className="flex justify-between gap-4"><dt>{label}</dt><dd className="tabular-nums">-{pesos(v)}</dd></div>
          ))}
          <div className="flex justify-between gap-4 border-t border-gray-200 pt-2 text-base font-bold text-gray-900"><dt>Le pagas al proveedor</dt><dd className="tabular-nums">{pesos(total - held.total)}</dd></div>
        </dl>
      )}
    </div>
  )
}

/** En la ficha del proveedor: vacío usa lo de la empresa. */
export function SupplierRateFields({ value, onChange }: { value: Record<HeldKey, string>; onChange: (v: Record<HeldKey, string>) => void }) {
  return (
    <fieldset className="rounded-2xl border border-gray-200 p-4 space-y-3">
      <legend className="px-1.5 text-sm font-bold text-gray-900">Retenciones que le haces (opcional)</legend>
      <p className="text-xs text-gray-600">Se sugieren al registrarle una compra o un gasto. Vacío: se usa el porcentaje de tu empresa. Escribe 0 si a este proveedor no se le retiene.</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {HELD_LABELS.map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`sr-${key}`} className={LABEL}>{label} (%)</label>
            <input id={`sr-${key}`} type="number" inputMode="decimal" min="0" max="100" step="any" value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} className={FIELD} />
          </div>
        ))}
      </div>
    </fieldset>
  )
}
export const EMPTY_RATES: Record<HeldKey, string> = { retefuente: "", reteica: "", reteiva: "" }
export const ratesFrom = (s: SupplierRates): Record<HeldKey, string> => ({ retefuente: String(s.retefuente ?? ""), reteica: String(s.reteica ?? ""), reteiva: String(s.reteiva ?? "") })
