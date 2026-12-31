"use client"

import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState, type ReactNode } from "react"
import toast from "react-hot-toast"
import { ArrowLeft, ChevronDown, FileSpreadsheet, FileText, Mail } from "lucide-react"
import { Field, Notice, PayrollPage, useLoad } from "@/components/payroll-parts"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan, useHasModule } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { RUN_STATUS, errorText, quantityText, type RunDetail, type Slip, type SlipLine } from "@/lib/payroll"
import { pesos, units } from "@/lib/sales-documents"

const Total = ({ label, value, strong, hint }: { label: string; value: number; strong?: boolean; hint?: string }) => (
  <div className={`${CARD} p-4 min-w-0 ${strong ? "col-span-2 md:col-span-1 !bg-[hsl(209,79%,27%)] !border-transparent text-white" : ""}`}>
    <p className={`text-xs ${strong ? "text-blue-100" : "text-gray-600"}`}>{label}</p><p className="text-lg font-bold tabular-nums break-words">{pesos(value)}</p>{hint && <p className="text-xs text-gray-600">{hint}</p>}
  </div>
)

function RunView() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const wanted = Number(useSearchParams().get("persona"))
  const can = useCan()
  const accounting = useHasModule("accounting")
  const { data: run, error, reload } = useLoad<RunDetail>(`payroll/runs/${id}`)
  const [open, setOpen] = useState<number | null>(wanted || null)
  const [busy, setBusy] = useState("")
  const [mailTo, setMailTo] = useState<Slip | null>(null)
  useEffect(() => { if (wanted && run) document.getElementById(`slip-${wanted}`)?.scrollIntoView({ block: "center" }) }, [wanted, run])
  if (!run) return error ? <ErrorBox>{error}</ErrorBox> : <Empty>Cargando...</Empty>

  const draft = run.status === "DRAFT"
  const manage = can("payroll.manage")
  const approve = can("payroll.approve")
  const work = async (name: string, job: () => Promise<void>) => { setBusy(name); try { await job() } catch (err) { toast.error(errorText(err)); await reload() } finally { setBusy("") } }
  const send = (path: string, method: string, body: object = {}) => apiJson(`payroll/runs/${run.id}${path}`, { method, body: JSON.stringify(body) })

  const approveRun = () => {
    const question = [`¿Aprobar ${run.name.toLowerCase()} por ${pesos(run.net)}?`, run.manual.length ? `Ya hay sueldos contabilizados este mes por ${pesos(run.manual.reduce((t, m) => t + m.value, 0))}: si son los mismos, quedarían dos veces.` : "", run.kind === "FINAL" ? "El contrato queda terminado." : ""].filter(Boolean).join("\n\n")
    if (window.confirm(question)) work("approve", async () => { await send("/approve", "POST", { net: run.net, earned: run.earned, employer: run.employer }); toast.success("Liquidación aprobada"); await reload() })
  }
  const voidRun = () => window.confirm(`¿Anular la liquidación ${run.number}? Sus novedades y descuentos vuelven a quedar por liquidar${accounting ? " y se anula su comprobante contable" : ""}.${run.kind === "FINAL" ? " El contrato vuelve a quedar vigente." : ""}`) && work("void", async () => { await send("/void", "POST"); toast.success("Liquidación anulada"); await reload() })
  const removeRun = () => window.confirm("¿Borrar este borrador? Las novedades no se pierden.") && work("delete", async () => { await send("", "DELETE"); router.push("/nomina") })
  const exclude = (excluded: number[]) => work("exclude", async () => { await send("", "PUT", { excluded }); await reload() })
  const skipped = run.skipped.map((s) => s.contractId)
  const file = (path: string, name: string) => work(path, () => saveFile(`payroll/${path}`, name))

  const pendingMail = run.slips.filter((s) => s.email && !s.emailedAt)
  const mailAll = () => window.confirm(`¿Enviar el desprendible a ${pendingMail.length === 1 ? "1 persona" : `${pendingMail.length} personas`}?`) && work("mail", async () => {
    let sent = 0
    const failed: string[] = []
    for (const s of pendingMail) {
      try { await apiJson(`payroll/slips/${s.id}/email`, { method: "POST", body: "{}" }); sent++; setBusy(`mail ${sent}`) } catch (err) { failed.push(`${s.person.name}: ${errorText(err)}`); if (!sent) break }
    }
    if (sent) toast.success(sent === 1 ? "Se envió 1 desprendible" : `Se enviaron ${sent} desprendibles`)
    if (failed.length) toast.error(failed.slice(0, 3).join("\n"), { duration: 10000 })
    await reload()
  })

  return (
    <>
      <Link href="/nomina" className={`${LINK} inline-flex items-center gap-1 text-sm`}><ArrowLeft className="h-4 w-4" />Liquidaciones</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words">{run.name} <Badge tone={RUN_STATUS[run.status][0]}>{RUN_STATUS[run.status][1]}</Badge></h1>
          <p className="text-sm text-gray-600">Número {run.number}. Se paga el {formatDay(run.payDay)}.{run.final && ` ${run.final.reasonName}.`} {run.approvedBy ? `Aprobó ${run.approvedBy}.` : run.createdBy ? `Creó ${run.createdBy}.` : ""}{run.voidedBy ? ` Anuló ${run.voidedBy}.` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {draft && approve && <Button className={PRIMARY} disabled={Boolean(busy) || Boolean(run.problem) || !run.slips.length} onClick={approveRun}>{busy === "approve" ? "Aprobando..." : "Aprobar"}</Button>}
          {draft && manage && <Button variant="outline" disabled={Boolean(busy)} onClick={removeRun}>Borrar borrador</Button>}
          {run.status === "APPROVED" && run.slips.some((s) => !s.paymentId && s.net > 0) && <Button className={PRIMARY} onClick={() => router.push(`/nomina/pagos?liquidacion=${run.id}`)}>Registrar pago</Button>}
          {run.status === "APPROVED" && approve && <Button variant="outline" disabled={Boolean(busy)} onClick={voidRun}>Anular</Button>}
        </div>
      </div>
      {draft && !approve && <p className="text-sm text-gray-700">La aprueba alguien con el permiso «Aprobar, anular y pagar la nómina».</p>}

      {run.problem && <ErrorBox>{run.problem}</ErrorBox>}
      {run.manual.length > 0 && <Notice>Este mes ya hay sueldos registrados a mano en Contabilidad por {pesos(run.manual.reduce((t, m) => t + m.value, 0))} ({run.manual.slice(0, 5).map((m) => `${m.type.toLowerCase()} ${m.number}`).join(", ")}). Si son de este periodo, anúlalos antes de aprobar para no contarlos dos veces.</Notice>}
      {draft && run.slips.some((s) => s.warnings.length > 0) && <Notice>{(() => { const n = run.slips.filter((s) => s.warnings.length).length; return n === 1 ? "Hay una persona con avisos." : `Hay ${n} personas con avisos.` })()} Revísalos antes de aprobar.</Notice>}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Total label="Total que reciben" value={run.net} strong /><Total label="Ganado" value={run.earned} /><Total label="Descontado" value={run.deducted} /><Total label="Aportes de la empresa" value={run.employer} /><Total label="Prestaciones" value={run.provision} hint={run.kind === "REGULAR" ? "Se acumulan" : "Ajuste"} />
      </div>
      {run.rules && <p className="text-xs text-gray-600">Con salario mínimo de {pesos(run.rules.minWage)}, auxilio de transporte de {pesos(run.rules.transportAid)} y UVT de {pesos(run.rules.uvt)}. {run.rules.exonerated ? "Empresa exonerada de parte de los aportes." : "Empresa sin exoneración de aportes."}</p>}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => file(`runs/${run.id}/pdf`, `desprendibles_${run.number}.pdf`)}><FileText className="h-4 w-4 mr-2" />Desprendibles</Button>
        <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => file(`runs/${run.id}/excel`, `nomina_${run.number}.xlsx`)}><FileSpreadsheet className="h-4 w-4 mr-2" />Excel</Button>
        {run.status === "APPROVED" && run.slips.some((s) => !s.paymentId && s.net > 0) && <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => file(`runs/${run.id}/bank`, `pagos_nomina_${run.number}.xlsx`)}><FileSpreadsheet className="h-4 w-4 mr-2" />Lista para el banco</Button>}
        {run.status === "APPROVED" && manage && run.canEmail && pendingMail.length > 0 && <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={mailAll}><Mail className="h-4 w-4 mr-2" />{busy.startsWith("mail") ? `Enviando${busy.slice(4) ? ` (${busy.slice(5)} de ${pendingMail.length})` : "..."}` : `Enviar por correo (${pendingMail.length})`}</Button>}
      </div>

      {!run.slips.length ? <Empty>No quedó nadie en esta liquidación.</Empty> : (
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {run.slips.map((s) => (
            <li key={s.id} id={`slip-${s.id}`}>
              <button type="button" aria-expanded={open === s.contractId || open === s.id} onClick={() => setOpen(open === s.contractId || open === s.id ? null : s.contractId)} className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 rounded-2xl">
                <ChevronDown className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${open === s.contractId || open === s.id ? "rotate-180" : ""}`} aria-hidden />
                <span className="min-w-0 flex-1"><span className="block font-semibold text-gray-900 break-words">{s.person.name}</span><span className="block text-sm text-gray-600">{s.person.position}{["REGULAR", "FINAL"].includes(run.kind) && s.days ? `, ${units(s.days)} días` : ""}</span>
                  {draft && s.warnings.length > 0 && <span className="block mt-1"><Badge tone="amber">{s.warnings.length === 1 ? "1 aviso" : `${s.warnings.length} avisos`}</Badge></span>}
                  {s.paidDay && <span className="block mt-1"><Badge tone="green">Pagada el {formatDay(s.paidDay)}</Badge></span>}</span>
                <span className="font-bold tabular-nums shrink-0">{pesos(s.net)}</span>
              </button>
              {(open === s.contractId || open === s.id) && (
                <div className="px-4 pb-5 space-y-4">
                  {s.warnings.length > 0 && <ul className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 list-disc list-inside">{s.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
                  <div className="grid md:grid-cols-2 gap-4">
                    <Lines title="Gana" lines={s.lines} side="EARN" total={s.earned} />
                    <Lines title="Se le descuenta" lines={s.lines} side="DEDUCT" total={s.deducted} />
                    <Lines title="Paga la empresa por aportes" lines={s.lines} side="EMPLOYER" total={s.employer} />
                    <Lines title={run.kind === "REGULAR" ? "Se acumula para prestaciones" : "Ajuste de prestaciones"} lines={s.lines} side="PROVISION" total={s.provision} />
                    <Lines title="Se consigna en el fondo de cesantías" lines={s.lines} side="FUND" />
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                    <button type="button" className={LINK} disabled={Boolean(busy)} onClick={() => file(`slips/${s.id}/pdf`, `desprendible_${run.number}_${s.person.document}.pdf`)}>Descargar desprendible</button>
                    {run.status === "APPROVED" && manage && run.canEmail && <button type="button" className={LINK} onClick={() => setMailTo(s)}>{s.emailedAt ? "Enviar de nuevo" : "Enviar por correo"}</button>}
                    {draft && manage && run.kind !== "FINAL" && <button type="button" className={LINK} disabled={Boolean(busy)} onClick={() => exclude([...skipped, s.contractId])}>Sacar de esta liquidación</button>}
                    {s.emailedAt && <span className="text-gray-600">Enviado a {s.emailedTo} el {formatDay(s.emailedAt)}</span>}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {draft && run.skipped.length > 0 && (
        <section className={`${CARD} p-4 text-sm`}><h2 className="font-bold text-gray-900 mb-2">No van en esta liquidación</h2>
          <ul className="space-y-1.5">{run.skipped.map((s) => <li key={s.contractId} className="flex justify-between gap-3"><span className="min-w-0 break-words">{s.name}</span>{manage && <button type="button" className={`${LINK} shrink-0`} disabled={Boolean(busy)} onClick={() => exclude(skipped.filter((x) => x !== s.contractId))}>Volver a incluir</button>}</li>)}</ul></section>
      )}
      {mailTo && <MailDialog slip={mailTo} onClose={() => setMailTo(null)} onSent={() => { setMailTo(null); reload() }} />}
    </>
  )
}

function Lines({ title, lines, side, total }: { title: string; lines: SlipLine[]; side: SlipLine["side"]; total?: number }) {
  const rows = lines.filter((l) => l.side === side)
  if (!rows.length) return null
  return (
    <section className="rounded-xl border border-gray-200 p-4 text-sm min-w-0">
      <h3 className="font-bold text-gray-900 mb-2">{title}</h3>
      <ul className="space-y-1.5">
        {rows.map((l) => (
          <li key={l.id} className="flex justify-between gap-3">
            <span className="min-w-0 text-gray-700 break-words">{l.name}{quantityText(l) && <span className="text-gray-600"> ({quantityText(l)})</span>}{side === "DEDUCT" && l.percent && l.base ? <span className="block text-xs text-gray-600">{units(l.percent)} % de {pesos(l.base)}</span> : null}</span>
            <span className="tabular-nums shrink-0">{pesos(l.amount)}</span>
          </li>
        ))}
      </ul>
      {total !== undefined && <p className="flex justify-between gap-3 border-t border-gray-100 mt-2 pt-2 font-bold"><span>Total</span><span className="tabular-nums">{pesos(total)}</span></p>}
    </section>
  )
}

function MailDialog({ slip, onClose, onSent }: { slip: Slip; onClose: () => void; onSent: () => void }) {
  const [to, setTo] = useState(slip.email ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try { await apiJson(`payroll/slips/${slip.id}/email`, { method: "POST", body: JSON.stringify({ to }) }); toast.success("Desprendible enviado"); onSent() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Enviar desprendible" about={slip.person.name} busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="mail" busy={busy} onClose={onClose} label="Enviar" working="Enviando..." /></>}>
      <form id="mail" onSubmit={submit}><Field label="Correo" type="email" required value={to} onChange={setTo} /></form>
    </Modal>
  )
}

export default function RunPage() {
  return <PayrollPage><Suspense fallback={<Empty>Cargando...</Empty>}><RunView /></Suspense></PayrollPage>
}
