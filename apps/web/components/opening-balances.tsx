"use client"

// Saldos iniciales: arranque de una empresa que viene de otro programa.
// Excel y carga a mano llenan el MISMO borrador; nada se guarda en la empresa
// hasta que el servidor lo revisa y la persona confirma. Las columnas llegan
// del servidor (sections.js), que también arma la plantilla.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Download, Eye, FileSpreadsheet,
  FileInput, Pencil, Plus, RotateCcw, Save, Search, ShieldCheck, Trash2, Undo2, XCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ForeignImport } from "@/components/foreign-import"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"
const PAGE_SIZE = 50
const PRIMARY = "bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)] text-white"

export type Column = { key: string; label: string; type: string; required?: boolean; options?: string[]; hint?: string; width: number }
export type Section = { key: string; title: string; help: string; columns: Column[] }
export type Row = Record<string, string | number>
type Data = Record<string, Row[]>
type Totals = { count: number; total: number; people?: number }
type Summary = {
  debit: number; credit: number; difference: number; accounts: number; numbering: number
  receivables: Totals; payables: Totals; inventory: Totals; banks: Totals; assets: Totals
}
type Issue = { section: string | null; row: number | null; column: string | null; message: string }
type Review = { errors: Issue[]; errorCount: number; warnings: string[]; summary: Summary }
type Status = "DRAFT" | "POSTED" | "UNDONE"
type Load = {
  id: number; status: Status; cutoffDate: string; fileName: string | null; summary: Summary | null
  createdByName: string | null; createdAt: string; postedAt: string | null; postedByName: string | null
  undoneAt: string | null; undoneByName: string | null; data?: Data
}

const STATUS: Record<Status, { label: string; className: string }> = {
  DRAFT: { label: "Borrador", className: "bg-amber-100 text-amber-800" },
  POSTED: { label: "Confirmada", className: "bg-emerald-100 text-emerald-700" },
  UNDONE: { label: "Deshecha", className: "bg-gray-200 text-gray-600" },
}

