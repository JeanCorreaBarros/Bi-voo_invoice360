"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense, useState } from "react"
import toast from "react-hot-toast"
import { ChevronDown, Send } from "lucide-react"
import { Field, MonthField, Notice, PayrollPage, useLoad } from "@/components/payroll-parts"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorText, lastMonth, monthName } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type Doc = { id: number; kind: string; name: string; number: string; status: string; source: string; cune: string | null; day: string; earned: number; deducted: number; net: number; replaces: string | null; user: string | null; message: string | null; errors: string[] | null; hasXml: boolean }
type State = "TO_SEND" | "TO_ADJUST" | "REJECTED" | "WAITING" | "DONE" | "NONE"
type Row = { employeeId: number; name: string; document: string; state: State; action: "PAYROLL" | "REPLACE" | "DELETE" | null; earned: number; deducted: number; net: number; missing: string[]; gaps: string[]; documents: Doc[] }
type Month = { month: string; deadline: string; daysLeft: number; ended: boolean; drafts: number; pending: number; sends: boolean; rows: Row[] }

const STATES: Record<State, ["amber" | "red" | "green" | "blue" | "gray", string]> = {
  TO_SEND: ["amber", "Falta enviar"], TO_ADJUST: ["amber", "Cambió la nómina"], REJECTED: ["red", "Rechazado"], WAITING: ["blue", "Sin respuesta"], DONE: ["green", "Listo"], NONE: ["gray", "Sin nómina"],
}
const DOCS: Record<string, ["green" | "red" | "blue", string]> = { ACCEPTED: ["green", "Aceptado"], REGISTERED: ["green", "Registrado"], REJECTED: ["red", "Rechazado"], PENDING: ["blue", "Sin respuesta"] }
const ready = (r: Row) => (r.action !== null || r.state === "WAITING") && !r.missing.length && (!r.gaps.length || r.action !== "PAYROLL")
const verb = (r: Row) => (r.state === "WAITING" ? "Consultar a la DIAN" : r.action === "REPLACE" ? "Enviar corrección" : r.action === "DELETE" ? "Enviar eliminación" : r.state === "REJECTED" ? "Enviar de nuevo" : "Enviar")

