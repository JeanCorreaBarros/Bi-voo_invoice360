"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import toast, { Toaster } from "react-hot-toast"
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Files, Info, Search } from "lucide-react"
import { FIELD, LABEL } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { api, apiJson } from "@/lib/api-client"
import { canOpen, useCan } from "@/lib/access"
import { useAuth } from "@/lib/auth-context"
import type { NavUser } from "@/lib/nav-access"

type Column = { key: string; label: string; type: "text" | "money" }
type Row = Record<string, string | number>
type Format = { code: string; version: number; name: string; columns: Column[]; rows: Row[]; totals: Record<string, number> }
type Party = { name: string; id: string; missing: string[]; kind: "customer" | "supplier" | "employee" | null }
type Entity = { key: string; name: string; nit: string | null; written: boolean }
type Report = {
  year: number; uvt: number
  options: { manualSales: number; manualPurchases: number; skipSales: boolean; skipPurchases: boolean }
  formats: Format[]; review: { level: "warning" | "info"; title: string; detail: string; href?: string }[]
  payrollEntities: Entity[]
  incomplete: Party[]; withoutParty: { code: string; name: string; value: number; entries: string[] }[]
  check: { declared: number; accounted: number; difference: number }
}
type Account = { id: string; code: string; name: string; active: boolean; formats: string[]; concept: string; suggested: string; chosen: boolean }
type Concepts = { concepts: { format: string; list: { code: string; name: string }[] }[]; accounts: Account[] }

const CARD = "bg-white rounded-2xl border border-gray-200"
const PAGE = 50
const money = (value: number) => `${Math.round(value) < 0 ? "-" : ""}$${Math.abs(Math.round(value)).toLocaleString("es-CO")}`
const message = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")

