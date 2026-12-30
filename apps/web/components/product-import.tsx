"use client"

// Importar artículos al Catálogo desde Excel o CSV: elegir archivo, revisar qué
// se crea y qué cambia, y confirmar. El servidor vuelve a leer el archivo al
// guardar; aquí no se arma ningún dato.

import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { Download, FileUp, History, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { errorText } from "@/components/opening-balances"
import { api, apiJson } from "@/lib/api-client"
import { useCan } from "@/lib/access"

type Mapping = Record<string, number>
type Layout = {
  sheets: string[]; sheet: number; headerRow: number; mapping: Mapping
  fields: { key: string; label: string; required: boolean }[]
  columns: { index: number; label: string; sample: string }[]
}
type Value = string | number | boolean | null
type Item = {
  line: number; sku: string; name: string; action: "create" | "update" | "same" | "error"
  errors: string[]; notes: string[]; data?: Record<string, Value>
  changes?: { label: string; from: Value; to: Value }[]
}
type Review = { layout: Layout; items: Item[]; needs?: string }
type ImportRecord = {
  id: number; fileName: string | null; createdCount: number; updatedCount: number
  createdByName: string | null; createdAt: string; undoneAt: string | null; undoneByName: string | null
}

const FIELD = "w-full h-10 px-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-900"
const ROWS_SHOWN = 100
const LABEL = { create: "Nuevo", update: "Cambia", same: "Igual", error: "Con error" }
const COLOR = { create: "text-emerald-700", update: "text-blue-700", same: "text-gray-500", error: "text-red-600" }
const TYPES: Record<string, string> = { PRODUCT: "Producto", SERVICE: "Servicio", RAW_MATERIAL: "Materia prima", FINISHED_PRODUCT: "Producto terminado", KIT: "Kit" }
const show = (v: Value) => (v === null || v === "" ? "vacío" : typeof v === "boolean" ? (v ? "Sí" : "No") : typeof v === "number" ? v.toLocaleString("es-CO", { maximumFractionDigits: 2 }) : v)
const date = (iso: string) => new Date(iso).toLocaleString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })

