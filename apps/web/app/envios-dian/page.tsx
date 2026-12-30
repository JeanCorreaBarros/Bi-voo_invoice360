"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import toast, { Toaster } from "react-hot-toast"
import { DashboardHeader } from "@/components/dashboard-header"
import { DianBadge, DianStatus, downloadXml, type DianDoc } from "@/components/dian-status"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { errorText } from "@/components/opening-balances"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { pesos } from "@/lib/sales-documents"

type Pending = { kind: string; id: number; number: string; customer: string; total: number; createdAt: string; about?: string; ticket?: boolean; last: Pick<DianDoc, "status" | "message" | "errors"> | null }
type Outbox = { mode: string; environment: string; supportEnvironment: string; posEnvironment: string; certificate: { daysLeft: number } | null; pending: Pending[]; morePending: number; documents: (DianDoc & { user: string | null })[] }

const KIND: Record<string, string> = { INVOICE: "Factura", CREDIT_NOTE: "Nota crédito", DEBIT_NOTE: "Nota débito", SUPPORT_DOCUMENT: "Documento soporte", SUPPORT_ADJUSTMENT: "Nota de ajuste", POS_TICKET: "Tiquete POS", POS_CREDIT: "Nota de ajuste", POS_DEBIT: "Nota de ajuste" }
const nameOf = (p: Pending) => (!p.ticket ? KIND[p.kind] : p.kind === "INVOICE" ? "Tiquete POS" : "Nota de ajuste")
const PATH: Record<string, string> = {
  INVOICE: "dian/invoices", CREDIT_NOTE: "dian/notes/credito", DEBIT_NOTE: "dian/notes/debito", SUPPORT_DOCUMENT: "support-documents", SUPPORT_ADJUSTMENT: "support-documents/adjustments",
}
const isNote = (p: { kind: string }) => p.kind !== "INVOICE" && p.kind !== "SUPPORT_DOCUMENT"
const CARD = "bg-white rounded-2xl border border-gray-200"
const keyOf = (p: Pending) => `${p.kind}-${p.id}`
const moment = (iso: string) => new Date(iso).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" })

