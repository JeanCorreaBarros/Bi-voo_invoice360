"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense, useState } from "react"
import toast from "react-hot-toast"
import { Field, PayrollPage, useLoad } from "@/components/payroll-parts"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, MoneyFields, PRIMARY, PageTitle, Pager, Tabs, moneyBody, newMoney, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { errorText, monthName } from "@/lib/payroll"
import { methodLabel } from "@/lib/purchases"
import { pesos } from "@/lib/sales-documents"

type Pending = {
  wages: { runId: number; number: number; name: string; payDay: string; total: number; slips: { id: number; name: string; document: string; net: number; bank: string | null }[] }[]
  contributions: { month: string; total: number; rows: { name: string; value: number }[] }[]
  severance: { runId: number; name: string; total: number; limit: string; funds: { name: string; value: number }[] }[]
  third: { target: string; name: string; concept: string; nit: string | null; total: number }[]
  banks: { id: string; name: string }[]
}
type Payment = { id: number; kindName: string; about: string; day: string; amount: number; extra: number; method: string; bank: string | null; reference: string | null; voidedAt: string | null; user: string | null; people: number }
type Target = { title: string; total: number; body: Record<string, unknown>; slips?: Pending["wages"][number]["slips"]; editable?: boolean }

const Breakdown = ({ rows }: { rows: { name: string; value: number }[] }) => <ul className="text-sm text-gray-700 mt-1 space-y-0.5">{rows.map((r) => <li key={r.name} className="flex justify-between gap-4 max-w-md"><span>{r.name}</span><span className="tabular-nums">{pesos(r.value)}</span></li>)}</ul>

