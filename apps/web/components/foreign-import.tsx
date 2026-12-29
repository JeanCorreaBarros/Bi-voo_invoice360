"use client"

// Traer saldos desde el reporte de otro programa. El servidor propone qué trae
// el archivo y qué es cada columna; la persona lo corrige viendo el resultado.
// Las relaciones aceptadas se recuerdan en este navegador para el mismo reporte.

import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, FileUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { apiJson, errorText, money, type Column, type Row, type Section } from "@/components/opening-balances"

type Mapping = Record<string, number | string>
type FileColumn = { index: number; label: string; samples: string[] }
type Sheet = { name: string; headerRow: number; rowCount: number; section: string | null; columns: FileColumn[]; mappings: Record<string, Mapping> }
type Analysis = { fileName: string; sheets: Sheet[]; fields: Record<string, Column[]> }
type Options = { sign: "auto" | "signed" | "natural"; group6: boolean; decimal: "auto" | "," | "." }
type Result = {
  rows: Row[]; total: number | { debit: number; credit: number } | null; notes: string[]; sign?: "signed" | "natural" | null
  skipped: { line: number; reason: string; text: string }[]; skippedCount: number
}
type Memory = { section: string; mapping: Record<string, string>; options: Options }

const DEFAULTS: Options = { sign: "auto", group6: true, decimal: "auto" }
const CUTOFF = "@corte"
const MEMORY_KEY = "bi360-importar-saldos"
const FIELD = "w-full h-10 px-2 rounded-lg border border-gray-200 bg-white text-sm text-gray-900"

const REPORTS = [
  ["Cuentas contables", "Balance de prueba por tercero (o general) a la fecha de corte"],
  ["Por cobrar y por pagar", "Cartera de clientes y de proveedores, detallada factura por factura"],
  ["Inventario", "Existencias valorizadas: código, cantidad y costo"],
]

function cell(column: Column, value: string | number | undefined) {
  if (typeof value === "number") return value.toLocaleString("es-CO", { maximumFractionDigits: 2 })
  return column.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") ? value!.split("-").reverse().join("/") : value
}

const signature = (sheet: Sheet) => sheet.columns.map((c) => c.label.toLowerCase()).join("|")

function readMemory(): Record<string, Memory> {
  try { return JSON.parse(localStorage.getItem(MEMORY_KEY) ?? "{}") } catch { return {} }
}

function remember(sheet: Sheet, section: string, mapping: Mapping, options: Options) {
  // Se guarda el título de la columna, no su posición. Solo las 30 más recientes.
  const byLabel = Object.fromEntries(Object.entries(mapping).map(([k, v]) => [k, v === CUTOFF ? CUTOFF : `${v}:${sheet.columns[Number(v)]?.label}`]))
  const { [signature(sheet)]: _old, ...rest } = readMemory()
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-29), [signature(sheet), { section, mapping: byLabel, options }]])))
  } catch { /* sin espacio o bloqueado: solo se pierde el recuerdo */ }
}