function Electronic() {
  const wanted = useSearchParams().get("mes")
  const can = useCan()
  const approve = can("payroll.approve")
  const [month, setMonth] = useState(wanted && /^20\d{2}-\d{2}$/.test(wanted) ? wanted : lastMonth())
  const { data, error, reload } = useLoad<Month>(month ? `payroll/electronic/${month}` : null)
  const [open, setOpen] = useState<number | null>(null)
  const [writing, setWriting] = useState<Row | null>(null)
  const [busy, setBusy] = useState("")

  const send = async (r: Row, force = false) => {
    const { data: sent } = await apiJson("payroll/electronic/send", { method: "POST", body: JSON.stringify({ employeeId: r.employeeId, month, force }) })
    return sent as { status: string; message: string | null }
  }
  const sendOne = async (r: Row) => {
    const partial = r.gaps.length > 0 && r.action === "PAYROLL"
    if (partial && !window.confirm(`A ${r.name} ${r.gaps[0]}. La DIAN recibe un solo documento por mes: si lo envías ahora, después toca mandar una corrección. ¿Enviarlo?`)) return
    setBusy(String(r.employeeId))
    try {
      const sent = await send(r, partial)
      if (sent.status === "ACCEPTED") toast.success("La DIAN lo aceptó"); else { toast.error(sent.message ?? "La DIAN no lo aceptó"); setOpen(r.employeeId) }
    } catch (err) { toast.error(errorText(err)) } finally { setBusy(""); reload() }
  }
  const queue = data?.rows.filter(ready) ?? []
  const sendAll = async () => {
    if (!window.confirm(`¿Enviar a la DIAN ${queue.length === 1 ? "1 documento" : `${queue.length} documentos`} de ${monthName(month).toLowerCase()}?`)) return
    let accepted = 0
    const failed: string[] = []
    for (const [i, r] of queue.entries()) {
      setBusy(`Enviando ${i + 1} de ${queue.length}...`)
      try { const sent = await send(r); if (sent.status === "ACCEPTED") accepted++; else { failed.push(r.name); if (sent.status === "PENDING") break } } catch (err) { failed.push(`${r.name}: ${errorText(err)}`); if (!accepted) break }
    }
    setBusy("")
    if (accepted) toast.success(accepted === 1 ? "La DIAN aceptó 1 documento" : `La DIAN aceptó ${accepted} documentos`)
    if (failed.length) toast.error(`Revisa: ${failed.join("; ")}`, { duration: 9000 })
    reload()
  }
  const remove = async (d: Doc) => {
    if (!window.confirm(`¿Quitar el documento ${d.number}? Úsalo solo si lo escribiste mal: en la DIAN no cambia nada.`)) return
    try { await apiJson(`payroll/electronic/documents/${d.id}`, { method: "DELETE" }); toast.success("Documento quitado"); reload() } catch (err) { toast.error(errorText(err)) }
  }

  return (
    <>
      <PageTitle title="Nómina electrónica" about="El documento que la DIAN pide por cada persona, una vez al mes, con todo lo que se le pagó.">
        {approve && data?.sends && queue.length > 0 && <Button className={PRIMARY} disabled={Boolean(busy)} onClick={sendAll}><Send className="h-4 w-4 mr-2" />{busy.startsWith("Enviando") ? busy : "Enviar todos"}</Button>}
      </PageTitle>
      <MonthField value={month} onChange={setMonth} />
      <ErrorBox>{error}</ErrorBox>
      {!data ? !error && <Empty>Cargando...</Empty> : !data.rows.length ? <Empty>En {monthName(month).toLowerCase()} no había nadie en la nómina.</Empty> : <>
        {data.pending > 0 && <p className={`text-sm ${data.daysLeft < 0 ? "text-red-700 font-semibold" : "text-gray-700"}`}>{data.daysLeft < 0 ? `El plazo venció el ${formatDay(data.deadline)}. Envíalos cuanto antes.` : `Hay plazo hasta el ${formatDay(data.deadline)}${data.daysLeft <= 5 ? `: ${data.daysLeft === 0 ? "es hoy" : data.daysLeft === 1 ? "queda 1 día" : `quedan ${data.daysLeft} días`}` : ""}.`}</p>}
        {data.pending === 0 && <p className="text-sm text-emerald-800 font-semibold">{monthName(month)} está al día.</p>}
        {data.drafts > 0 && <Notice>Hay liquidaciones de este mes en borrador. Apruébalas antes de enviar: el documento lleva todo el mes. <Link href="/nomina" className={LINK}>Ver liquidaciones</Link></Notice>}
        {!data.sends && data.pending > 0 && <Notice>Para enviar desde aquí falta habilitar la nómina en la DIAN. {can("company.manage") ? <Link href="/configuracion#dian" className={LINK}>Ir a Configuración</Link> : "Lo hace quien administra la empresa, en Configuración."} Si los haces en la herramienta gratuita de la DIAN, anota aquí el CUNE de cada uno.</Notice>}
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {data.rows.map((r) => {
            const [tone, label] = STATES[r.state]
            const shown = open === r.employeeId
            const last = r.documents[0]
            return (
              <li key={r.employeeId} className="p-4">
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="font-semibold text-gray-900 break-words">{r.name} <Badge tone={tone}>{label}</Badge></p>
                    <p className="text-sm text-gray-600">{r.action === "DELETE" ? "Ya no tiene pagos en el mes: hay que eliminar el documento que tiene la DIAN." : r.state === "NONE" ? "No tiene nómina aprobada en este mes." : `Ganó ${pesos(r.earned)}, se le descontó ${pesos(r.deducted)}, recibió ${pesos(r.net)}.`}</p>
                    {r.missing.length > 0 && r.action !== "DELETE" && r.state !== "NONE" && <p className="text-sm text-red-700">Falta: {r.missing.join("; ")}. <Link href={`/nomina/empleados/${r.employeeId}`} className={LINK}>Ver empleado</Link></p>}
                    {r.gaps.length > 0 && r.action === "PAYROLL" && <p className="text-sm text-amber-800">Todavía {r.gaps.join("; ")}.</p>}
                    {last?.status === "REJECTED" && last.message && <p className="text-sm text-red-700">{last.message}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {approve && (r.action || r.state === "WAITING") && <>
                      {data.sends && <Button size="sm" className={PRIMARY} disabled={Boolean(busy) || (r.missing.length > 0 && r.action !== "DELETE")} onClick={() => sendOne(r)}>{busy === String(r.employeeId) ? "Enviando..." : verb(r)}</Button>}
                      {r.state !== "WAITING" && <button type="button" className={`${LINK} text-sm`} onClick={() => setWriting(r)}>Anotar CUNE</button>}
                    </>}
                    {r.documents.length > 0 && <button type="button" aria-expanded={shown} className={`${LINK} text-sm inline-flex items-center gap-1`} onClick={() => setOpen(shown ? null : r.employeeId)}>Documentos<ChevronDown className={`h-4 w-4 ${shown ? "rotate-180" : ""}`} aria-hidden /></button>}
                  </div>
                </div>
                {shown && <ul className="mt-3 rounded-xl bg-gray-50 divide-y divide-gray-200 text-sm">
                  {r.documents.map((d) => (
                    <li key={d.id} className="p-3 space-y-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="text-gray-900">{d.number}</b><Badge tone={DOCS[d.status][0]}>{DOCS[d.status][1]}</Badge><span className="text-gray-700">{d.name}{d.replaces && ` (${d.replaces})`}, {formatDay(d.day)}{d.user && `, ${d.user}`}</span></p>
                      {d.status !== "ACCEPTED" && d.message && <p className="text-gray-700">{d.message}</p>}
                      {d.status === "REJECTED" && Boolean(d.errors?.length) && <ul className="list-disc pl-4 text-xs text-red-700 space-y-0.5 break-words">{d.errors!.map((e) => <li key={e}>{e}</li>)}</ul>}
                      {d.cune && <p className="text-xs text-gray-600 break-all">CUNE: {d.cune}</p>}
                      <p className="flex gap-4">
                        {d.hasXml && <button type="button" className={LINK} onClick={() => saveFile(`payroll/electronic/documents/${d.id}/xml`, `${d.number}.xml`).catch((err) => toast.error(errorText(err)))}>Descargar XML</button>}
                        {d.source === "MANUAL" && approve && <button type="button" className="font-semibold text-red-700 hover:underline" onClick={() => remove(d)}>Quitar</button>}
                      </p>
                    </li>
                  ))}
                </ul>}
              </li>
            )
          })}
        </ul>
      </>}
      {writing && data && <RegisterDialog row={writing} month={data.month} onClose={() => setWriting(null)} onSaved={() => { setWriting(null); reload() }} />}
    </>
  )
}

function RegisterDialog({ row, month, onClose, onSaved }: { row: Row; month: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ number: "", cune: "", day: today() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const what = row.action === "REPLACE" ? "la nota de ajuste que lo reemplaza" : row.action === "DELETE" ? "la nota de ajuste que lo elimina" : "el documento del mes"
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try { await apiJson("payroll/electronic/register", { method: "POST", body: JSON.stringify({ ...f, employeeId: row.employeeId, month }) }); toast.success("Documento registrado"); onSaved() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Documento de ${row.name}`} about={`Anota ${what} de ${monthName(month).toLowerCase()} que hiciste en la DIAN o en otro programa.`} busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="cune" busy={busy} onClose={onClose} label="Guardar" /></>}>
      <form id="cune" onSubmit={submit} className="space-y-4">
        {row.action !== "DELETE" && <p className="text-sm text-gray-700 bg-blue-50 rounded-xl px-3 py-2">Compara antes: ganó {pesos(row.earned)}, se le descontó {pesos(row.deducted)}, recibió {pesos(row.net)}.</p>}
        <Field label="Número del documento" required maxLength={40} value={f.number} onChange={(number) => setF({ ...f, number })} />
        <Field label="Fecha" type="date" required max={today()} value={f.day} onChange={(day) => setF({ ...f, day })} />
        <Field label="CUNE" required maxLength={120} value={f.cune} onChange={(cune) => setF({ ...f, cune })} hint="Son 96 letras y números. Está en el documento y en su código QR: cópialo y pégalo." />
      </form>
    </Modal>
  )
}

export default function ElectronicPayrollPage() {
  return <PayrollPage><Suspense fallback={<Empty>Cargando...</Empty>}><Electronic /></Suspense></PayrollPage>
}
