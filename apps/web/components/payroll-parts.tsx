"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode } from "react"
import { FIELD, LABEL } from "@/components/party-fields"
import { PurchasePage } from "@/components/purchase-parts"
import { SearchPicker } from "@/components/search-picker"
import { apiJson } from "@/lib/api-client"
import { errorText, type Options } from "@/lib/payroll"

const SECTIONS = [["/nomina", "Liquidaciones"], ["/nomina/empleados", "Empleados"], ["/nomina/novedades", "Novedades"], ["/nomina/descuentos", "Préstamos y descuentos"], ["/nomina/pagos", "Pagos"], ["/nomina/planilla", "Planilla"], ["/nomina/electronica", "Nómina electrónica"], ["/nomina/certificados", "Certificados 220"], ["/nomina/ajustes", "Ajustes"]]

export function PayrollPage({ children }: { children: ReactNode }) {
  const path = usePathname()
  const here = SECTIONS.slice(1).find(([href]) => path.startsWith(href))?.[0] ?? "/nomina"
  const current = useRef<HTMLAnchorElement>(null)
  useEffect(() => { const el = current.current; if (el?.parentElement) el.parentElement.scrollLeft = el.offsetLeft - 16 }, [here])
  return (
    <PurchasePage>
      <nav aria-label="Nómina" className="relative flex gap-1 overflow-x-auto border-b border-gray-200">
        {SECTIONS.map(([href, name]) => (
          <Link key={href} ref={href === here ? current : undefined} href={href} aria-current={href === here ? "page" : undefined}
            className={`shrink-0 px-3 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap ${href === here ? "border-[hsl(209,79%,27%)] text-[hsl(209,79%,27%)]" : "border-transparent text-gray-600 hover:text-gray-900"}`}>{name}</Link>
        ))}
      </nav>
      {children}
    </PurchasePage>
  )
}

/** Trae datos y los vuelve a traer con `reload`. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const turn = useRef(0)
  const reload = useCallback(async () => {
    if (!path) return
    const mine = ++turn.current
    setLoading(true)
    try {
      const body = await apiJson(path)
      if (mine === turn.current) { setData(body.meta ? body : body.data); setError("") }
    } catch (err) { if (mine === turn.current) setError(errorText(err)) }
    finally { if (mine === turn.current) setLoading(false) }
  }, [path])
  useEffect(() => { reload() }, [reload])
  return { data, error, loading, reload }
}

export function Field({ label, value, onChange, hint, type = "text", list, ...rest }: {
  label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; type?: string; list?: string[]; required?: boolean; maxLength?: number; min?: string | number; max?: string | number; step?: string; placeholder?: string; disabled?: boolean; inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"]
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}{rest.required && <span className="text-red-600" aria-hidden> *</span>}</label>
      <input id={id} type={type} value={value} list={list && `${id}-list`} onChange={(e) => onChange(e.target.value)} {...(type === "number" ? { step: "any", min: 0 } : {})} {...rest} className={FIELD} />
      {list && <datalist id={`${id}-list`}>{list.map((o) => <option key={o} value={o} />)}</datalist>}
      {hint && <p className="text-xs text-gray-600 mt-1">{hint}</p>}
    </div>
  )
}

export const MonthField = ({ value, onChange }: { value: string; onChange: (month: string) => void }) => <div className="max-w-xs"><Field label="Mes" type="month" required min="2025-01" value={value} onChange={onChange} /></div>

export const Notice = ({ children }: { children: ReactNode }) => <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"><AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" aria-hidden /><div className="min-w-0">{children}</div></div>

export function Check({ label, checked, onChange, hint, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-3 text-sm text-gray-800 cursor-pointer">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(209,79%,27%)]" />
      <span><span className="font-medium">{label}</span>{hint && <span className="block text-xs text-gray-600">{hint}</span>}</span>
    </label>
  )
}

export function EmployeePicker({ options, value, onChange }: { options: Options["contracts"]; value: string; onChange: (id: string) => void }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className={LABEL}>Empleado</label>
      <SearchPicker id={id} value={value} onSelect={onChange} placeholder="Busca por nombre o documento" options={options.map((c) => ({ id: String(c.id), label: c.name, detail: `${c.document} · ${c.position}` }))} />
    </div>
  )
}

export const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="space-y-4 min-w-0"><legend className="text-sm font-bold text-gray-900 mb-3">{title}</legend>{children}</fieldset>
)
export const Two = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>
export const TABLE = "w-full text-sm [&_th]:text-left [&_th]:font-semibold [&_th]:text-gray-600 [&_th]:px-4 [&_th]:py-3 [&_td]:px-4 [&_td]:py-3 [&_tbody_tr]:border-t [&_tbody_tr]:border-gray-100"