export function ProductImport({ onDone }: { onDone: () => void }) {
  const can = useCan()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [filter, setFilter] = useState<Item["action"] | "all">("all")
  const [updateExisting, setUpdateExisting] = useState(false)
  const [history, setHistory] = useState<ImportRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const loadHistory = () => apiJson("product-imports").then((res) => setHistory(res.data)).catch((err) => setError(errorText(err)))

  useEffect(() => {
    if (!open) return
    setFile(null); setReview(null); setError(""); setUpdateExisting(false); setFilter("all")
    loadHistory()
  }, [open])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError("")
    try {
      await fn()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const form = (target: File, options: object) => {
    const body = new FormData()
    body.append("file", target)
    body.append("options", JSON.stringify(options))
    return body
  }

  const check = (target: File, layout?: Partial<Layout>) => run(async () => {
    const options = layout ? { sheet: layout.sheet, headerRow: layout.headerRow, mapping: layout.mapping } : {}
    const res = await apiJson("product-imports/review", { method: "POST", body: form(target, options) })
    setFile(target)
    setReview(res.data)
    setFilter("all")
  })

  const template = () => run(async () => {
    const res = await api("product-imports/template")
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement("a")
    a.href = url
    a.download = "plantilla_articulos.xlsx"
    a.click()
    URL.revokeObjectURL(url)
  })

  const items = review?.items ?? []
  const count = (action: Item["action"]) => items.filter((i) => i.action === action).length
  const creates = count("create")
  const updates = count("update")
  const total = creates + (updateExisting ? updates : 0)

  const confirm = () => run(async () => {
    const { sheet, headerRow, mapping } = review!.layout
    const res = await apiJson("product-imports", {
      method: "POST",
      body: form(file!, { sheet, headerRow, mapping, updateExisting, expected: { create: creates, update: updates } }),
    })
    toast.success(`Listo: ${res.data.createdCount} creados y ${res.data.updatedCount} actualizados`)
    setOpen(false)
    onDone()
  })

  const undo = (record: ImportRecord) => {
    if (!window.confirm(`¿Deshacer la importación de ${record.fileName}? Se borran los artículos que creó (${record.createdCount}) y los que cambió (${record.updatedCount}) vuelven a sus datos anteriores.`)) return
    run(async () => {
      await apiJson(`product-imports/${record.id}/undo`, { method: "POST" })
      toast.success("Importación deshecha")
      await loadHistory()
      onDone()
    })
  }

  const setLayout = (changes: Partial<Layout>) => check(file!, { ...review!.layout, ...changes })
  const setColumn = (key: string, value: string) => {
    const mapping = { ...review!.layout.mapping }
    if (value === "") delete mapping[key]
    else mapping[key] = Number(value)
    setLayout({ mapping })
  }

  const shown = items.filter((i) => filter === "all" || i.action === filter)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 px-4 py-2.5 rounded-xl font-semibold text-sm"
      >
        <FileUp className="h-4 w-4" /> Importar
      </button>

      <Dialog open={open} onOpenChange={(value) => !busy && setOpen(value)}>
        <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-5xl max-h-[calc(100vh-2rem)] overflow-hidden p-0 gap-0 flex flex-col">
          <div className="px-5 py-4 pr-12 border-b border-gray-100">
            <DialogTitle className="text-lg font-bold text-gray-900">Importar artículos</DialogTitle>
            <DialogDescription className="text-sm text-gray-500">
              {review ? `${file?.name}: nada se guarda hasta que confirmes.` : "Desde la plantilla o desde la lista de tu proveedor, en Excel (.xlsx) o CSV."}
            </DialogDescription>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
            {error && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
            <input
              ref={input} type="file" accept=".xlsx,.csv,.txt,.xls" className="hidden" aria-label="Archivo de artículos"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) check(f) }}
            />

            {!review && (
              <>
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button onClick={() => input.current?.click()} disabled={busy} className="bg-blue-700 hover:bg-blue-800 text-white">
                    <FileUp className="h-4 w-4 mr-2" /> {busy ? "Leyendo..." : "Elegir archivo"}
                  </Button>
                  <Button variant="outline" onClick={template} disabled={busy}>
                    <Download className="h-4 w-4 mr-2" /> Descargar plantilla
                  </Button>
                </div>
                <p className="text-sm text-gray-600">
                  Cada artículo se reconoce por su SKU. Los nuevos necesitan SKU, nombre y precio de venta. Si vienes de otro programa
                  y también traes cuentas y cartera, usa Saldos Iniciales.
                </p>

                <section className="space-y-2">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900"><History className="h-4 w-4 text-gray-400" /> Importaciones anteriores</h3>
                  {history.length === 0 && <p className="text-sm text-gray-500">Todavía no hay ninguna.</p>}
                  <ul className="divide-y divide-gray-100">
                    {history.map((h) => (
                      <li key={h.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-800 break-words">{h.fileName}</p>
                          <p className="text-gray-500">
                            {date(h.createdAt)}, {h.createdByName}. {h.createdCount} creados, {h.updatedCount} actualizados.
                            {h.undoneAt && ` Deshecha el ${date(h.undoneAt)} por ${h.undoneByName}.`}
                          </p>
                        </div>
                        {!h.undoneAt && (
                          <Button variant="outline" size="sm" onClick={() => undo(h)} disabled={busy} className="shrink-0 self-start">
                            <Undo2 className="h-4 w-4 mr-1.5" /> Deshacer
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}

            {review && (
              <>
                <details open={Boolean(review.needs)} className="border border-gray-200 rounded-xl">
                  <summary className="px-4 py-3 text-sm font-semibold text-gray-800 cursor-pointer">Columnas del archivo</summary>
                  <fieldset disabled={busy} className="min-w-0 px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {review.layout.sheets.length > 1 && (
                      <label className="text-xs font-semibold text-gray-600">Hoja
                        <select value={review.layout.sheet} onChange={(e) => check(file!, { sheet: Number(e.target.value) })} className={FIELD}>
                          {review.layout.sheets.map((name, i) => <option key={i} value={i}>{name}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="text-xs font-semibold text-gray-600">Fila de los títulos
                      <input
                        key={review.layout.headerRow} type="number" min={1} defaultValue={review.layout.headerRow} className={FIELD}
                        onBlur={(e) => { const n = Number(e.target.value); if (n >= 1 && n !== review.layout.headerRow) check(file!, { sheet: review.layout.sheet, headerRow: n }) }}
                      />
                    </label>
                    {review.layout.fields.map((f) => (
                      <label key={f.key} className="text-xs font-semibold text-gray-600">{f.label}{f.required && " *"}
                        <select value={review.layout.mapping[f.key] ?? ""} onChange={(e) => setColumn(f.key, e.target.value)} className={FIELD}>
                          <option value="">No viene</option>
                          {review.layout.columns.map((c) => <option key={c.index} value={c.index}>{c.label}{c.sample && ` (ej.: ${c.sample})`}</option>)}
                        </select>
                      </label>
                    ))}
                  </fieldset>
                </details>

                {review.needs && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{review.needs}</p>}

                {items.length > 0 && (
                  <>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar filas">
                      {(["all", "create", "update", "same", "error"] as const).map((key) => (
                        <button
                          key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
                          className={`px-3 h-9 rounded-lg border text-sm font-semibold ${filter === key ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-700 border-gray-200"}`}
                        >
                          {key === "all" ? "Todas" : LABEL[key]} ({key === "all" ? items.length : count(key)})
                        </button>
                      ))}
                    </div>

                    {updates > 0 && can("product.update") && (
                      <label className="flex items-start gap-2 text-sm text-gray-800">
                        <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} className="mt-0.5 h-4 w-4" />
                        <span>Actualizar también los artículos que ya existen ({updates}), con los cambios que ves abajo. Las celdas vacías no borran nada.</span>
                      </label>
                    )}

                    <div className="overflow-x-auto border border-gray-100 rounded-xl">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-left text-xs text-gray-600">
                          <tr>{["Fila", "SKU", "Artículo", "Resultado", "Detalle"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {shown.slice(0, ROWS_SHOWN).map((i) => (
                            <tr key={i.line} className="align-top">
                              <td className="px-3 py-2 text-gray-500">{i.line}</td>
                              <td className="px-3 py-2 whitespace-nowrap text-gray-800">{i.sku}</td>
                              <td className="px-3 py-2 text-gray-800 min-w-40">{i.name}</td>
                              <td className={`px-3 py-2 whitespace-nowrap font-semibold ${COLOR[i.action]}`}>{LABEL[i.action]}</td>
                              <td className="px-3 py-2 text-gray-600 min-w-64">
                                {i.errors.map((e) => <p key={e} className="text-red-600">{e}</p>)}
                                {i.action === "create" && i.data && <p>Precio {show(i.data.price)}, costo {show(i.data.cost)}, existencia {show(i.data.stock)}</p>}
                                {i.changes?.map((c) => <p key={c.label}>{c.label}: {show(c.label === "Tipo" ? TYPES[String(c.from)] : c.from)} → {show(c.label === "Tipo" ? TYPES[String(c.to)] : c.to)}</p>)}
                                {i.notes.map((n) => <p key={n} className="text-amber-700">{n}</p>)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {shown.length > ROWS_SHOWN && <p className="text-sm text-gray-500">Se muestran {ROWS_SHOWN} de {shown.length}. Usa los filtros para ver las que tienen error.</p>}
                  </>
                )}
              </>
            )}
          </div>

          {review && (
            <div className="px-5 py-4 border-t border-gray-100 flex flex-col-reverse sm:flex-row sm:justify-end sm:items-center gap-3">
              {count("error") > 0 && <p className="text-sm text-red-600 sm:mr-auto">Filas con error que no se importan: {count("error")}.</p>}
              <Button variant="outline" onClick={() => setReview(null)} disabled={busy}>Elegir otro archivo</Button>
              <Button onClick={confirm} disabled={busy || total === 0} className="bg-blue-700 hover:bg-blue-800 text-white">
                {busy ? "Procesando..." : `Importar ${total} ${total === 1 ? "artículo" : "artículos"}`}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