export async function api(path: string, options: RequestInit = {}) {
  let token: string | null = null
  try { token = sessionStorage.getItem("token") } catch { /* almacenamiento bloqueado */ }
  const isJson = typeof options.body === "string"
  const res = await fetch(`${apiBase}opening-balances${path}`, {
    ...options,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(isJson ? { "Content-Type": "application/json" } : {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    if (res.status === 403) throw new Error("No tienes permiso para manejar saldos iniciales. Pídeselo al administrador en Usuarios → Roles y vuelve a entrar.")
    throw new Error(body?.message || "No se pudo completar la operación")
  }
  return res
}
export const apiJson = async (path: string, options?: RequestInit) => (await api(path, options)).json()

export const money = (n: number) => `$${Number(n || 0).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/")
const moment = (iso: string) => new Date(iso).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" })
const isNumeric = (c: Column) => ["money", "quantity", "integer"].includes(c.type)
export const errorText = (err: unknown) => (err instanceof Error ? err.message : "Error inesperado")

function lastMonthEnd() {
  const now = new Date()
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 0))
  return d.toISOString().slice(0, 10)
}

// Fechas DD/MM/AAAA del Excel → formato del selector de fecha.
function toIso(value: string | number | undefined) {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(String(value ?? "").trim())
  if (!m) return String(value ?? "")
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
  const d = new Date(`${iso}T00:00:00Z`)
  // Una fecha que no existe (31/02) se deja como se escribió, para que se vea.
  return !isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : String(value)
}

function display(column: Column, value: string | number | undefined) {
  if (value === undefined || value === null) return ""
  if (typeof value === "number" && (column.type === "money" || column.type === "quantity")) {
    return value.toLocaleString("es-CO", { maximumFractionDigits: 6 })
  }
  return String(value)
}

/* ───────────── Tabla editable ───────────── */
function SectionTable({ section, rows, issues, readOnly, onChange }: {
  section: Section; rows: Row[]; issues: Issue[]; readOnly: boolean; onChange: (rows: Row[]) => void
}) {
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState("")
  const [onlyErrors, setOnlyErrors] = useState(false)

  useEffect(() => { setPage(0); setSearch(""); setOnlyErrors(false) }, [section.key])

  const issuesByRow = useMemo(() => {
    const map = new Map<number, Issue[]>()
    for (const issue of issues) if (issue.row) map.set(issue.row - 1, [...(map.get(issue.row - 1) ?? []), issue])
    return map
  }, [issues])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.map((row, index) => ({ row, index })).filter(({ row, index }) =>
      (!onlyErrors || issuesByRow.has(index)) && (!q || Object.values(row).some((v) => String(v).toLowerCase().includes(q))))
  }, [rows, search, onlyErrors, issuesByRow])

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const shown = visible.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)

  const setCell = (index: number, key: string, value: string) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)))

  // Pegar un rango copiado de Excel: llena desde la celda actual hacia abajo.
  const paste = (e: React.ClipboardEvent, index: number, columnIndex: number) => {
    const text = e.clipboardData.getData("text/plain").replace(/\r/g, "").replace(/\n$/, "")
    if (!/[\t\n]/.test(text)) return
    e.preventDefault()
    const next = [...rows]
    text.split("\n").forEach((line, i) => {
      const target = { ...(next[index + i] ?? {}) }
      line.split("\t").forEach((cell, j) => {
        const column = section.columns[columnIndex + j]
        if (column) target[column.key] = column.type === "date" ? toIso(cell) : cell.trim()
      })
      next[index + i] = target
    })
    onChange(next)
  }

  const addRow = () => {
    onChange([...rows, {}])
    setSearch(""); setOnlyErrors(false)
    setPage(Math.floor(rows.length / PAGE_SIZE))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-gray-500 flex-1 min-w-[240px]">{section.help}</p>
        {rows.length > 8 && (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input aria-label="Buscar en la tabla" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} placeholder="Buscar..." className="h-9 pl-9 w-48 rounded-lg" />
          </div>
        )}
        {issuesByRow.size > 0 && (
          <Button size="sm" variant="outline" onClick={() => { setOnlyErrors(!onlyErrors); setPage(0) }} className={`h-9 rounded-lg ${onlyErrors ? "border-red-300 bg-red-50 text-red-700" : ""}`}>
            {onlyErrors ? "Ver todas" : `Solo con errores (${issuesByRow.size})`}
          </Button>
        )}
      </div>

      <div className="border border-gray-200 rounded-xl overflow-auto max-h-[520px]">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-gray-50">
            <tr>
              <th className="px-2 py-2 text-xs font-semibold text-gray-400 w-10">#</th>
              {section.columns.map((c) => (
                <th key={c.key} title={c.hint} className={`px-2 py-2 text-xs font-semibold text-gray-600 whitespace-nowrap ${isNumeric(c) ? "text-right" : "text-left"}`}>
                  {c.label}{c.required && <span className="text-red-500"> *</span>}
                </th>
              ))}
              {!readOnly && <th className="w-10" />}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ row, index }) => {
              const rowIssues = issuesByRow.get(index) ?? []
              return (
                <tr key={index} className={`border-t border-gray-100 ${rowIssues.length ? "bg-red-50/60" : ""}`}>
                  <td className="px-2 text-xs text-gray-400 text-center">{index + 1}</td>
                  {section.columns.map((c, ci) => {
                    const issue = rowIssues.find((i) => i.column === c.key)
                    const value = display(c, row[c.key])
                    const common = {
                      "aria-label": `${c.label}, fila ${index + 1}`,
                      "aria-invalid": Boolean(issue),
                      title: issue?.message ?? c.hint,
                      disabled: readOnly,
                      style: { minWidth: c.width * 7.5 },
                      className: `w-full h-9 px-2 text-sm bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-[hsl(209,79%,35%)] disabled:text-gray-700 ${isNumeric(c) ? "text-right tabular-nums" : ""} ${issue ? "ring-1 ring-inset ring-red-400 text-red-700" : ""}`,
                    }
                    return (
                      <td key={c.key} className="p-0 border-l border-gray-100">
                        {c.options ? (
                          <select {...common} value={value} onChange={(e) => setCell(index, c.key, e.target.value)}>
                            <option value="" />
                            {value && !c.options.includes(value) && <option value={value}>{value}</option>}
                            {c.options.map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <input
                            {...common}
                            type={c.type === "date" && (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) ? "date" : "text"}
                            inputMode={isNumeric(c) ? "decimal" : undefined}
                            value={value}
                            onChange={(e) => setCell(index, c.key, e.target.value)}
                            onPaste={(e) => paste(e, index, ci)}
                          />
                        )}
                      </td>
                    )
                  })}
                  {!readOnly && (
                    <td className="text-center border-l border-gray-100">
                      <button type="button" aria-label={`Quitar fila ${index + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== index))} className="p-1.5 text-gray-300 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}
            {shown.length === 0 && (
              <tr><td colSpan={section.columns.length + 2} className="py-10 text-center text-sm text-gray-400">
                {rows.length ? "Ninguna fila coincide" : readOnly ? "Sin datos en esta sección" : "Sin filas. Agrega una o pega un rango copiado de Excel."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-2">
        {!readOnly ? (
          <Button size="sm" variant="outline" onClick={addRow} className="h-9 rounded-lg"><Plus className="h-4 w-4 mr-1" /> Agregar fila</Button>
        ) : <span />}
        {pages > 1 && (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Button size="sm" variant="outline" aria-label="Página anterior" disabled={current === 0} onClick={() => setPage(current - 1)} className="h-9 px-2"><ChevronLeft className="h-4 w-4" /></Button>
            {current + 1} de {pages}
            <Button size="sm" variant="outline" aria-label="Página siguiente" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className="h-9 px-2"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ───────────── Totales ───────────── */
function SummaryCards({ summary }: { summary: Summary }) {
  const cards: [string, string, string][] = [
    ["Por cobrar", money(summary.receivables.total), `${summary.receivables.count} factura(s), ${summary.receivables.people} cliente(s)`],
    ["Por pagar", money(summary.payables.total), `${summary.payables.count} factura(s), ${summary.payables.people} proveedor(es)`],
    ["Inventario", money(summary.inventory.total), `${summary.inventory.count} producto(s)`],
    ["Bancos", money(summary.banks.total), `${summary.banks.count} cuenta(s)`],
    ["Activos fijos", money(summary.assets.total), `${summary.assets.count} activo(s), neto`],
  ]
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {cards.map(([label, value, detail]) => (
          <div key={label} className="rounded-xl border border-gray-100 bg-gray-50 p-3">
            <p className="text-xs font-semibold text-gray-500">{label}</p>
            <p className="text-base font-bold text-gray-900 tabular-nums break-words">{value}</p>
            <p className="text-xs text-gray-500">{detail}</p>
          </div>
        ))}
      </div>
      <div className={`rounded-xl border p-3 flex flex-wrap gap-x-8 gap-y-1 text-sm tabular-nums ${summary.difference === 0 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>
        <span>Débitos <b>{money(summary.debit)}</b></span>
        <span>Créditos <b>{money(summary.credit)}</b></span>
        <span className="font-bold">{summary.difference === 0 ? "Cuadrado" : `Diferencia ${money(Math.abs(summary.difference))}`}</span>
      </div>
    </div>
  )
}

/* ───────────── Editor ───────────── */
function Editor({ initial, sections, onBack }: { initial: Load; sections: Section[]; onBack: () => void }) {
  const readOnly = initial.status !== "DRAFT"
  const [data, setData] = useState<Data>(initial.data ?? {})
  const [cutoff, setCutoff] = useState(initial.cutoffDate.slice(0, 10))
  const [active, setActive] = useState(sections[0].key)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [importing, setImporting] = useState(false)
  const reviewRef = useRef<HTMLDivElement>(null)
  const section = sections.find((s) => s.key === active)!

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  // Cualquier cambio invalida la revisión: siempre se confirma lo último revisado.
  const change = (key: string, rows: Row[]) => {
    setData((prev) => ({ ...prev, [key]: rows }))
    setDirty(true)
    setAccepted(false)
    setReview(null)
  }

  const save = async () => {
    const { data: saved } = await apiJson(`/${initial.id}`, { method: "PUT", body: JSON.stringify({ cutoffDate: cutoff, data }) })
    setData(saved.data)
    setDirty(false)
  }

  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name)
    try { await action() } catch (err) { toast.error(errorText(err), { duration: 7000 }) } finally { setBusy(null) }
  }

  const doReview = () => run("review", async () => {
    await save()
    const { data: result } = await apiJson(`/${initial.id}/review`)
    setReview(result)
    setAccepted(false)
    setTimeout(() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50)
  })

  const confirmLoad = () => run("post", async () => {
    await api(`/${initial.id}/post`, { method: "POST", body: JSON.stringify({ acceptedWarnings: review?.warnings ?? [] }) })
    toast.success("Saldos iniciales cargados")
    onBack()
  })

  const addDifference = () => {
    if (!review) return
    const { difference } = review.summary
    change("accounts", [...(data.accounts ?? []), {
      code: "310505", name: "Capital Suscrito y Pagado",
      ...(difference > 0 ? { credit: difference } : { debit: -difference }),
    }])
    setActive("accounts")
    toast.success("Agregué la diferencia a Capital. Revisa de nuevo para continuar.")
  }

  const goBack = () => {
    if (dirty && !window.confirm("Tienes cambios sin guardar. ¿Salir y perderlos?")) return
    onBack()
  }

  const countErrors = (key: string) => review?.errors.filter((e) => e.section === key).length ?? 0

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Button variant="ghost" onClick={goBack} className="h-10 px-2 text-gray-500"><ArrowLeft className="h-4 w-4 mr-1" /> Volver</Button>
        <div className="flex-1 min-w-[200px]">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Carga de saldos N.° {initial.id}</h1>
          <p className="text-sm text-gray-500">{initial.fileName ? `Desde ${initial.fileName}` : "Llenada a mano"} · {STATUS[initial.status].label}</p>
        </div>
        <label className="text-xs font-semibold text-gray-500">
          Fecha de corte
          <Input type="date" value={cutoff} disabled={readOnly} onChange={(e) => { setCutoff(e.target.value); setDirty(true); setReview(null) }} className="h-10 mt-1 rounded-lg text-gray-900" />
        </label>
        {!readOnly && (
          <>
            <Button variant="outline" disabled={!!busy || !cutoff} onClick={() => setImporting(true)} className="h-10 rounded-lg">
              <FileInput className="h-4 w-4 mr-2" /> Traer de otro programa
            </Button>
            <Button variant="outline" disabled={!!busy || !dirty || !cutoff} onClick={() => run("save", async () => { await save(); toast.success("Borrador guardado") })} className="h-10 rounded-lg">
              <Save className="h-4 w-4 mr-2" /> {busy === "save" ? "Guardando..." : "Guardar borrador"}
            </Button>
            <Button disabled={!!busy || !cutoff} onClick={doReview} className={`h-10 rounded-lg ${PRIMARY}`}>
              <ShieldCheck className="h-4 w-4 mr-2" /> {busy === "review" ? "Revisando..." : "Revisar"}
            </Button>
          </>
        )}
      </div>

      {importing && (
        <ForeignImport sections={sections} cutoffDate={cutoff} existing={data} onClose={() => setImporting(false)}
          onAdd={async (key, rows, replace) => {
            change(key, replace ? rows : [...(data[key] ?? []), ...rows])
            setActive(key)
            setImporting(false)
            toast.success(`${rows.length} fila(s) agregadas al borrador. Guárdalo o revísalo para no perderlas.`)
          }} />
      )}

      {readOnly && initial.summary && <SummaryCards summary={initial.summary} />}

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
        <div role="tablist" className="flex gap-1 overflow-x-auto pb-3 mb-3 border-b border-gray-100">
          {sections.map((s) => {
            const count = data[s.key]?.length ?? 0
            const errors = countErrors(s.key)
            return (
              <button key={s.key} type="button" role="tab" aria-selected={active === s.key} onClick={() => setActive(s.key)}
                className={`px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${active === s.key ? "bg-[hsl(209,79%,35%)] text-white" : "text-gray-600 hover:bg-gray-100"}`}>
                {s.title}
                {count > 0 && <span className={`ml-1.5 text-xs ${active === s.key ? "text-white/80" : "text-gray-400"}`}>{count}</span>}
                {errors > 0 && <span className="ml-1.5 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-xs">{errors}</span>}
              </button>
            )
          })}
        </div>
        <SectionTable section={section} rows={data[active] ?? []} readOnly={readOnly} issues={review?.errors.filter((e) => e.section === active) ?? []} onChange={(rows) => change(active, rows)} />
      </div>

      {review && (
        <div ref={reviewRef} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-4 scroll-mt-20">
          <h2 className="text-lg font-bold text-gray-900">Resultado de la revisión</h2>
          <SummaryCards summary={review.summary} />

          {review.summary.difference !== 0 && (
            <div className="text-sm text-gray-600 flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-[260px]">Si no manejas balance y solo quieres arrancar con cartera, inventario y bancos, puedes llevar la diferencia al capital. Si tienes contador, confírmalo antes con él.</p>
              <Button variant="outline" onClick={addDifference} className="h-9 rounded-lg">Llevar la diferencia a Capital (310505)</Button>
            </div>
          )}

          {review.errorCount > 0 && (
            <div>
              <p className="flex items-center gap-2 font-semibold text-red-700"><XCircle className="h-4 w-4" /> {review.errorCount} error(es) por corregir</p>
              <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-gray-100 border border-gray-100 rounded-xl">
                {review.errors.map((e, i) => (
                  <li key={i}>
                    <button type="button" disabled={!e.section} onClick={() => { setActive(e.section!); window.scrollTo({ top: 0, behavior: "smooth" }) }} className="w-full text-left px-3 py-2 text-sm text-gray-700 enabled:hover:bg-gray-50">
                      {e.section && <b className="text-gray-900">{sections.find((s) => s.key === e.section)?.title}{e.row ? `, fila ${e.row}` : ""}: </b>}{e.message}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.warnings.length > 0 && (
            <div>
              <p className="flex items-center gap-2 font-semibold text-amber-800"><AlertTriangle className="h-4 w-4" /> Ten en cuenta</p>
              <ul className="mt-2 space-y-1 text-sm text-gray-700 list-disc pl-6 max-h-60 overflow-y-auto">
                {review.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}

          {review.errorCount === 0 && (
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-gray-100">
              {review.warnings.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-gray-700 flex-1 min-w-[240px]">
                  <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="h-4 w-4" /> Leí los puntos anteriores y estoy de acuerdo
                </label>
              ) : <p className="flex-1 flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Todo en orden</p>}
              <Button disabled={!!busy || (review.warnings.length > 0 && !accepted)} onClick={confirmLoad} className={`h-11 px-6 rounded-xl font-bold ${PRIMARY}`}>
                {busy === "post" ? "Cargando saldos..." : "Confirmar y cargar"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/* ───────────── Pantalla principal ───────────── */
export function OpeningBalances() {
  const [sections, setSections] = useState<Section[]>([])
  const [loads, setLoads] = useState<Load[]>([])
  const [loading, setLoading] = useState(true)
  const [denied, setDenied] = useState<string | null>(null)
  const [open, setOpen] = useState<Load | null>(null)
  const [cutoff, setCutoff] = useState(lastMonthEnd)
  const [busy, setBusy] = useState(false)
  const [statusFilter, setStatusFilter] = useState<"" | Status>("")
  const [search, setSearch] = useState("")
  const [undoing, setUndoing] = useState<Load | null>(null)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [s, l] = await Promise.all([apiJson("/sections"), apiJson("")])
      setSections(s.data)
      setLoads(l.data)
      setDenied(null)
    } catch (err) {
      setDenied(errorText(err))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try { await action() } catch (err) { toast.error(errorText(err), { duration: 9000 }) } finally { setBusy(false) }
  }

  const create = async (data: Data, fileName?: string) => {
    const { data: created } = await apiJson("", { method: "POST", body: JSON.stringify({ cutoffDate: cutoff, data, fileName }) })
    setOpen(created)
  }

  const upload = (file: File) => run(async () => {
    const body = new FormData()
    body.append("file", file)
    const result = await apiJson("/read", { method: "POST", body })
    // Fechas escritas como texto en Excel: al formato del selector.
    for (const s of sections) for (const c of s.columns.filter((x) => x.type === "date")) {
      for (const row of result.data[s.key]) if (row[c.key] !== undefined) row[c.key] = toIso(row[c.key])
    }
    await create(result.data, result.fileName)
    toast.success("Archivo leído. Revisa los datos antes de confirmar.")
  })

  const downloadTemplate = () => run(async () => {
    const url = URL.createObjectURL(await (await api("/template")).blob())
    const a = document.createElement("a")
    a.href = url
    a.download = "plantilla_saldos_iniciales.xlsx"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })

  const openLoad = (id: number) => run(async () => setOpen((await apiJson(`/${id}`)).data))

  const undo = (target: Load) => run(async () => {
    const { kept } = await apiJson(`/${target.id}/undo`, { method: "POST" })
    toast.success(kept.length ? `Carga deshecha. Se conservó por estar en uso: ${kept.join(", ")}` : "Carga deshecha: todo quedó como estaba antes", { duration: 7000 })
    setUndoing(null)
    await load()
  })

  const removeDraft = (target: Load) => {
    if (!window.confirm(`¿Eliminar el borrador N.° ${target.id}? No se puede recuperar.`)) return
    run(async () => { await api(`/${target.id}`, { method: "DELETE" }); toast.success("Borrador eliminado"); await load() })
  }

  if (open) {
    return <div className="max-w-7xl mx-auto"><Editor key={open.id} initial={open} sections={sections} onBack={() => { setOpen(null); load() }} /></div>
  }

  const filtered = loads.filter((l) => {
    const q = search.trim().toLowerCase()
    return (!statusFilter || l.status === statusFilter)
      && (!q || [String(l.id), l.fileName, l.createdByName, l.postedByName, l.undoneByName].some((v) => v?.toLowerCase().includes(q)))
  })

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Saldos Iniciales</h1>
        <p className="text-sm text-gray-500">Trae los saldos de tu programa anterior para seguir trabajando en Bi360 sin empezar de cero.</p>
      </div>

      {denied ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-600">{denied}</div>
      ) : (
        <>
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
            <div className="flex flex-wrap items-end gap-4">
              <label className="text-sm font-semibold text-gray-700">
                Fecha de corte
                <Input type="date" value={cutoff} onChange={(e) => setCutoff(e.target.value)} className="h-11 mt-1 rounded-xl w-48" />
              </label>
              <p className="flex-1 min-w-[260px] text-sm text-gray-500 pb-1">El día hasta el que trabajaste en el otro programa. Todos los saldos deben ser a esa misma fecha.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" disabled={busy || loading || !cutoff} onClick={() => setImporting(true)} className="h-11 rounded-xl"><FileInput className="h-4 w-4 mr-2" /> Traer de otro programa</Button>
              <Button variant="outline" disabled={busy || loading} onClick={downloadTemplate} className="h-11 rounded-xl"><Download className="h-4 w-4 mr-2" /> Descargar plantilla</Button>
              <Button disabled={busy || loading || !cutoff} onClick={() => fileRef.current?.click()} className={`h-11 rounded-xl ${PRIMARY}`}><FileSpreadsheet className="h-4 w-4 mr-2" /> Subir plantilla</Button>
              <Button variant="outline" disabled={busy || loading || !cutoff} onClick={() => run(() => create({}))} className="h-11 rounded-xl"><Pencil className="h-4 w-4 mr-2" /> Llenar a mano</Button>
              <input ref={fileRef} type="file" accept=".xlsx" className="hidden" aria-label="Archivo de saldos iniciales" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f) }} />
            </div>
            <p className="text-sm text-gray-500">«Traer de otro programa» lee los reportes que exportan Siigo, World Office, Alegra y otros, sin pasarlos a la plantilla. Todo queda en un borrador. Nada cambia en tu empresa hasta que lo revises y confirmes.</p>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-4 flex flex-wrap items-center gap-3 border-b border-gray-100">
              <h2 className="font-bold text-gray-900 flex-1">Historial de cargas</h2>
              <select aria-label="Filtrar por estado" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | Status)} className="h-10 px-3 rounded-lg border border-gray-200 bg-white text-sm">
                <option value="">Todos los estados</option>
                {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
              </select>
              <Input aria-label="Buscar carga" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Usuario, archivo o número" className="h-10 w-56 rounded-lg" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500">
                  <tr>{["N.°", "Creada", "Corte", "Origen", "Total", "Estado", "Usuario", ""].map((h, i) => <th key={i} className="px-3 py-3 text-left font-semibold whitespace-nowrap">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-3 font-semibold text-gray-900">{l.id}</td>
                      <td className="px-3 py-3 text-gray-600 whitespace-nowrap">{moment(l.createdAt)}</td>
                      <td className="px-3 py-3 text-gray-600 whitespace-nowrap">{day(l.cutoffDate)}</td>
                      <td className="px-3 py-3 text-gray-600 max-w-52 truncate" title={l.fileName ?? undefined}>{l.fileName ?? "A mano"}</td>
                      <td className="px-3 py-3 text-gray-900 tabular-nums whitespace-nowrap">{l.summary ? money(l.summary.debit) : "—"}</td>
                      <td className="px-3 py-3"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS[l.status].className}`}>{STATUS[l.status].label}</span></td>
                      <td className="px-3 py-3 text-gray-600 whitespace-nowrap">
                        {l.status === "UNDONE" ? `${l.undoneByName ?? "—"} (deshizo)` : l.status === "POSTED" ? l.postedByName : l.createdByName}
                        {(l.undoneAt ?? l.postedAt) && <span className="block text-xs text-gray-400">{moment((l.undoneAt ?? l.postedAt)!)}</span>}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" disabled={busy} aria-label={l.status === "DRAFT" ? undefined : `Ver carga ${l.id}`} title={l.status === "DRAFT" ? undefined : "Ver"} onClick={() => openLoad(l.id)}>{l.status === "DRAFT" ? <><Pencil className="h-4 w-4 mr-1" /> Continuar</> : <Eye className="h-4 w-4" />}</Button>
                          {l.status === "DRAFT" && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Eliminar borrador ${l.id}`} onClick={() => removeDraft(l)} className="text-red-600"><Trash2 className="h-4 w-4" /></Button>}
                          {l.status === "POSTED" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setUndoing(l)} className="text-red-600"><Undo2 className="h-4 w-4 mr-1" /> Deshacer</Button>}
                          {l.status === "UNDONE" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(async () => setOpen((await apiJson(`/${l.id}/duplicate`, { method: "POST" })).data))}><RotateCcw className="h-4 w-4 mr-1" /> Volver a cargar</Button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && <tr><td colSpan={8} className="py-12 text-center text-gray-400">{loading ? "Cargando..." : loads.length ? "Ninguna carga coincide" : "Aún no has cargado saldos iniciales"}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {importing && (
        <ForeignImport sections={sections} cutoffDate={cutoff} existing={{}} onClose={() => setImporting(false)}
          onAdd={async (key, rows, _replace, fileName) => {
            await create({ [key]: rows }, fileName)
            setImporting(false)
            toast.success("Borrador creado. Puedes traer más archivos a este mismo borrador.")
          }} />
      )}

      <Dialog open={!!undoing} onOpenChange={(o) => { if (!o && !busy) setUndoing(null) }}>
        <DialogContent className="bg-white sm:max-w-md rounded-2xl">
          <DialogTitle>Deshacer la carga N.° {undoing?.id}</DialogTitle>
          <DialogDescription>
            Se retiran las facturas por cobrar y por pagar, las existencias, los productos y terceros que creó esta carga, y su comprobante contable. Si ya recibiste pagos o vendiste de esos productos, el programa no lo permite y te dice por qué.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setUndoing(null)}>Cancelar</Button>
            <Button disabled={busy} onClick={() => undoing && undo(undoing)} className="bg-red-600 hover:bg-red-700 text-white">{busy ? "Deshaciendo..." : "Deshacer carga"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