export function ForeignImport({ sections, cutoffDate, existing, onAdd, onClose }: {
  sections: Section[]; cutoffDate: string; existing: Record<string, Row[]>
  onAdd: (section: string, rows: Row[], replace: boolean, fileName: string) => Promise<void>; onClose: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [sheetIndex, setSheetIndex] = useState(0)
  const [section, setSection] = useState("")
  const [mapping, setMapping] = useState<Mapping>({})
  const [options, setOptions] = useState<Options>(DEFAULTS)
  const [remembered, setRemembered] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [converting, setConverting] = useState(false)
  const [replace, setReplace] = useState(true)
  const fileRef = useRef<HTMLInputElement>(null)

  const sheet = analysis?.sheets[sheetIndex]
  const fields = analysis?.fields[section] ?? []

  const chooseSheet = (data: Analysis, index: number, keepSection?: string) => {
    const target = data.sheets[index]
    const saved = readMemory()[signature(target)]
    const known = !keepSection && saved && data.fields[saved.section] ? saved : null
    const key = known?.section ?? keepSection ?? target.section ?? ""
    setSheetIndex(index)
    setSection(key)
    setMapping(known
      ? Object.fromEntries(Object.entries(known.mapping).map(([k, v]) => [k, v === CUTOFF ? CUTOFF : Number(v.split(":")[0])]))
      : target.mappings[key] ?? {})
    setOptions(known ? { ...DEFAULTS, ...known.options } : DEFAULTS)
    setRemembered(Boolean(known))
    setResult(null)
  }

  const analyze = async (target: File, forced?: { sheet: number; headerRow: number }) => {
    setBusy(true)
    setError(null)
    try {
      const body = new FormData()
      if (forced) { body.append("sheet", String(forced.sheet)); body.append("headerRow", String(forced.headerRow)) }
      body.append("file", target)
      const { data } = await apiJson("/foreign/analyze", { method: "POST", body })
      setFile(target)
      setAnalysis(data)
      // Se empieza por la hoja que más se parece a un reporte conocido.
      const first = data.sheets.findIndex((s: Sheet) => s.section)
      chooseSheet(data, forced?.sheet ?? Math.max(0, first), forced ? section || undefined : undefined)
    } catch (err) {
      setError(errorText(err))
      if (!forced) { setFile(null); setAnalysis(null) }
    } finally {
      setBusy(false)
    }
  }

  // El resultado se vuelve a calcular con cada cambio; una respuesta vieja se descarta.
  useEffect(() => {
    if (!file || !sheet || !section) { setResult(null); return }
    let current = true
    setConverting(true)
    const timer = setTimeout(async () => {
      try {
        const body = new FormData()
        body.append("options", JSON.stringify({ sheet: sheetIndex, headerRow: sheet.headerRow, section, mapping, options, cutoffDate }))
        body.append("file", file)
        const { data } = await apiJson("/foreign/convert", { method: "POST", body })
        if (current) { setResult(data); setError(null) }
      } catch (err) {
        if (current) { setResult(null); setError(errorText(err)) }
      } finally {
        if (current) setConverting(false)
      }
    }, 350)
    return () => { current = false; clearTimeout(timer) }
  }, [file, sheet, sheetIndex, section, mapping, options, cutoffDate])

  const columns = useMemo(
    () => sections.find((s) => s.key === section)?.columns.filter((c) => result?.rows.some((r) => r[c.key] !== undefined)) ?? [],
    [sections, section, result],
  )

  const add = async () => {
    if (!result || !sheet || !analysis) return
    setBusy(true)
    try {
      remember(sheet, section, mapping, options)
      await onAdd(section, result.rows, replace, analysis.fileName)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const already = existing[section]?.length ?? 0
  const balance = section === "accounts" && Number.isInteger(mapping.balance)

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="bg-white sm:max-w-5xl max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl">
        <DialogTitle>Traer de otro programa</DialogTitle>
        <DialogDescription>
          Sube el reporte tal como lo exporta tu programa anterior. Tú confirmas qué es cada columna antes de agregarlo al borrador.
        </DialogDescription>

        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" aria-label="Reporte de otro programa"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) analyze(f) }} />

        {!sheet ? (
          <div className="space-y-4">
            <ul className="text-sm text-gray-600 space-y-1.5">
              {REPORTS.map(([name, report]) => <li key={name}><b className="text-gray-900">{name}:</b> {report}.</li>)}
            </ul>
            <p className="text-sm text-gray-500">Un archivo por reporte, en Excel (.xlsx) o CSV. En Siigo el balance está en Reportes → Contables → Balances, y en World Office en Contabilidad → Informes.</p>
            <Button disabled={busy} onClick={() => fileRef.current?.click()} className="h-11 rounded-xl bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)] text-white">
              <FileUp className="h-4 w-4 mr-2" /> {busy ? "Leyendo..." : "Elegir archivo"}
            </Button>
          </div>
        ) : (
          <div className="space-y-5 min-w-0">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold text-gray-900 break-all">{analysis!.fileName}</span>
              <span className="text-gray-500">{sheet.rowCount} filas</span>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>Cambiar archivo</Button>
              {remembered && <span className="text-emerald-700">Usé las columnas que confirmaste la última vez</span>}
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              {analysis!.sheets.length > 1 && (
                <label className="text-xs font-semibold text-gray-500">Hoja
                  <select value={sheetIndex} onChange={(e) => chooseSheet(analysis!, Number(e.target.value))} className={`${FIELD} mt-1`}>
                    {analysis!.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
                  </select>
                </label>
              )}
              <label className="text-xs font-semibold text-gray-500">¿Qué trae este archivo?
                <select value={section} onChange={(e) => { setSection(e.target.value); setMapping(sheet.mappings[e.target.value] ?? {}); setRemembered(false) }} className={`${FIELD} mt-1`}>
                  <option value="">Elige una opción</option>
                  {sections.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-gray-500">Fila donde están los títulos
                <Input key={`${sheetIndex}-${sheet.headerRow}`} type="number" min="1" defaultValue={sheet.headerRow} disabled={busy} className="h-10 mt-1 rounded-lg text-gray-900"
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }}
                  onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n !== sheet.headerRow) analyze(file!, { sheet: sheetIndex, headerRow: n }) }} />
              </label>
            </div>

            {section && (
              <fieldset className="min-w-0 border border-gray-100 rounded-xl p-3">
                <legend className="px-1 text-sm font-semibold text-gray-700">¿Qué columna es cada dato?</legend>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {fields.map((f) => {
                    const value = mapping[f.key]
                    const column = typeof value === "number" ? sheet.columns[value] : undefined
                    return (
                      <label key={f.key} className="text-xs font-semibold text-gray-500 min-w-0">{f.label}{f.required && <span className="text-red-500"> *</span>}
                        <select value={value ?? ""} className={`${FIELD} mt-1 ${f.required && value === undefined ? "border-red-300" : ""}`}
                          onChange={(e) => {
                            const { [f.key]: _removed, ...rest } = mapping
                            setMapping(e.target.value === "" ? rest : { ...rest, [f.key]: e.target.value === CUTOFF ? CUTOFF : Number(e.target.value) })
                          }}>
                          <option value="">No está en el archivo</option>
                          {f.key === "date" && <option value={CUTOFF}>Usar la fecha de corte</option>}
                          {sheet.columns.map((c) => <option key={c.index} value={c.index}>{c.label}</option>)}
                        </select>
                        <span className="block font-normal text-gray-400 truncate h-4">{column?.samples.join(" · ")}</span>
                      </label>
                    )
                  })}
                </div>
                <div className="flex flex-wrap gap-4 mt-3 pt-3 border-t border-gray-100 text-xs font-semibold text-gray-500">
                  <label>Decimales
                    <select value={options.decimal} onChange={(e) => setOptions({ ...options, decimal: e.target.value as Options["decimal"] })} className={`${FIELD} mt-1`}>
                      <option value="auto">Detectar</option><option value=",">Con coma: 1.250,50</option><option value=".">Con punto: 1,250.50</option>
                    </select>
                  </label>
                  {balance && (
                    <label>Los saldos crédito vienen
                      <select value={options.sign} onChange={(e) => setOptions({ ...options, sign: e.target.value as Options["sign"] })} className={`${FIELD} mt-1`}>
                        <option value="auto">Detectar{result?.sign ? ` (${result.sign === "signed" ? "en negativo" : "en positivo"})` : ""}</option>
                        <option value="signed">En negativo</option><option value="natural">En positivo</option>
                      </select>
                    </label>
                  )}
                  {section === "accounts" && (
                    <label className="flex items-center gap-2 self-end h-10 font-normal text-sm text-gray-700">
                      <input type="checkbox" checked={options.group6} onChange={(e) => setOptions({ ...options, group6: e.target.checked })} className="h-4 w-4" /> Unir auxiliares en cuentas de 6 cifras
                    </label>
                  )}
                </div>
              </fieldset>
            )}

            {result && (
              <div className={`space-y-3 ${converting ? "opacity-60" : ""}`} aria-busy={converting}>
                <p className="text-sm text-gray-700 tabular-nums">
                  <b className="text-gray-900">{result.rows.length} fila(s) para traer</b>
                  {typeof result.total === "number" && <> · Total <b className="text-gray-900">{money(result.total)}</b></>}
                  {result.total && typeof result.total === "object" && (
                    <> · Débitos <b>{money(result.total.debit)}</b> · Créditos <b>{money(result.total.credit)}</b> · {result.total.debit === result.total.credit
                      ? <b className="text-emerald-700">Cuadrado</b> : <b className="text-red-700">Diferencia {money(Math.abs(result.total.debit - result.total.credit))}</b>}</>
                  )}
                </p>
                {result.notes.length > 0 && (
                  <ul className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 space-y-1">
                    {result.notes.map((n, i) => <li key={i} className="flex gap-2"><AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />{n}</li>)}
                  </ul>
                )}
                {result.rows.length > 0 && (
                  <div className="border border-gray-200 rounded-xl overflow-auto max-h-72">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-gray-50 text-xs text-gray-500">
                        <tr>{columns.map((c) => <th key={c.key} className="px-3 py-2 text-left font-semibold whitespace-nowrap">{c.label}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {result.rows.slice(0, 20).map((r, i) => (
                          <tr key={i}>{columns.map((c) => {
                            const v = r[c.key]
                            return <td key={c.key} className="px-3 py-1.5 whitespace-nowrap max-w-64 truncate">{cell(c, v)}</td>
                          })}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {result.rows.length > 20 && <p className="text-xs text-gray-500">Se muestran las primeras 20.</p>}
                {result.skippedCount > 0 && (
                  <details className="text-sm text-gray-600">
                    <summary className="cursor-pointer">{result.skippedCount} fila(s) del archivo no se traen: ver por qué</summary>
                    <ul className="mt-2 max-h-48 overflow-y-auto border border-gray-100 rounded-xl divide-y divide-gray-100">
                      {result.skipped.map((s) => <li key={s.line} className="px-3 py-1.5"><b>Fila {s.line}:</b> {s.reason}. <span className="text-gray-400">{s.text}</span></li>)}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

        {sheet && (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-gray-100">
            {already > 0 && (
              <select aria-label="Qué hacer con las filas que ya están" value={replace ? "1" : ""} onChange={(e) => setReplace(Boolean(e.target.value))} className="h-10 px-2 rounded-lg border border-gray-200 bg-white text-sm mr-auto">
                <option value="1">Reemplazar las {already} fila(s) que ya hay</option>
                <option value="">Sumarlas a las {already} fila(s) que ya hay</option>
              </select>
            )}
            <Button variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>
            <Button disabled={busy || converting || !result?.rows.length} onClick={add} className="bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)] text-white">
              {busy ? "Agregando..." : "Agregar al borrador"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