export default function ExogenaPage() {
  const can = useCan()
  // Se presenta al año siguiente: en diciembre ya se prepara la del año en curso.
  const now = new Date()
  const [year, setYear] = useState(String(now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1))
  const [uvtByYear, setUvtByYear] = useState<Record<string, number> | null>(null)
  const [uvt, setUvt] = useState("")
  const [skip, setSkip] = useState<{ skipSales?: boolean; skipPurchases?: boolean }>({})
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [tab, setTab] = useState("review")
  const [exporting, setExporting] = useState(false)
  const last = useRef(0)

  useEffect(() => {
    apiJson("accounting/exogena/uvt").then((r) => setUvtByYear(r.data)).catch((err) => { setError(message(err)); setLoading(false) })
  }, [])

  const unit = uvt || String(uvtByYear?.[year] ?? "")
  const query = new URLSearchParams({ year, uvt: unit, ...Object.fromEntries(Object.entries(skip).map(([k, v]) => [k, String(v)])) }).toString()
  const ready = uvtByYear !== null

  const load = useCallback(async () => {
    const turn = ++last.current
    setLoading(true)
    try {
      const { data } = await apiJson(`accounting/exogena?${query}`)
      if (turn === last.current) { setReport(data); setError("") }
    } catch (err) {
      if (turn === last.current) { setReport(null); setError(message(err)) }
    } finally {
      if (turn === last.current) setLoading(false)
    }
  }, [query])

  useEffect(() => {
    if (!ready) return
    const missing = !/^20[2-9]\d$/.test(year) ? "Escribe el año gravable, por ejemplo 2026." : !unit ? `Escribe el valor de la UVT de ${year}.` : ""
    if (missing) { last.current++; setReport(null); setLoading(false); setError(missing); return }
    const timer = setTimeout(load, 350)
    return () => clearTimeout(timer)
  }, [ready, load, year, unit])

  const download = async () => {
    setExporting(true)
    try {
      const blob = await (await api(`accounting/exogena/export/excel?${query}`)).blob()
      const url = URL.createObjectURL(blob)
      const link = Object.assign(document.createElement("a"), { href: url, download: `exogena_${year}.xlsx` })
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) { toast.error(message(err)) } finally { setExporting(false) }
  }

  const pending = report ? report.incomplete.length + report.withoutParty.length + report.review.filter((r) => r.level === "warning").length : 0
  const tabs = [["review", "Por revisar", pending], ...(report?.formats.map((f) => [f.code, f.code, f.rows.length] as const) ?? []), ["accounts", "Cuentas y conceptos", null]] as [string, string, number | null][]
  const format = report?.formats.find((f) => f.code === tab)

  return (
    <div className="max-w-6xl mx-auto space-y-5 min-w-0">
      <Toaster position="top-center" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2"><Files className="h-5 w-5 text-gray-500" aria-hidden /> Información Exógena</h1>
          <p className="text-sm text-gray-600">Lo que tu empresa le reporta a la DIAN de cada tercero en el año</p>
        </div>
        <Button onClick={download} disabled={!report || loading || exporting} className="h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white">
          <FileSpreadsheet className="h-4 w-4 mr-2" aria-hidden /> {exporting ? "Preparando..." : "Descargar Excel"}
        </Button>
      </div>

      <div className={`${CARD} p-4 sm:p-5 space-y-4`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:max-w-lg">
          <div>
            <label htmlFor="ex-year" className={LABEL}>Año gravable</label>
            <input id="ex-year" type="number" inputMode="numeric" value={year} onChange={(e) => { setYear(e.target.value); setUvt(""); setSkip({}) }} className={FIELD} />
          </div>
          <div>
            <label htmlFor="ex-uvt" className={LABEL}>Valor de la UVT</label>
            <input id="ex-uvt" type="number" inputMode="numeric" value={unit} onChange={(e) => setUvt(e.target.value)} className={FIELD} />
          </div>
        </div>
        {report && report.options.manualSales > 0 && (
          <Check checked={report.options.skipSales} onChange={(v) => setSkip((s) => ({ ...s, skipSales: v }))}
            label={`No sumar ${report.options.manualSales === 1 ? "el comprobante manual de ventas" : `los ${report.options.manualSales} comprobantes manuales de ventas`}`}
            hint="Márcalo si con ellos contabilizas las mismas facturas que ya hiciste en Bi360: así no se cuentan dos veces." />
        )}
        {report && report.options.manualPurchases > 0 && (
          <Check checked={report.options.skipPurchases} onChange={(v) => setSkip((s) => ({ ...s, skipPurchases: v }))}
            label={`No sumar ${report.options.manualPurchases === 1 ? "el comprobante manual de compras" : `los ${report.options.manualPurchases} comprobantes manuales de compras`}`}
            hint="Márcalo si con ellos contabilizas las mismas compras que ya registraste en Bi360." />
        )}
        <p className="text-xs text-gray-600 leading-relaxed">
          Bi360 prepara los datos; no los envía a la DIAN. Los formatos son los del año gravable 2026. Con el Excel, tu contador los revisa y los pasa al prevalidador de la DIAN. No incluye la exógena de los municipios.
        </p>
      </div>

      {error && <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 text-red-800 text-sm px-4 py-3">{error}</div>}

      {!error && (
        <div role="tablist" aria-label="Formatos" className="flex gap-2 overflow-x-auto pb-1 lg:flex-wrap">
          {tabs.map(([id, label, count]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`h-10 shrink-0 px-4 rounded-xl text-sm font-semibold border whitespace-nowrap ${tab === id ? "bg-[hsl(209,79%,27%)] border-transparent text-white" : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"}`}>
              {label}{count !== null && <span className={`ml-2 text-xs ${tab === id ? "text-white/80" : "text-gray-500"}`}>{count}</span>}
            </button>
          ))}
        </div>
      )}

      {tab === "accounts" && !error ? <Accounts canEdit={can("accounting.settings.manage")} onChange={load} />
        : loading && !report ? <p className="py-16 text-center text-sm text-gray-500">Calculando la información del año...</p>
        : report && (
          <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
            {format ? <FormatTable key={format.code} format={format} /> : <Review report={report} canEdit={can("accounting.settings.manage")} onChange={load} />}
          </div>
        )}
    </div>
  )
}

function Check({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(209,79%,27%)]" />
      <span className="text-sm text-gray-900"><span className="font-semibold">{label}</span><span className="block text-xs text-gray-600">{hint}</span></span>
    </label>
  )
}

