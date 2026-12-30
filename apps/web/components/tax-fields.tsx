"use client"

import { FIELD, LABEL } from "@/components/party-fields"
import { useAuth } from "@/lib/auth-context"
import { sellsServices } from "@/lib/nav-access"
import { pesos } from "@/lib/sales-documents"
import { AIU_CONCEPTS, EMPTY_AIU, TAX_CODES, aiuPercent, readTax, taxLabel, type AiuForm, type DocumentTotals } from "@/lib/tax"

/** Lista de impuestos: IVA o consumo. `none`: el costo directo de un AIU, que no lleva. */
export function TaxSelect({ value, onChange, none = false, className = FIELD, ...props }: {
  value: string; onChange: (code: string) => void; none?: boolean; className?: string
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange">) {
  return (
    <select {...props} className={className} disabled={none || props.disabled} value={none ? "" : value} onChange={(e) => onChange(e.target.value)}>
      {none && <option value="">Sin IVA</option>}
      {[...(TAX_CODES.includes(value) ? [] : [value]), ...TAX_CODES].map((code) => <option key={code} value={code}>{taxLabel(readTax(code))}</option>)}
    </select>
  )
}

const HELP = {
  SERVICES: "El IVA del 19 % va sobre todo el AIU, que debe ser mínimo el 10 % del contrato. La retención en la fuente y el ICA también se calculan sobre el AIU.",
  CONSTRUCTION: "El IVA del 19 % va solo sobre la utilidad. Las retenciones se calculan sobre todo el valor.",
}

/** «Contrato con AIU»: se ofrece a quien vende servicios. Sin marcar no estorba. */
export function AiuFields({ value, onChange, totals }: { value: AiuForm | null; onChange: (v: AiuForm | null) => void; totals: DocumentTotals }) {
  const user = useAuth().user
  if (!value && !sellsServices(user)) return null
  const set = (patch: Partial<AiuForm>) => value && onChange({ ...value, ...patch })
  const percent = value ? aiuPercent(value) : 0
  const share = value && !value.included ? (percent * 100) / (100 + percent) : percent
  const extras = totals.extras.reduce((s, e) => s + e.price, 0)

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-4">
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked ? EMPTY_AIU : null)} className="mt-1 h-4 w-4 accent-[hsl(209,79%,27%)]" />
        <span>
          <span className="block font-semibold text-gray-900">Contrato con AIU</span>
          <span className="block text-sm text-gray-600">Aseo, cafetería, vigilancia, temporales y construcción: el IVA no va sobre todo el valor.</span>
        </span>
      </label>
      {value && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="aiu-mode" className={LABEL}>Tipo de contrato</label>
              <select id="aiu-mode" value={value.mode} onChange={(e) => set({ mode: e.target.value as AiuForm["mode"] })} className={FIELD}>
                <option value="SERVICES">Aseo, cafetería, vigilancia o temporales</option>
                <option value="CONSTRUCTION">Construcción de inmuebles</option>
              </select>
            </div>
            <div>
              <label htmlFor="aiu-included" className={LABEL}>Los precios que escribes</label>
              <select id="aiu-included" value={value.included ? "yes" : "no"} onChange={(e) => set({ included: e.target.value === "yes" })} className={FIELD}>
                <option value="yes">Ya incluyen el AIU</option>
                <option value="no">Son el costo directo: el AIU se suma</option>
              </select>
            </div>
          </div>
          <p className="text-sm text-gray-600">{HELP[value.mode]}</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {AIU_CONCEPTS.map(([key, label]) => (
              <div key={key}>
                <label htmlFor={`aiu-${key}`} className={LABEL}>{label} (%)</label>
                <input id={`aiu-${key}`} type="number" inputMode="decimal" min="0" max="100" step="any" placeholder="0" value={value[key]} onChange={(e) => set({ [key]: e.target.value })} className={FIELD} />
              </div>
            ))}
          </div>
          {value.mode === "SERVICES" && percent > 0 && share < 10 - 1e-9 && (
            <p role="alert" className="text-sm text-red-700">
              {value.included ? "El AIU no puede ser menor al 10 % del contrato." : "Sumado al costo directo, el AIU debe ser de 11,12 % o más para llegar al 10 % del contrato."}
            </p>
          )}
          <div>
            <label htmlFor="aiu-contract" className={LABEL}>Objeto del contrato</label>
            <input id="aiu-contract" maxLength={500} value={value.contract} onChange={(e) => set({ contract: e.target.value })} placeholder="Ej.: Servicio integral de aseo de la sede norte" className={FIELD} />
            <p className="text-xs text-gray-600 mt-1">La DIAN pide que salga en la factura.</p>
          </div>
          {totals.extras.length > 0 && (
            <dl className="rounded-xl bg-gray-50 p-4 space-y-1.5 text-sm text-gray-700 tabular-nums">
              {([["Costo directo", totals.net - extras], ...totals.extras.map((e) => [e.name, e.price])] as [string, number][]).map(([name, n]) => (
                <div key={name} className="flex justify-between gap-4"><dt>{name}</dt><dd>{pesos(n)}</dd></div>
              ))}
              <div className="flex justify-between gap-4 border-t border-gray-200 pt-1.5 font-semibold text-gray-900"><dt>Base del IVA</dt><dd>{pesos(totals.taxable)}</dd></div>
            </dl>
          )}
        </>
      )}
    </section>
  )
}
