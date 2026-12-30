"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { ArrowLeft, Ban, Code, Download, Pencil, Send } from "lucide-react"
import { DianStatus, download, downloadXml } from "@/components/dian-status"
import { AdjustmentDialog } from "@/components/support-adjustment-dialog"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { pesos, units } from "@/lib/sales-documents"
import { PAYMENT_METHODS, REASONS, STATES, round2, stateOf, type Adjustment, type SupportDoc } from "@/lib/support-documents"

const CARD = "bg-white rounded-2xl border border-gray-200 p-4 sm:p-5"
const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"

export function SupportBadge({ doc }: { doc: SupportDoc }) {
  const [label, color] = STATES[stateOf(doc)]
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${color}`}>{label}</span>
}

export function SupportDocumentDetail({ id, canSend, onBack, onEdit }: { id: string; canSend: boolean; onBack: () => void; onEdit: (d: SupportDoc) => void }) {
  const can = useCan()
  const [doc, setDoc] = useState<SupportDoc | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const [adjusting, setAdjusting] = useState(false)
  const load = useCallback(async () => { try { setDoc((await apiJson(`support-documents/${id}`)).data) } catch (e) { setError(e instanceof Error ? e.message : "No se pudo abrir") } }, [id])
  useEffect(() => { load() }, [load])

  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>
  if (!doc) return <p className="py-16 text-center text-sm text-gray-600">Cargando...</p>

  const manage = can("document.manage")
  const open = doc.status === "DRAFT" && ["NOT_SENT", "REJECTED"].includes(doc.dianStatus)
  const last = doc.dianDocuments[0]
  const rows: [string, number][] = doc.withheld > 0 ? ([
    ["Retención en la fuente", round2((doc.subtotal * doc.retefuente) / 100)], ["ReteICA", round2((doc.subtotal * doc.reteica) / 100)], ["ReteIVA", round2((doc.tax * doc.reteiva) / 100)],
  ] as [string, number][]).filter(([, v]) => v > 0) : []

  const send = async (path: string, key: string, name: string, late = false): Promise<void> => {
    setBusy(key)
    try {
      const { data } = await apiJson(`support-documents/${path}/send`, { method: "POST", body: JSON.stringify({ late }) })
      if (data.status === "ACCEPTED") toast.success(`La DIAN aceptó ${name}`)
      else toast.error(data.status === "REJECTED" ? `La DIAN rechazó ${name}: mira los motivos` : "La DIAN no contestó. Consulta de nuevo en unos minutos")
    } catch (e) {
      const asks = (e as { body?: { late?: boolean } }).body?.late
      if (asks && window.confirm(`La compra es del ${formatDay(doc.date)} y la DIAN solo recibe las de los últimos días. ¿Enviarla con la fecha de hoy? En el documento queda escrita la fecha real de la compra.`)) return send(path, key, name, true)
      if (!asks) toast.error(e instanceof Error ? e.message : "No se pudo enviar", { duration: 9000 })
    } finally { setBusy(""); load() }
  }
  const act = async (path: string, question: string, done: string) => {
    if (!window.confirm(question)) return
    setBusy(path)
    try { setDoc((await apiJson(`support-documents/${path}`, { method: "PATCH" })).data); toast.success(done) }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo anular", { duration: 7000 }) }
    finally { setBusy("") }
  }
  const noteRow = (a: Adjustment) => {
    const sent = a.dianDocuments[0]
    const cancelled = a.status === "CANCELLED"
    return (
      <li key={a.id} className="py-3 space-y-2">
        <div className="flex flex-wrap justify-between gap-x-4 text-sm">
          <p className={`min-w-0 break-words text-gray-900 ${cancelled ? "line-through text-gray-500" : ""}`}><b>NAS{a.id}</b> · {REASONS.find(([c]) => c === a.reasonCode)?.[1]}: {a.reason}</p>
          <b className="tabular-nums">-{pesos(a.total)}</b>
        </div>
        <p className="text-xs text-gray-600">{formatDay(a.createdAt)}{cancelled && " · Anulada"}</p>
        {sent ? <DianStatus doc={sent} /> : !cancelled && <p className="text-sm text-amber-800">Falta enviarla a la DIAN.</p>}
        <div className="flex flex-wrap gap-2">
          {!cancelled && canSend && manage && sent?.status !== "ACCEPTED" && <Button size="sm" className={PRIMARY} disabled={!!busy} onClick={() => send(`adjustments/${a.id}`, `n${a.id}`, "la nota de ajuste")}>{busy === `n${a.id}` ? "Esperando..." : sent?.status === "PENDING" ? "Consultar" : "Enviar a la DIAN"}</Button>}
          <Button size="sm" variant="outline" onClick={() => download(`support-documents/adjustments/${a.id}/pdf`, `NAS${a.id}.pdf`)}><Download className="h-4 w-4" /> PDF</Button>
          {sent?.status === "ACCEPTED" && <Button size="sm" variant="outline" onClick={() => downloadXml(sent.id, sent.number)}><Code className="h-4 w-4" /> XML</Button>}
          {!cancelled && manage && !["ACCEPTED", "PENDING"].includes(sent?.status ?? "") && <Button size="sm" variant="ghost" className="text-red-700" disabled={!!busy} onClick={() => act(`adjustments/${a.id}/cancel`, `¿Anular la nota NAS${a.id}? El documento vuelve a quedar como estaba.`, "Nota anulada")}>Anular</Button>}
        </div>
      </li>
    )
  }

  return (
    <div className="space-y-5">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline"><ArrowLeft className="h-4 w-4" /> Volver</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-xl sm:text-2xl font-bold text-gray-900">{doc.code ?? "Documento soporte sin número"} <SupportBadge doc={doc} /></h1>
          <p className="text-sm text-gray-600">{doc.concept} · {formatDay(doc.date)}{doc.user && ` · ${doc.user.name}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {manage && canSend && doc.status === "DRAFT" && <Button className={PRIMARY} disabled={!!busy} onClick={() => send(String(doc.id), "doc", "el documento soporte")}><Send className="h-4 w-4" /> {busy === "doc" ? "Esperando..." : doc.dianStatus === "PENDING" ? "Consultar a la DIAN" : "Enviar a la DIAN"}</Button>}
          <Button variant="outline" onClick={() => download(`support-documents/${doc.id}/pdf`, `${doc.code ?? `Borrador-${doc.id}`}.pdf`)}><Download className="h-4 w-4" /> PDF</Button>
          {last?.status === "ACCEPTED" && <Button variant="outline" onClick={() => downloadXml(last.id, last.number)}><Code className="h-4 w-4" /> XML</Button>}
          {manage && open && <Button variant="outline" onClick={() => onEdit(doc)}><Pencil className="h-4 w-4" /> Editar</Button>}
          {manage && open && <Button variant="outline" className="text-red-700" disabled={!!busy} onClick={() => act(`${doc.id}/cancel`, `¿Anular ${doc.code ?? "este documento"}? Si tiene comprobante contable, también se anula.`, "Documento anulado")}><Ban className="h-4 w-4" /> Anular</Button>}
          {manage && doc.dianStatus === "ACCEPTED" && round2(doc.total - doc.adjusted) >= 0.01 && <Button variant="outline" onClick={() => setAdjusting(true)}>Nota de ajuste</Button>}
        </div>
      </div>

      {last && last.status !== "ACCEPTED" && doc.status !== "CANCELLED" && <section className={CARD}><DianStatus doc={last} /></section>}
      {doc.status === "DRAFT" && doc.isOld && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Se hizo con el formulario anterior. Para enviarlo a la DIAN, edítalo: elige el vendedor en la lista y el IVA de cada línea.</p>}
      {doc.status === "DRAFT" && !doc.isOld && doc.missing.length > 0 && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Para enviarlo a la DIAN falta de {doc.supplierName}: {doc.missing.join(", ")}. Complétalo en Editar.</p>}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <section className={CARD}>
            <h2 className="font-bold text-gray-900 mb-1">Vendedor</h2>
            <p className="text-sm text-gray-900 font-semibold break-words">{doc.supplierName}</p>
            <p className="text-sm text-gray-600 break-words">{[doc.supplierNit, doc.supplier?.address, doc.supplier?.city, doc.supplier?.phone].filter(Boolean).join(" · ")}</p>
            {doc.purchase && <p className="mt-2 text-sm text-gray-700">Respalda la compra {can("purchase.read") ? <Link href="/compras" className="font-semibold text-[hsl(209,79%,30%)] hover:underline">{doc.purchase.invoiceNumber}</Link> : <b>{doc.purchase.invoiceNumber}</b>}. La contabilidad y el inventario son de esa compra.</p>}
          </section>
          <section className={CARD}>
            <h2 className="font-bold text-gray-900 mb-2">Qué compraste</h2>
            <ul className="divide-y divide-gray-100">
              {doc.details.map((d) => (
                <li key={d.id} className="flex justify-between gap-4 py-2.5 text-sm">
                  <div className="min-w-0"><p className="text-gray-900 break-words">{d.description}</p><p className="text-gray-600">{units(d.quantity)} × {pesos(d.price)}{d.taxKind === "IVA" && ` · IVA ${d.taxPercent}%`}</p></div>
                  <b className="tabular-nums whitespace-nowrap">{pesos(d.total + (d.tax ?? 0))}</b>
                </li>
              ))}
            </ul>
            {doc.note && <p className="mt-3 border-t border-gray-100 pt-3 text-sm text-gray-700 whitespace-pre-line break-words">{doc.note}</p>}
          </section>
          {doc.adjustments.length > 0 && <section className={CARD}><h2 className="font-bold text-gray-900">Notas de ajuste</h2><ul className="divide-y divide-gray-100">{doc.adjustments.map(noteRow)}</ul></section>}
        </div>
        <section className={`${CARD} space-y-2 text-sm text-gray-700`}>
          <p className="flex justify-between gap-4"><span>Subtotal</span><span className="tabular-nums">{pesos(doc.subtotal)}</span></p>
          {doc.tax > 0 && <p className="flex justify-between gap-4"><span>IVA</span><span className="tabular-nums">{pesos(doc.tax)}</span></p>}
          <p className="flex justify-between gap-4 text-lg font-bold text-gray-900 border-t border-gray-200 pt-2"><span>Total</span><span className="tabular-nums">{pesos(doc.total)}</span></p>
          {rows.map(([label, v]) => <p key={label} className="flex justify-between gap-4"><span>{label}</span><span className="tabular-nums">-{pesos(v)}</span></p>)}
          {rows.length > 0 && <p className="flex justify-between gap-4 font-bold text-gray-900 border-t border-gray-200 pt-2"><span>Le pagas al vendedor</span><span className="tabular-nums">{pesos(doc.total - doc.withheld)}</span></p>}
          {doc.adjusted > 0 && <p className="flex justify-between gap-4 text-red-700"><span>Ajustado con notas</span><span className="tabular-nums">-{pesos(doc.adjusted)}</span></p>}
          <p className="border-t border-gray-200 pt-2">{doc.isCredit ? `A crédito, se paga el ${formatDay(doc.dueDate)}` : "De contado"} · {PAYMENT_METHODS[doc.paymentMethod]}</p>
          {doc.cuds && <p className="text-xs break-all"><b>CUDS:</b> {doc.cuds}</p>}
          {doc.resolutionInfo && <p className="text-xs">{doc.resolutionInfo}</p>}
        </section>
      </div>
      <AdjustmentDialog doc={doc} open={adjusting} onClose={() => setAdjusting(false)} onSaved={(d) => { setDoc(d); setAdjusting(false) }} />
    </div>
  )
}
