"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { FileSpreadsheet, FileText } from "lucide-react"
import { Field, Two, useLoad } from "@/components/payroll-parts"
import { CARD, Empty, ErrorBox, PageTitle, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { today } from "@/lib/dates"
import { errorText } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type Statement = { from: string; to: string; subtitle: string; columns: string[]; rows: { kind: "section" | "row" | "total"; code: string | null; label: string; values: number[] }[]; notes: string[]; difference: number }

/** Flujo de efectivo o cambios en el patrimonio: la misma tabla que sale en PDF y Excel. */
export function FinancialStatement({ report, title, about, file }: { report: string; title: string; about: string; file: string }) {
  const [from, setFrom] = useState(`${today().slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today())
  const [query, setQuery] = useState(`from=${from}&to=${to}`)
  // Mientras se escribe una fecha a mano pasa por valores a medias.
  useEffect(() => { const t = setTimeout(() => from && to && setQuery(`from=${from}&to=${to}`), 400); return () => clearTimeout(t) }, [from, to])
  const { data, error, loading } = useLoad<Statement>(`accounting/reports/${report}?${query}`)
  const [busy, setBusy] = useState(false)
  const download = async (kind: "pdf" | "excel") => {
    setBusy(true)
    try { await saveFile(`accounting/reports/${report}/export/${kind}?${query}`, `${file}.${kind === "pdf" ? "pdf" : "xlsx"}`) } catch (err) { toast.error(errorText(err)) } finally { setBusy(false) }
  }
  const wide = (data?.columns.length ?? 1) > 1

  return (
    <div className="max-w-5xl mx-auto space-y-5 min-w-0">
      <PageTitle title={title} about={about}>
        <Button variant="outline" disabled={busy || !data} onClick={() => download("pdf")}><FileText className="h-4 w-4 mr-2" />PDF</Button>
        <Button variant="outline" disabled={busy || !data} onClick={() => download("excel")}><FileSpreadsheet className="h-4 w-4 mr-2" />Excel</Button>
      </PageTitle>
      <div className="max-w-md"><Two>
        <Field label="Desde" type="date" value={from} max={to} onChange={setFrom} />
        <Field label="Hasta" type="date" value={to} min={from} onChange={setTo} />
      </Two></div>
      <ErrorBox>{error}</ErrorBox>
      {data && !error && data.difference !== 0 && <ErrorBox>No cuadra con el Balance General por {pesos(data.difference)}. Revisa si hay cuentas desactivadas con saldo o comprobantes que no cuadran.</ErrorBox>}
      {!data ? loading && <Empty>Cargando...</Empty> : !error && (
        <div className={`${CARD} overflow-hidden ${loading ? "opacity-60" : ""}`}>
          <p className="px-4 py-3 text-sm text-gray-600 border-b border-gray-100">{data.subtitle}</p>
          {wide && <div aria-hidden className="hidden md:grid grid-cols-[minmax(0,1fr)_repeat(4,8.5rem)] gap-3 px-4 py-2 text-xs font-semibold text-gray-600 border-b border-gray-100"><span>Cuenta</span>{data.columns.map((c) => <span key={c} className="text-right">{c}</span>)}</div>}
          <ul>
            {data.rows.map((r, i) => r.kind === "section" ? (
              <li key={i} className="px-4 pt-5 pb-1.5"><h2 className="text-sm font-bold text-gray-900">{r.label}</h2></li>
            ) : (
              <li key={i} className={`px-4 py-2.5 text-sm ${r.kind === "total" ? "font-bold text-gray-900 bg-gray-50 border-y border-gray-100" : "text-gray-700"} ${wide ? "md:grid md:grid-cols-[minmax(0,1fr)_repeat(4,8.5rem)] md:gap-3" : "flex justify-between gap-4"}`}>
                <span className="min-w-0 break-words">{r.code && <span className="text-gray-500 tabular-nums mr-2">{r.code}</span>}{r.label}</span>
                {r.values.map((v, c) => (
                  <span key={c} className={`tabular-nums ${wide ? "flex justify-between gap-3 md:block md:text-right" : "shrink-0 text-right"}`}>
                    {wide && <span className="md:sr-only font-normal text-gray-500">{data.columns[c]}</span>}{pesos(v)}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data?.notes.map((n) => <p key={n} className="text-sm text-gray-600">{n}</p>)}
    </div>
  )
}
