"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { Download, FileSpreadsheet, Percent } from "lucide-react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { FIELD, LABEL } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { api, apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { EXPENSE_KINDS, HELD_LABELS, type ExpenseKind, type ExpenseRates, type HeldKey, type WithholdingSettings } from "@/lib/purchase-withholdings"
import { pesos } from "@/lib/sales-documents"

type Held = Record<HeldKey | `${HeldKey}Base` | "total", number>
type Supplier = Held & { key: string; name: string; nit: string | null; documents: number }
type Movement = { kind: "PURCHASE" | "EXPENSE" | "RETURN" | "SUPPORT" | "ADJUSTMENT"; id: number; code: string; supplierName: string; day: string; concept: string; base: number; tax: number; amounts: Record<HeldKey, number>; percents: Record<HeldKey, number> }
type Report = { from: string; to: string; totals: Held; suppliers: Supplier[]; documents: Movement[] }

const CARD = "bg-white rounded-2xl border border-gray-200"
const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const PAGE = 50
const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
const PERIODS = [
  ...MONTHS.map((name, i) => [`m${i + 1}`, name, i + 1, i + 1] as const),
  ...[1, 3, 5, 7, 9, 11].map((m) => [`b${m}`, `${MONTHS[m - 1]} y ${MONTHS[m].toLowerCase()}`, m, m + 1] as const),
  ["y", "Todo el año", 1, 12] as const,
]
const message = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")
const two = (n: number) => String(n).padStart(2, "0")

async function openFile(path: string, name: string) {
  const blob = await (await api(path)).blob()
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement("a"), { href: url, download: name })
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export default function RetencionesPage() {
  const can = useCan()
  const [tab, setTab] = useState<"summary" | "documents" | "settings">("summary")
  const [year, setYear] = useState(today().slice(0, 4))
  const [period, setPeriod] = useState(`m${Number(today().slice(5, 7))}`)
  const [kind, setKind] = useState("")
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState("")
  const [shown, setShown] = useState(PAGE)
  const last = useRef(0)

  const [, , first, final] = PERIODS.find(([id]) => id === period)!
  const isYear = /^20\d{2}$/.test(year)
  const query = isYear ? `from=${year}-${two(first)}-01&to=${year}-${two(final)}-${two(new Date(Date.UTC(Number(year), final, 0)).getUTCDate())}` : ""

  const load = useCallback(async () => {
    const turn = ++last.current
    if (!query) { setReport(null); setLoading(false); setError("Escribe el año, por ejemplo 2026."); return }
    setLoading(true)
    try {
      const { data } = await apiJson(`withholdings?${query}`)
      if (turn === last.current) { setReport(data); setError(""); setShown(PAGE) }
    } catch (err) { if (turn === last.current) { setReport(null); setError(message(err)) } }
    finally { if (turn === last.current) setLoading(false) }
  }, [query])
  useEffect(() => { load() }, [load])

  const download = async (id: string, path: string, name: string) => {
    setBusy(id)
    try { await openFile(path, name) } catch (err) { toast.error(message(err)) } finally { setBusy("") }
  }
  const certificate = (s: Supplier) => download(s.key, `withholdings/certificates/${encodeURIComponent(s.key)}?${query}${kind ? `&kind=${kind}` : ""}`, `certificado_${s.key.replace(/\W+/g, "_")}.pdf`)
  const suppliers = report?.suppliers.filter((s) => !kind || s[kind as HeldKey] !== 0) ?? []
  const tabs = [["summary", "Por proveedor"], ["documents", "Por documento"], ["settings", "Porcentajes sugeridos"]] as const

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <DashboardHeader />
      <main className="flex-1 w-full max-w-6xl mx-auto p-4 md:p-8 pb-24 lg:pb-8 space-y-5 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2"><Percent className="h-5 w-5 text-gray-500" aria-hidden /> Retenciones a proveedores</h1>
            <p className="text-sm text-gray-600">Lo que retuviste en compras, gastos y documentos soporte, para declararlo y certificarlo</p>
          </div>
          {tab !== "settings" && (
            <Button onClick={() => download("excel", `withholdings/export/excel?${query}`, `retenciones_${year}_${period}.xlsx`)} disabled={!report || loading || Boolean(busy)} className="h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white">
              <FileSpreadsheet className="h-4 w-4 mr-2" aria-hidden /> {busy === "excel" ? "Preparando..." : "Descargar Excel"}
            </Button>
          )}
        </div>

        <div role="tablist" aria-label="Retenciones" className="flex gap-2 overflow-x-auto pb-1">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`h-10 shrink-0 px-4 rounded-xl text-sm font-semibold border whitespace-nowrap ${tab === id ? "bg-[hsl(209,79%,27%)] border-transparent text-white" : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"}`}>{label}</button>
          ))}
        </div>

        {tab === "settings" ? <SettingsForm canEdit={can("accounting.settings.manage", "company.manage")} /> : (
          <>
            <div className={`${CARD} p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)] gap-4`}>
              <div>
                <label htmlFor="wr-year" className={LABEL}>Año</label>
                <input id="wr-year" type="number" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} className={FIELD} />
              </div>
              <div>
                <label htmlFor="wr-period" className={LABEL}>Periodo</label>
                <select id="wr-period" value={period} onChange={(e) => setPeriod(e.target.value)} className={FIELD}>
                  <optgroup label="Mes">{PERIODS.slice(0, 12).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup>
                  <optgroup label="Dos meses">{PERIODS.slice(12, 18).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup>
                  <optgroup label="Año"><option value="y">Todo el año</option></optgroup>
                </select>
              </div>
              {tab === "summary" && (
                <div>
                  <label htmlFor="wr-kind" className={LABEL}>Retención</label>
                  <select id="wr-kind" value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}>
                    <option value="">Todas</option>
                    {HELD_LABELS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </div>
              )}
            </div>

            {error && <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 text-red-800 text-sm px-4 py-3">{error}</div>}
            {loading && !report && !error && <p className="py-12 text-center text-sm text-gray-600">Cargando...</p>}

            {report && (
              <div className={`space-y-5 ${loading ? "opacity-60" : ""}`}>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {HELD_LABELS.map(([key, label]) => (
                    <div key={key} className={`${CARD} p-4`}>
                      <dt className="text-sm text-gray-600">{label}</dt>
                      <dd className="text-xl font-bold text-gray-900 tabular-nums">{pesos(report.totals[key])}</dd>
                      <dd className="text-xs text-gray-600 tabular-nums">{key === "reteiva" ? "Sobre un IVA de" : "Sobre"} {pesos(report.totals[`${key}Base`])}</dd>
                    </div>
                  ))}
                </dl>

                {report.documents.length === 0 ? (
                  <div className={`${CARD} p-8 text-center text-sm text-gray-600`}>No le retuviste a nadie en este periodo.</div>
                ) : tab === "summary" ? (
                  <ul className={`${CARD} divide-y divide-gray-100`}>
                    {suppliers.length === 0 && <li className="p-8 text-center text-sm text-gray-600">No hay {HELD_LABELS.find(([k]) => k === kind)?.[1]} en este periodo.</li>}
                    {suppliers.map((s) => (
                      <li key={s.key} className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6">
                        <div className="min-w-0 lg:flex-1">
                          <p className="font-semibold text-gray-900 break-words">{s.name}</p>
                          <p className="text-xs text-gray-600">{s.nit || "Sin documento"} · {s.documents} {s.documents === 1 ? "documento" : "documentos"}</p>
                        </div>
                        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                          {HELD_LABELS.filter(([key]) => (!kind || key === kind) && s[key] !== 0).map(([key, label]) => (
                            <div key={key}><dt className="text-xs text-gray-600">{label}</dt><dd className="font-semibold text-gray-900 tabular-nums">{pesos(s[key])}</dd></div>
                          ))}
                        </dl>
                        <Button variant="outline" className="h-10 rounded-xl" disabled={Boolean(busy)} onClick={() => certificate(s)} aria-label={`Certificado de ${s.name}`}>
                          <Download className="h-4 w-4" aria-hidden /> {busy === s.key ? "Preparando..." : "Certificado"}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul className={`${CARD} divide-y divide-gray-100`}>
                    {report.documents.slice(0, shown).map((d, i) => (
                      <li key={`${d.kind}-${d.id}-${i}`} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 break-words">{d.code} · {d.supplierName}</p>
                          <p className="text-xs text-gray-600">{formatDay(d.day)} · {d.concept} · {pesos(d.base)} sin IVA</p>
                        </div>
                        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm sm:text-right shrink-0">
                          {HELD_LABELS.filter(([key]) => d.percents[key] > 0).map(([key, label]) => (
                            <div key={key}><dt className="text-xs text-gray-600">{label} {d.percents[key].toLocaleString("es-CO", { maximumFractionDigits: 4 })} %</dt><dd className="font-semibold text-gray-900 tabular-nums">{pesos(d.amounts[key])}</dd></div>
                          ))}
                        </dl>
                      </li>
                    ))}
                    {report.documents.length > shown && <li className="p-3 text-center"><Button variant="ghost" onClick={() => setShown(shown + PAGE)}>Ver más</Button></li>}
                  </ul>
                )}
                <p className="text-xs text-gray-600 leading-relaxed">Suma las compras, los gastos y los documentos soporte por su fecha. Las devoluciones, rebajas y notas de ajuste restan en el mes en que se hicieron. Lo que tu contador registre con comprobantes a mano no está aquí. Bi360 no presenta la declaración: con estos valores la hace tu contador.</p>
              </div>
            )}
          </>
        )}
      </main>
      <MobileBottomNav />
    </div>
  )
}

type Rate = Exclude<keyof WithholdingSettings, "expenses">

function SettingsForm({ canEdit }: { canEdit: boolean }) {
  const [form, setForm] = useState<Record<Rate, string> | null>(null)
  const [expenses, setExpenses] = useState<Record<ExpenseKind, Record<keyof ExpenseRates, string>> | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const fill = ({ expenses: byKind, ...data }: WithholdingSettings) => {
    const written = <T extends object>(rates: T) => Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, String(v)])) as Record<keyof T, string>
    setForm(written(data))
    if (byKind) setExpenses(Object.fromEntries(Object.entries(byKind).map(([kind, rates]) => [kind, written(rates)])) as Record<ExpenseKind, Record<keyof ExpenseRates, string>>)
  }
  useEffect(() => { apiJson("withholdings/settings").then((r) => fill(r.data)).catch((err) => setError(message(err))) }, [])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true); setError("")
    try {
      fill((await apiJson("withholdings/settings", { method: "PUT", body: JSON.stringify({ ...form, expenses }) })).data)
      toast.success("Porcentajes guardados")
    } catch (err) { setError(message(err)) } finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} noValidate className={`${CARD} p-4 sm:p-6 space-y-5`}>
      <div className="space-y-1 text-sm text-gray-600 max-w-3xl">
        <p>Bi360 los propone en cada compra o gasto y ahí se pueden cambiar. Si tu empresa no retiene, déjalos en 0.</p>
        <p>Pregúntale a tu contador cuáles te tocan: cambian con las normas y el reteICA depende del municipio.</p>
      </div>
      {form && (
        <div className="space-y-4">
          <h2 className="font-bold text-gray-900">Compras de mercancía</h2>
          {HELD_LABELS.map(([key, label]) => (
            <fieldset key={key} disabled={!canEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-gray-100 pb-4 last:border-0 max-w-3xl">
              <div>
                <label htmlFor={`ws-${key}`} className={LABEL}>{label} (%)</label>
                <input id={`ws-${key}`} type="number" inputMode="decimal" min="0" max="100" step="any" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={FIELD} />
                <p className="text-xs text-gray-500 mt-1">{key === "retefuente" ? "Sobre el valor sin IVA" : key === "reteica" ? "Sobre el valor sin IVA. 9,66 por mil se escribe 0,966" : "Sobre el IVA de la compra"}</p>
              </div>
              <div>
                <label htmlFor={`ws-${key}-base`} className={LABEL}>Compras desde ($)<span className="sr-only"> para {label}</span></label>
                <input id={`ws-${key}-base`} type="number" inputMode="decimal" min="0" step="any" value={form[`${key}Base`]} onChange={(e) => setForm({ ...form, [`${key}Base`]: e.target.value })} className={FIELD} />
                <p className="text-xs text-gray-500 mt-1">En compras de menos valor, sin IVA, no se sugiere. Con 0 se sugiere siempre.</p>
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {expenses && (
        <div className="space-y-4 border-t border-gray-200 pt-5">
          <div>
            <h2 className="font-bold text-gray-900">Gastos</h2>
            <p className="text-sm text-gray-600">Cambian con lo que pagas. El reteIVA es el mismo de las compras. En servicios públicos y otros gastos no se sugiere retención en la fuente ni reteICA.</p>
          </div>
          {EXPENSE_KINDS.map(([kind, label]) => (
            <fieldset key={kind} disabled={!canEdit} className="rounded-2xl border border-gray-200 p-4">
              <legend className="px-1.5 text-sm font-bold text-gray-900">{label}</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {([["retefuente", "Retención en la fuente (%)"], ["retefuenteBase", "Desde ($)"], ["reteica", "ReteICA (%)"], ["reteicaBase", "Desde ($)"]] as const).map(([key, text]) => (
                  <div key={key}>
                    <label htmlFor={`we-${kind}-${key}`} className={LABEL}>{text}</label>
                    <input id={`we-${kind}-${key}`} type="number" inputMode="decimal" min="0" step="any" value={expenses[kind][key]} onChange={(e) => setExpenses({ ...expenses, [kind]: { ...expenses[kind], [key]: e.target.value } })} className={FIELD} />
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {canEdit ? <Button type="submit" disabled={!form || saving} className={`h-11 rounded-xl ${PRIMARY}`}>{saving ? "Guardando..." : "Guardar porcentajes"}</Button>
        : <p className="text-sm text-gray-600">Para cambiarlos necesitas el permiso de configuración contable o de datos de la empresa.</p>}
    </form>
  )
}