function Review({ report, canEdit, onChange }: { report: Report; canEdit: boolean; onChange: () => void }) {
  const user = useAuth().user as NavUser | null
  const { check, review, incomplete, withoutParty } = report
  const [all, setAll] = useState(false)
  // Cada renglón se redondea al peso, y la suma puede moverse unos pocos.
  const rows = report.formats.find((f) => f.code === "1007")?.rows.length ?? 0
  const matches = Math.abs(check.difference) <= rows + 1
  const shown = all ? incomplete : incomplete.slice(0, 20)
  const place = (p: Party) => (p.kind === "customer" ? "/clientes" : p.kind === "supplier" ? "/proveedores" : p.kind === "employee" ? "/nomina/empleados" : null)

  return (
    <div className="space-y-4">
      <div className={`${CARD} p-4 sm:p-5`}>
        <h2 className="font-bold text-gray-900 flex items-center gap-2">
          {matches ? <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden /> : <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden />} Ingresos contra la contabilidad
        </h2>
        <dl className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          {[["En la exógena", check.declared], ["En la contabilidad", check.accounted], ["Diferencia", matches ? 0 : check.difference]].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-gray-50 px-4 py-3"><dt className="text-gray-600">{label}</dt><dd className="text-lg font-bold text-gray-900 tabular-nums">{money(Number(value))}</dd></div>
          ))}
        </dl>
        {!matches && <p className="mt-3 text-sm text-gray-700">Suele ser por facturas o notas sin comprobante contable, o por ventas que están en Bi360 y también en un comprobante manual.</p>}
      </div>

      {review.map((r) => (
        <div key={r.title} className={`rounded-2xl border p-4 flex gap-3 ${r.level === "warning" ? "border-amber-200 bg-amber-50" : "border-blue-200 bg-blue-50"}`}>
          {r.level === "warning" ? <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" aria-hidden /> : <Info className="h-5 w-5 shrink-0 text-blue-700" aria-hidden />}
          <div className="min-w-0 text-sm text-gray-900">
            <p className="font-semibold">{r.title}</p>
            <p className="text-gray-700 break-words">{r.detail}</p>
            {r.href && canOpen(r.href, user) && <Link href={r.href} className="inline-block mt-1 font-semibold text-[hsl(209,79%,27%)] underline">Ir a revisarlo</Link>}
          </div>
        </div>
      ))}

      {report.payrollEntities.length > 0 && <Entities key={JSON.stringify(report.payrollEntities)} list={report.payrollEntities} canEdit={canEdit} onChange={onChange} />}

      {withoutParty.length > 0 && (
        <div className={`${CARD} p-4 sm:p-5`}>
          <h2 className="font-bold text-gray-900">Movimientos sin tercero</h2>
          <p className="text-sm text-gray-600">Son de comprobantes que no dicen a quién se le pagó o quién debe. No están en los formatos. Anula el comprobante y hazlo de nuevo eligiendo el tercero de la línea.</p>
          <ul className="mt-3 divide-y divide-gray-100 text-sm">
            {withoutParty.map((a) => (
              <li key={a.code} className="py-2 flex justify-between gap-4"><span className="min-w-0 text-gray-800">{a.code} {a.name}{a.entries.length > 0 && <span className="block text-xs text-gray-600 break-words">{a.entries.length === 1 ? "Comprobante" : "Comprobantes"}: {a.entries.slice(0, 12).join(", ")}{a.entries.length > 12 && ` y ${a.entries.length - 12} más`}</span>}</span><span className="tabular-nums font-semibold text-gray-900">{money(a.value)}</span></li>
            ))}
          </ul>
        </div>
      )}

      {incomplete.length > 0 && (
        <div className={`${CARD} p-4 sm:p-5`}>
          <h2 className="font-bold text-gray-900">Terceros con datos incompletos ({incomplete.length})</h2>
          <p className="text-sm text-gray-600">Complétalos en su ficha y vuelve a esta pantalla.</p>
          <ul className="mt-3 divide-y divide-gray-100 text-sm">
            {shown.map((p) => {
              const href = place(p)
              return (
                <li key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 break-words">{p.name}</p>
                    <p className="text-gray-600">{p.id}. Falta: {p.missing.join(", ")}.{!href && " No tiene ficha: créalo como cliente o proveedor con ese número."}</p>
                  </div>
                  {href && canOpen(href, user) && <Link href={`${href}?buscar=${encodeURIComponent(p.name)}`} className="font-semibold text-[hsl(209,79%,27%)] underline shrink-0">Completar</Link>}
                </li>
              )
            })}
          </ul>
          {incomplete.length > 20 && <Button variant="outline" onClick={() => setAll(!all)} className="mt-3 h-10 rounded-xl">{all ? "Ver menos" : `Ver los ${incomplete.length}`}</Button>}
        </div>
      )}

      {!review.length && !incomplete.length && !withoutParty.length && (
        <p className={`${CARD} p-6 text-center text-sm text-gray-700`}>No hay nada pendiente por revisar.</p>
      )}
    </div>
  )
}