export default function DianOutboxPage() {
  const can = useCan()
  const [data, setData] = useState<Outbox | null>(null)
  const [error, setError] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState("")
  const stop = useRef(false)

  const load = useCallback(async () => {
    try { setData((await apiJson("dian/outbox")).data); setError("") } catch (e) { setError(errorText(e)) }
  }, [])
  useEffect(() => { load(); return () => { stop.current = true } }, [load])

  const allowed = (p: Pending) => can(p.kind === "INVOICE" ? "invoice.update" : "document.manage")
  const rows = data?.pending.filter(allowed) ?? []
  const chosen = rows.filter((p) => selected.has(keyOf(p)))

  // De a uno y en orden: primero facturas y documentos soporte, luego sus notas.
  const send = async () => {
    const queue = [...chosen].sort((a, b) => Number(isNote(a)) - Number(isNote(b)) || a.id - b.id)
    const count = { ACCEPTED: 0, REJECTED: 0, PENDING: 0 } as Record<string, number>
    let failed = ""
    stop.current = false
    for (const [i, p] of queue.entries()) {
      if (stop.current) break
      setProgress(`Enviando ${i + 1} de ${queue.length}...`)
      try {
        const { data: sent } = await apiJson(`${PATH[p.kind]}/${p.id}/send`, { method: "POST" })
        count[sent.status]++
        if (sent.status === "PENDING") break // la DIAN no responde: no insistir con las demás
      } catch (e) {
        failed = `${p.number}: ${errorText(e)}`
        // Un documento soporte que pide confirmar la fecha no detiene a los demás.
        if (!(e as { body?: { late?: boolean } }).body?.late) break
      }
    }
    setProgress("")
    setSelected(new Set())
    if (count.ACCEPTED) toast.success(`${count.ACCEPTED} ${count.ACCEPTED === 1 ? "aceptado" : "aceptados"} por la DIAN`)
    if (count.REJECTED) toast.error(`${count.REJECTED} ${count.REJECTED === 1 ? "rechazado" : "rechazados"}: mira los motivos`)
    if (count.PENDING) toast.error("La DIAN no contestó. Intenta de nuevo en unos minutos")
    if (failed) toast.error(failed, { duration: 9000 })
    load()
  }
  const toggle = (key: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n })
  const ready = data?.mode === "OWN_SOFTWARE" && (data.environment === "PRODUCTION" || data.supportEnvironment === "PRODUCTION" || data.posEnvironment === "PRODUCTION")

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Toaster position="top-right" />
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-28 lg:pb-8">
        <div className="max-w-5xl mx-auto space-y-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Envíos a la DIAN</h1>
            <p className="text-sm text-gray-600">Facturas, tiquetes, documentos soporte y notas por enviar, y lo que respondió la DIAN.{data?.posEnvironment === "PRODUCTION" && " Los tiquetes salen solos al vender; si uno falla, Bi360 lo intenta de nuevo cada pocos minutos."}</p>
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {!data && !error && <p className="text-sm text-gray-500">Cargando...</p>}
          {data && !ready && (
            <div className={`${CARD} p-5 text-sm text-gray-700`}>
              <p>{data.mode === "OWN_SOFTWARE" ? "Todavía estás en pruebas: desde aquí saldrán tus facturas cuando pases a producción." : "Tu empresa no envía facturas a la DIAN desde Bi360."}</p>
              {can("company.manage")
                ? <Link href="/configuracion#dian" className="mt-2 inline-block font-semibold text-[hsl(209,79%,35%)] hover:underline">Ir a Factura electrónica</Link>
                : <p className="mt-1">Lo configura el administrador de tu empresa.</p>}
            </div>
          )}
          {data && ready && (
            <>
              {data.certificate && data.certificate.daysLeft <= 30 && (
                <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  {data.certificate.daysLeft < 0 ? "El certificado digital está vencido: no se puede enviar hasta subir uno nuevo." : `El certificado digital se vence en ${data.certificate.daysLeft} días.`}
                </p>
              )}
              <section className={CARD}>
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100">
                  <h2 className="font-bold text-gray-900">Por enviar ({rows.length + data.morePending})</h2>
                  {rows.length > 0 && (
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2 text-sm text-gray-700">
                        <input type="checkbox" className="h-4 w-4" disabled={!!progress} checked={chosen.length === rows.length} onChange={(e) => setSelected(new Set(e.target.checked ? rows.map(keyOf) : []))} /> Todas
                      </label>
                      <Button onClick={send} disabled={!chosen.length || !!progress} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">
                        {progress || (chosen.length ? `Enviar ${chosen.length}` : "Enviar")}
                      </Button>
                    </div>
                  )}
                </div>
                {rows.length === 0 && <p className="p-5 text-sm text-gray-500">No hay nada pendiente por enviar.</p>}
                <ul className="divide-y divide-gray-100">
                  {rows.map((p) => (
                    <li key={keyOf(p)}>
                      <label className="flex items-start gap-3 p-4 cursor-pointer">
                        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" disabled={!!progress} checked={selected.has(keyOf(p))} onChange={() => toggle(keyOf(p))} />
                        <span className="min-w-0 flex-1 text-sm">
                          <span className="flex flex-wrap justify-between gap-x-4"><b className="text-gray-900">{nameOf(p)} {p.number}</b><b className="text-gray-900">{pesos(p.total)}</b></span>
                          <span className="block text-gray-600 break-words">{p.customer}{p.about && ` · de ${p.kind === "SUPPORT_ADJUSTMENT" || p.ticket ? "" : "la "}${p.about}`} · {moment(p.createdAt)}</span>
                          {p.last && <span className="mt-1 block"><DianStatus doc={p.last} /></span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {data.morePending > 0 && <p className="p-4 text-sm text-gray-600">Hay {data.morePending} más antiguas. Aparecen a medida que envías estas.</p>}
              </section>
            </>
          )}
          {data && data.documents.length > 0 && (
            <section className={CARD}>
              <h2 className="font-bold text-gray-900 p-4 border-b border-gray-100">Últimos envíos</h2>
              <ul className="divide-y divide-gray-100">
                {data.documents.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 text-sm">
                    <div className="min-w-0 flex-1 basis-60">
                      <p className="text-gray-900"><b>{KIND[d.kind]} {d.number}</b> · {pesos(d.total)}</p>
                      <p className="text-gray-600 break-words">{moment(d.createdAt)}{d.user && ` · ${d.user}`}{d.emailedTo && ` · enviada a ${d.emailedTo}`}</p>
                    </div>
                    <DianBadge status={d.status} />
                    {d.status === "ACCEPTED" && <Button size="sm" variant="outline" onClick={() => downloadXml(d.id, d.number)}>XML</Button>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
      <MobileBottomNav />
    </div>
  )
}