function Payments() {
  const wanted = Number(useSearchParams().get("liquidacion"))
  const approve = useCan()("payroll.approve")
  const [tab, setTab] = useState<"pending" | "done">("pending")
  const [page, setPage] = useState(1)
  const [target, setTarget] = useState<Target | null>(null)
  const [opened, setOpened] = useState(false)
  const pending = useLoad<Pending>("payroll/payments/pending")
  const done = useLoad<{ data: Payment[]; meta: { pages: number } }>(tab === "done" ? `payroll/payments?page=${page}` : null)
  const p = pending.data
  const wages = (w: Pending["wages"][number]): Target => ({ title: w.name, total: w.total, slips: w.slips, body: { kind: "WAGES", runId: w.runId } })

  // «Registrar pago» en una liquidación llega aquí con la ventana lista.
  if (wanted && p && !opened) { setOpened(true); const w = p.wages.find((x) => x.runId === wanted); if (w && approve) setTarget(wages(w)) }

  const cancel = async (x: Payment) => {
    if (!window.confirm(`¿Anular el pago de ${pesos(x.amount)} (${x.about})? Vuelve a quedar pendiente y se anula su comprobante.`)) return
    try { await apiJson(`payroll/payments/${x.id}/void`, { method: "POST", body: "{}" }); toast.success("Pago anulado"); done.reload(); pending.reload() } catch (err) { toast.error(errorText(err)) }
  }
  const payButton = (t: Target) => approve && <Button size="sm" className={PRIMARY} onClick={() => setTarget(t)}>Registrar pago</Button>
  const nothing = p && !p.wages.length && !p.contributions.length && !p.severance.length && !p.third.length

  return (
    <>
      <PageTitle title="Pagos de nómina" about="Aquí anotas lo que ya pagaste. Bi360 no mueve dinero: el pago lo haces en tu banco." />
      <Tabs label="Pagos" value={tab} onChange={setTab} options={[["pending", "Por pagar"], ["done", "Pagado"]]} />
      <ErrorBox>{pending.error || done.error}</ErrorBox>
      {tab === "pending" && (!p ? <Empty>Cargando...</Empty> : nothing ? <Empty>No hay nada por pagar.</Empty> : <>
        {p.wages.length > 0 && <Section title="A los empleados">{p.wages.map((w) => (
          <Row key={w.runId} title={w.name} detail={`${w.slips.length === 1 ? w.slips[0].name : `${w.slips.length} personas`}, para el ${formatDay(w.payDay)}`} total={w.total} action={payButton(wages(w))}
            extra={<button type="button" className={`${LINK} text-sm`} onClick={() => saveFile(`payroll/runs/${w.runId}/bank`, `pagos_nomina_${w.number}.xlsx`).catch((err) => toast.error(errorText(err)))}>Lista para el banco</button>} />
        ))}</Section>}
        {p.contributions.length > 0 && <Section title="Planilla de aportes (PILA)">{p.contributions.map((m) => (
          <Row key={m.month} title={monthName(m.month)} total={m.total} detail={<Breakdown rows={m.rows} />} action={m.total > 0 && payButton({ title: `Aportes de ${monthName(m.month).toLowerCase()}`, total: m.total, editable: true, body: { kind: "CONTRIBUTIONS", month: m.month } })}
            extra={<span className="flex flex-wrap gap-x-4 gap-y-1"><Link href={`/nomina/planilla?mes=${m.month}`} className={`${LINK} text-sm`}>Archivo para el operador</Link><button type="button" className={`${LINK} text-sm`} onClick={() => saveFile(`payroll/contributions/${m.month}/excel`, `aportes_${m.month}.xlsx`).catch((err) => toast.error(errorText(err)))}>Detalle por persona</button></span>} />
        ))}</Section>}
        {p.severance.length > 0 && <Section title="Cesantías al fondo">{p.severance.map((s) => <Row key={s.runId} title={`${s.name}: consignar hasta el ${formatDay(s.limit)}`} total={s.total} detail={<Breakdown rows={s.funds} />} action={payButton({ title: "Consignación de cesantías", total: s.total, body: { kind: "SEVERANCE", runId: s.runId } })} />)}</Section>}
        {p.third.length > 0 && <Section title="Lo descontado que se gira a otros">{p.third.map((t) => <Row key={t.target} title={t.name} total={t.total} detail={`${t.concept}${t.nit ? `, ${t.nit}` : ""}`} action={payButton({ title: `Giro a ${t.name}`, total: t.total, body: { kind: "THIRD", target: t.target } })} />)}</Section>}
      </>)}
      {tab === "done" && (!done.data ? <Empty>Cargando...</Empty> : !done.data.data.length ? <Empty>Todavía no hay pagos.</Empty> : <>
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {done.data.data.map((x) => (
            <li key={x.id} className="p-4 flex flex-wrap justify-between gap-x-4 gap-y-2">
              <div className="min-w-0"><p className="font-semibold text-gray-900 break-words">{x.about} {x.voidedAt && <Badge tone="red">Anulado</Badge>}</p>
                <p className="text-sm text-gray-600">{x.kindName}{x.people > 1 && ` (${x.people})`}. {formatDay(x.day)}, {methodLabel(x.method).toLowerCase()}{x.bank && ` desde ${x.bank}`}{x.reference && `, ${x.reference}`}.{x.user && ` Registró ${x.user}.`}{x.extra !== 0 && ` Redondeo o mora: ${pesos(x.extra)}.`}</p></div>
              <div className="flex items-center gap-4"><b className={`tabular-nums ${x.voidedAt ? "line-through text-gray-600" : ""}`}>{pesos(x.amount)}</b>{approve && !x.voidedAt && <button type="button" className="text-sm font-semibold text-red-700 hover:underline" onClick={() => cancel(x)}>Anular</button>}</div>
            </li>
          ))}
        </ul>
        <Pager page={page} pages={done.data.meta.pages} onChange={setPage} />
      </>)}
      {target && <PayDialog target={target} banks={p?.banks ?? []} onClose={() => setTarget(null)} onPaid={() => { setTarget(null); pending.reload() }} />}
    </>
  )
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section><h2 className="font-bold text-gray-900 mb-2">{title}</h2><ul className={`${CARD} divide-y divide-gray-100`}>{children}</ul></section>
const Row = ({ title, detail, total, action, extra }: { title: string; detail: React.ReactNode; total: number; action: React.ReactNode; extra?: React.ReactNode }) => (
  <li className="p-4 flex flex-wrap justify-between gap-x-6 gap-y-3">
    <div className="min-w-0 flex-1 basis-60"><p className="font-semibold text-gray-900 break-words">{title}</p><div className="text-sm text-gray-600">{detail}</div>{extra && <div className="mt-1.5">{extra}</div>}</div>
    <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto"><b className="tabular-nums">{pesos(total)}</b>{action}</div>
  </li>
)

function PayDialog({ target, banks, onClose, onPaid }: { target: Target; banks: Pending["banks"]; onClose: () => void; onPaid: () => void }) {
  const [money, setMoney] = useState(newMoney)
  const [chosen, setChosen] = useState(() => new Set(target.slips?.map((s) => s.id)))
  const [total, setTotal] = useState(String(target.total))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const sum = target.slips ? target.slips.filter((s) => chosen.has(s.id)).reduce((t, s) => t + s.net, 0) : target.editable ? Number(total) || 0 : target.total
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try {
      await apiJson("payroll/payments", { method: "POST", body: JSON.stringify({ ...target.body, ...moneyBody(money), ...(target.slips ? { slipIds: [...chosen] } : {}), ...(target.editable ? { total } : {}) }) })
      toast.success("Pago registrado"); onPaid()
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={target.title} about="Anota el pago que ya hiciste." busy={busy} onClose={onClose} footer={<><p className="flex justify-between font-bold"><span>Total</span><span className="tabular-nums">{pesos(sum)}</span></p><ErrorBox>{error}</ErrorBox><ModalButtons form="pay" busy={busy} disabled={sum <= 0} onClose={onClose} label="Registrar pago" /></>}>
      <form id="pay" onSubmit={submit} className="space-y-4">
        {target.editable && <Field label="Lo que pagaste en la planilla" type="number" required value={total} onChange={setTotal} hint={`Según la nómina son ${pesos(target.total)}. La planilla redondea hacia arriba y puede cobrar mora: escribe lo que pagaste.`} />}
        <MoneyFields id="payroll-pay" value={money} onChange={setMoney} banks={banks} />
        {target.slips && target.slips.length > 1 && (
          <fieldset><legend className="text-sm font-semibold text-gray-800 mb-1.5">A quién le pagaste</legend>
            <ul className="border border-gray-200 rounded-xl divide-y divide-gray-100 max-h-72 overflow-y-auto">
              {target.slips.map((s) => <li key={s.id}><label className="flex items-center gap-3 p-3 text-sm cursor-pointer"><input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(209,79%,27%)]" checked={chosen.has(s.id)} onChange={() => setChosen((old) => { const next = new Set(old); if (!next.delete(s.id)) next.add(s.id); return next })} />
                <span className="min-w-0 flex-1"><span className="block font-medium break-words">{s.name}</span><span className="block text-xs text-gray-600">{s.bank ?? "Sin cuenta"}</span></span><span className="tabular-nums">{pesos(s.net)}</span></label></li>)}
            </ul></fieldset>
        )}
      </form>
    </Modal>
  )
}

export default function PayrollPaymentsPage() {
  return <PayrollPage><Suspense fallback={<Empty>Cargando...</Empty>}><Payments /></Suspense></PayrollPage>
}
