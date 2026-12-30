"use client"

import { FIELD, LABEL } from "@/components/party-fields"
import { withholdings, type WithholdingPercents } from "@/lib/tax"

type Values = WithholdingPercents & { autoretencion: string }

const FIELDS: [keyof Values, string, string][] = [
  ["retencion", "Retención en la fuente (%)", "Sobre el subtotal. Ej: 2,5"],
  ["reteica", "ReteICA (%)", "Sobre el subtotal. 9,66 por mil se escribe 0,966"],
  ["reteiva", "ReteIVA (%)", "Sobre el IVA. Ej: 15"],
  ["autoretencion", "Autorretención (%)", "Informativa: la pagas tú, no baja el total"],
]

export function WithholdingFields({ value, withOwn = true, onChange }: { value: Values; withOwn?: boolean; onChange: (key: keyof Values, v: string) => void }) {
  return (
    <>
      <h3 className="font-semibold text-gray-900">Retenciones que te hace el cliente</h3>
      <p className="text-sm text-gray-600 mt-1 mb-4">Se descuentan de lo que te paga y quedan a tu favor como anticipo de impuestos. Si no aplican, déjalas en 0.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FIELDS.filter(([key]) => withOwn || key !== "autoretencion").map(([key, label, hint]) => (
          <div key={key}>
            <label htmlFor={`wh-${key}`} className={LABEL}>{label}</label>
            <input id={`wh-${key}`} type="number" inputMode="decimal" min="0" max="100" step="any" value={value[key]} onChange={(e) => onChange(key, e.target.value)} className={FIELD} />
            <p className="text-xs text-gray-500 mt-1">{hint}</p>
          </div>
        ))}
      </div>
    </>
  )
}

/** Renglones de lo retenido y lo que de verdad paga el cliente. */
export function WithholdingTotals({ base, tax, total, percents, money }: {
  base: number; tax: number; total: number; percents: WithholdingPercents; money: (n: number) => string
}) {
  const w = withholdings(base, tax, percents)
  if (w.total <= 0) return null
  const rows = [["Retención en la fuente", w.retencion], ["ReteICA", w.reteica], ["ReteIVA", w.reteiva]] as const
  return (
    <>
      {rows.filter(([, v]) => v > 0).map(([label, v]) => (
        <div key={label} className="flex justify-between gap-4 text-sm text-gray-600"><span>{label}</span><span>-{money(v)}</span></div>
      ))}
      <div className="flex justify-between gap-4 font-semibold text-lg border-t pt-2 mt-2"><span>Total a cobrar</span><span>{money(total - w.total)}</span></div>
    </>
  )
}