/** La nómina guarda el nombre de cada EPS, fondo, ARL y caja: la DIAN pide su NIT. */
function Entities({ list, canEdit, onChange }: { list: Entity[]; canEdit: boolean; onChange: () => void }) {
  const [nits, setNits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const missing = list.filter((e) => !e.nit).length
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiJson("accounting/exogena/payroll-entities", { method: "PUT", body: JSON.stringify({ nits }) })
      toast.success("NIT guardados")
      onChange()
    } catch (err) { toast.error(message(err)) } finally { setSaving(false) }
  }
  return (
    <details className={`${CARD} p-4 sm:p-5`} open={missing > 0}>
      <summary className="cursor-pointer font-bold text-gray-900">NIT de las entidades de la nómina{missing > 0 && ` (${missing === 1 ? "falta 1" : `faltan ${missing}`})`}</summary>
      <form onSubmit={submit} className="pt-2 space-y-4">
        <p className="text-sm text-gray-600">Está en la planilla que pagas y en el certificado de cada entidad. Se escribe una sola vez.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {list.map((e) => e.written ? (
            <div key={e.key}>
              <label htmlFor={`nit-${e.key}`} className={LABEL}>{e.name}</label>
              <input id={`nit-${e.key}`} inputMode="numeric" maxLength={13} placeholder="900123456-8" disabled={!canEdit} value={nits[e.key] ?? e.nit ?? ""} onChange={(ev) => setNits({ ...nits, [e.key]: ev.target.value })} className={FIELD} />
            </div>
          ) : <p key={e.key} className="text-sm text-red-700 self-center">{e.name}: {e.key.startsWith("ARL") ? "elígela en Nómina, Planilla." : "escríbela en la ficha de cada empleado."}</p>)}
        </div>
        {canEdit && <Button type="submit" disabled={saving || !Object.keys(nits).length} className="h-11 rounded-xl bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,22%)] text-white">{saving ? "Guardando..." : "Guardar NIT"}</Button>}
      </form>
    </details>
  )
}

function FormatTable({ format }: { format: Format }) {
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const values = format.columns.filter((c) => c.type === "money")
  // Las columnas de valores que van todas en cero no se muestran; en el Excel sí están.
  const shown = values.filter((c, i) => i === 0 || format.totals[c.key] !== 0)
  const hasConcept = format.columns.some((c) => c.key === "concept")
  const nameOf = (r: Row) => String(r.company || [r.firstName, r.otherNames, r.lastName1, r.lastName2].filter(Boolean).join(" "))
  const q = search.trim().toLowerCase()
  const rows = format.rows.filter((r) => !q || nameOf(r).toLowerCase().includes(q) || String(r.id).toLowerCase().includes(q) || String(r.concept).includes(q))
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const current = Math.min(page, pages)

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100">
        <h2 className="font-bold text-gray-900">Formato {format.code} <span className="font-normal text-gray-600">versión {format.version}. {format.name}</span></h2>
        {format.rows.length > 0 && (
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden />
            <input aria-label="Buscar tercero" placeholder="Buscar por nombre o documento" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className={`${FIELD} pl-9`} />
          </div>
        )}
      </div>
      {rows.length === 0 ? <p className="p-8 text-center text-sm text-gray-600">{format.rows.length ? "Nada coincide con la búsqueda." : "No hay nada que reportar en este formato."}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 text-left text-xs font-semibold text-gray-600">
                {hasConcept && <th className="px-4 py-3">Concepto</th>}
                <th className="px-4 py-3">Tercero</th>
                {shown.map((c) => <th key={c.key} className="px-4 py-3 text-right min-w-32">{c.label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.slice((current - 1) * PAGE, current * PAGE).map((r) => (
                <tr key={`${r.concept} ${r.id}`}>
                  {hasConcept && <td className="px-4 py-2.5 tabular-nums text-gray-800">{r.concept}</td>}
                  <td className="px-4 py-2.5 min-w-48"><span className="font-medium text-gray-900 break-words">{nameOf(r)}</span><span className="block text-xs text-gray-600">{r.id}{r.dv ? `-${r.dv}` : ""}</span></td>
                  {shown.map((c) => <td key={c.key} className="px-4 py-2.5 text-right tabular-nums text-gray-900 whitespace-nowrap">{money(Number(r[c.key]))}</td>)}
                </tr>
              ))}
            </tbody>
            {!q && (
              <tfoot>
                <tr className="bg-gray-50 font-bold text-gray-900">
                  {hasConcept && <td />}
                  <td className="px-4 py-3">Total</td>
                  {shown.map((c) => <td key={c.key} className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{money(format.totals[c.key])}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="p-3 flex items-center justify-center gap-3 border-t border-gray-100 text-sm text-gray-700">
          <Button variant="outline" disabled={current === 1} onClick={() => setPage(current - 1)} className="h-10 rounded-xl">Anterior</Button>
          Página {current} de {pages}
          <Button variant="outline" disabled={current === pages} onClick={() => setPage(current + 1)} className="h-10 rounded-xl">Siguiente</Button>
        </div>
      )}
    </div>
  )
}

const CLASSES: Record<string, string> = { "1": "Activo", "2": "Pasivo", "4": "Ingresos", "5": "Gastos", "6": "Costo de ventas", "7": "Costos de producción" }

function Accounts({ canEdit, onChange }: { canEdit: boolean; onChange: () => void }) {
  const [data, setData] = useState<Concepts | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState("")
  const [search, setSearch] = useState("")

  useEffect(() => {
    apiJson("accounting/exogena/concepts").then((r) => setData(r.data)).catch((err) => setError(message(err)))
  }, [])

  const save = async (account: Account, value: string) => {
    setSaving(account.id)
    try {
      const { data: next } = await apiJson(`accounting/exogena/concepts/${account.id}`, { method: "PUT", body: JSON.stringify({ concept: value }) })
      setData(next)
      onChange()
    } catch (err) { toast.error(message(err)) } finally { setSaving("") }
  }

  if (error) return <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 text-red-800 text-sm px-4 py-3">{error}</div>
  if (!data) return <p className="py-16 text-center text-sm text-gray-500">Cargando las cuentas...</p>

  const q = search.trim().toLowerCase()
  const accounts = data.accounts.filter((a) => !q || a.code.startsWith(q) || a.name.toLowerCase().includes(q))
  const groups = Object.keys(CLASSES).map((c) => ({ id: c, list: accounts.filter((a) => a.code[0] === c) })).filter((g) => g.list.length)

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100">
        <p className="text-sm text-gray-700 max-w-2xl">Con qué concepto se reporta cada cuenta. Bi360 propone uno según la cuenta{canEdit ? ": cámbialo si tu contador usa otro." : ". Lo cambia quien administra la configuración contable."}</p>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden />
          <input aria-label="Buscar cuenta" placeholder="Buscar cuenta" value={search} onChange={(e) => setSearch(e.target.value)} className={`${FIELD} pl-9`} />
        </div>
      </div>
      {!groups.length && <p className="p-8 text-center text-sm text-gray-600">Nada coincide con la búsqueda.</p>}
      {groups.map((g) => (
        <section key={g.id}>
          <h2 className="px-4 sm:px-5 py-2 bg-gray-50 text-xs font-bold text-gray-600">{CLASSES[g.id]}</h2>
          <ul className="divide-y divide-gray-100">
            {g.list.map((a) => {
              const options = data.concepts.filter((c) => a.formats.includes(c.format)).flatMap((c) => c.list)
              const canDeduct = a.formats.includes("1001") && ["5", "7"].includes(a.code[0])
              return (
                <li key={a.id} className="px-4 sm:px-5 py-2.5 grid grid-cols-1 md:grid-cols-2 gap-2 items-center">
                  <span className="text-sm text-gray-900 min-w-0 break-words"><span className="tabular-nums text-gray-600">{a.code}</span> {a.name}{a.chosen && <span className="ml-2 text-xs font-semibold text-[hsl(209,79%,27%)]">Cambiado</span>}</span>
                  <select aria-label={`Concepto de ${a.code} ${a.name}`} value={a.concept} disabled={!canEdit || saving !== ""} onChange={(e) => save(a, e.target.value)} className={FIELD}>
                    <option value="NONE">No se reporta</option>
                    {options.map((o) => <option key={o.code} value={o.code}>{o.code} {o.name}</option>)}
                    {canDeduct && <optgroup label="No deducible de renta">{options.map((o) => <option key={o.code} value={`${o.code}N`}>{o.code} {o.name}, no deducible</option>)}</optgroup>}
                  </select>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
