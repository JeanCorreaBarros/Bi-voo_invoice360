"use client"

import { useState } from "react"
import toast from "react-hot-toast"
import { Download, UserCog } from "lucide-react"
import { Check, Field, MonthField, useLoad } from "@/components/payroll-parts"
import { SelectField } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle, PurchasePage, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan, useHasModule } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorText } from "@/lib/payroll"
import { pesos, units } from "@/lib/sales-documents"

type Settlement = { id: number; createdBy: string | null; createdAt: string; paidNote: string | null; inPayroll: boolean }
type Row = { userId: string; name: string; basis: "SOLD" | "COLLECTED"; percent: number; base: number; amount: number; adjustment: number; total: number; employee: string | null; settlement: Settlement | null }
type Report = { month: string; finished: boolean; rows: Row[]; total: number }
type Rule = { basis: "SOLD" | "COLLECTED"; percent: number; active: boolean; payrollEmployeeId: number | null }
type Options = { sellers: { userId: string; name: string; rule: Rule | null }[]; employees: { id: number; name: string; document: string }[] }
type Line = { invoiceId: number; code: string; customer: string; day: string; base: number; amount: number }

const BASIS = { SOLD: "de lo que vende", COLLECTED: "de lo que se recauda" }
const lastMonth = () => { const d = new Date(`${today().slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7) }
const monthName = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("es-CO", { month: "long", year: "numeric", timeZone: "UTC" })

export default function CommissionsPage() {
  const can = useCan()
  const payroll = useHasModule("payroll")
  const [month, setMonth] = useState(lastMonth)
  const [dialog, setDialog] = useState<{ kind: "sellers" } | { kind: "detail" | "paid" | "payroll"; row: Row } | null>(null)
  const { data, error, loading, reload } = useLoad<Report>(month ? `commissions?month=${month}` : null)
  const [busy, setBusy] = useState(false)
  // Mientras carga otro mes, en pantalla siguen los valores del anterior.
  const shown = data?.month ?? month

  const act = async (question: string, path: string, init: RequestInit, done: string) => {
    if (question && !window.confirm(question)) return
    setBusy(true)
    try { await apiJson(`commissions/${path}`, init); toast.success(done); reload() } catch (err) { toast.error(errorText(err)) } finally { setBusy(false) }
  }
  const close = (r: Row) => act(`¿Cerrar la comisión de ${r.name} de ${monthName(shown)} por ${pesos(r.total)}? Si después hay una devolución, la diferencia sale en el siguiente mes.`,
    "settle", { method: "POST", body: JSON.stringify({ userId: r.userId, month: shown }) }, "Mes cerrado")
  const state = (r: Row) => {
    const s = r.settlement
    if (!s) return <Badge tone="gray">{data?.finished ? "Sin cerrar" : "Va así"}</Badge>
    if (s.inPayroll) return <Badge tone="green">En Nómina</Badge>
    if (s.paidNote) return <Badge tone="green">Pagada</Badge>
    return <Badge tone="blue">{r.total > 0 ? "Cerrada, por pagar" : "Cerrada"}</Badge>
  }

  return (
    <PurchasePage>
      <PageTitle title="Comisiones" about="Lo que gana cada vendedor, sin impuestos y descontando las devoluciones.">
        <Button variant="outline" onClick={() => setDialog({ kind: "sellers" })}><UserCog className="h-4 w-4 mr-2" />Vendedores</Button>
        <Button variant="outline" disabled={!data?.rows.length} onClick={() => saveFile(`commissions/excel?month=${shown}`, `comisiones-${shown}.xlsx`).catch((err) => toast.error(errorText(err)))}><Download className="h-4 w-4 mr-2" />Excel</Button>
      </PageTitle>
      <MonthField value={month} onChange={setMonth} />
      <ErrorBox>{error}</ErrorBox>
      {data && !data.finished && data.rows.length > 0 && <p className="text-sm text-gray-600">Este mes no ha terminado: los valores van cambiando y se cierra cuando acabe.</p>}
      {!data ? loading && <Empty>Cargando...</Empty> : !data.rows.length ? <Empty>Nadie tiene comisión todavía. Oprime «Vendedores» y escribe el porcentaje de cada uno.</Empty> : (
        <>
          <ul className={`${CARD} divide-y divide-gray-100`}>
            {data.rows.map((r) => (
              <li key={r.userId} className="p-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1 basis-64 text-sm">
                  <p className="font-semibold text-gray-900 break-words">{r.name} {state(r)}</p>
                  <p className="text-gray-700">{units(r.percent)} % {BASIS[r.basis]}: {pesos(r.base)}</p>
                  {r.adjustment !== 0 && <p className="text-gray-700">Ajuste de meses anteriores: {pesos(r.adjustment)}</p>}
                  {r.settlement?.paidNote && <p className="text-gray-600 break-words">{r.settlement.paidNote}</p>}
                  {r.settlement && <p className="text-xs text-gray-500">Cerró {r.settlement.createdBy ?? "un usuario"} el {formatDay(r.settlement.createdAt)}</p>}
                </div>
                <div className="text-sm sm:text-right">
                  <p className="text-lg font-bold text-gray-900 tabular-nums">{pesos(r.total)}</p>
                  {r.total < 0 && <p className="text-xs text-gray-600">Se descuenta en el siguiente cierre</p>}
                  <div className="mt-1 flex flex-wrap sm:justify-end gap-x-4 gap-y-1">
                    <button type="button" className={LINK} onClick={() => setDialog({ kind: "detail", row: r })}>Ver facturas</button>
                    {!r.settlement && data.finished && <button type="button" disabled={busy} className={LINK} onClick={() => close(r)}>Cerrar mes</button>}
                    {r.settlement && !r.settlement.inPayroll && !r.settlement.paidNote && r.total > 0 && <>
                      {payroll && r.employee && can("payroll.manage") && <button type="button" className={LINK} onClick={() => setDialog({ kind: "payroll", row: r })}>Pasar a Nómina</button>}
                      <button type="button" className={LINK} onClick={() => setDialog({ kind: "paid", row: r })}>Marcar pagada</button>
                    </>}
                    {r.settlement?.paidNote && <button type="button" disabled={busy} className={LINK} onClick={() => act("", `settlements/${r.settlement!.id}/paid`, { method: "PUT", body: JSON.stringify({ note: "" }) }, "Quedó por pagar")}>Quitar pago</button>}
                    {r.settlement && !r.settlement.paidNote && <button type="button" disabled={busy} className="font-semibold text-red-700 hover:underline"
                      onClick={() => act(`¿Reabrir ${monthName(shown)} de ${r.name}?${r.settlement!.inPayroll ? " También se quita la comisión de Nómina." : ""}`, `settlements/${r.settlement!.id}`, { method: "DELETE" }, "Mes reabierto")}>Reabrir</button>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-right text-sm text-gray-700">Total por pagar del mes: <b className="text-gray-900 tabular-nums">{pesos(data.total)}</b></p>
        </>
      )}
      {dialog?.kind === "sellers" && <SellersDialog withPayroll={payroll && can("payroll.read")} onClose={() => { setDialog(null); reload() }} />}
      {dialog?.kind === "detail" && <DetailDialog row={dialog.row} month={shown} onClose={() => setDialog(null)} />}
      {(dialog?.kind === "paid" || dialog?.kind === "payroll") && <PayDialog kind={dialog.kind} row={dialog.row} month={shown} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload() }} />}
    </PurchasePage>
  )
}

function DetailDialog({ row, month, onClose }: { row: Row; month: string; onClose: () => void }) {
  const { data, error } = useLoad<Line[]>(`commissions/detail?userId=${row.userId}&month=${month}`)
  return (
    <Modal open wide title={`${row.name}, ${monthName(month)}`} about={`${units(row.percent)} % ${BASIS[row.basis]}, sin impuestos. Las devoluciones salen restando.`} onClose={onClose}>
      <ErrorBox>{error}</ErrorBox>
      {!data ? !error && <p className="text-sm text-gray-500">Cargando...</p> : !data.length ? <p className="text-sm text-gray-600">Ese mes no hay {row.basis === "SOLD" ? "ventas" : "pagos"} de {row.name}.</p> : (
        <ul className="divide-y divide-gray-100 text-sm">
          {data.map((l) => (
            <li key={l.invoiceId} className="py-2.5 flex justify-between gap-4">
              <span className="min-w-0 break-words"><b>{l.code}</b> · {l.customer}<span className="block text-gray-500">{formatDay(l.day)}</span></span>
              <span className="text-right tabular-nums shrink-0"><b>{pesos(l.amount)}</b><span className="block text-gray-500">de {pesos(l.base)}</span></span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

function PayDialog({ kind, row, month, onClose, onSaved }: { kind: "paid" | "payroll"; row: Row; month: string; onClose: () => void; onSaved: () => void }) {
  const [note, setNote] = useState("")
  const [day, setDay] = useState(today())
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const nomina = kind === "payroll"
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError("")
    try {
      await apiJson(`commissions/settlements/${row.settlement!.id}/${kind}`, nomina ? { method: "POST", body: JSON.stringify({ day }) } : { method: "PUT", body: JSON.stringify({ note }) })
      toast.success(nomina ? "Comisión en Nómina" : "Comisión pagada"); onSaved()
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={nomina ? "Pasar la comisión a Nómina" : "Marcar como pagada"} busy={busy} onClose={onClose}
      about={`${row.name}, ${monthName(month)}: ${pesos(row.total)}`} footer={<ModalButtons onClose={onClose} busy={busy} form="pay-commission" label={nomina ? "Pasar a Nómina" : "Marcar pagada"} />}>
      <form id="pay-commission" onSubmit={submit} className="space-y-4">
        {nomina ? (
          <Field label="Fecha de la novedad" type="date" required value={day} onChange={setDay} hint={`Entra en la nómina que incluya ese día, a nombre de ${row.employee}, con sus aportes y prestaciones.`} />
        ) : (
          <Field label="Cómo se le pagó" required value={note} onChange={setNote} hint="Solo queda la anotación. Registra la salida del dinero en Gastos." />
        )}
        <ErrorBox>{error}</ErrorBox>
      </form>
    </Modal>
  )
}

function SellersDialog({ withPayroll, onClose }: { withPayroll: boolean; onClose: () => void }) {
  const { data, error } = useLoad<Options>("commissions/options")
  const [userId, setUserId] = useState("")
  const [saved, setSaved] = useState<Record<string, Rule>>({})
  const ruleOf = (id: string) => saved[id] ?? data?.sellers.find((s) => s.userId === id)?.rule ?? null
  return (
    <Modal open title="Comisión de cada vendedor" about="La venta cuenta para el vendedor que elegiste en la factura. En el POS, para quien cobró." onClose={onClose}>
      <ErrorBox>{error}</ErrorBox>
      {data && (
        <div className="space-y-5">
          <SelectField label="Vendedor" value={userId} empty="Elige una persona" onChange={setUserId}
            options={data.sellers.map((s) => { const r = ruleOf(s.userId); return [s.userId, r ? `${s.name} (${r.active ? `${units(r.percent)} %` : "sin comisión ahora"})` : s.name] })} />
          {userId && <RuleForm key={userId} userId={userId} rule={ruleOf(userId)} employees={withPayroll ? data.employees : null} onSaved={(r) => setSaved((all) => ({ ...all, [userId]: r }))} />}
        </div>
      )}
    </Modal>
  )
}

function RuleForm({ userId, rule, employees, onSaved }: { userId: string; rule: Rule | null; employees: Options["employees"] | null; onSaved: (r: Rule) => void }) {
  const [f, setF] = useState({ basis: rule?.basis ?? "SOLD", percent: rule ? String(rule.percent) : "", active: rule?.active ?? true, employee: rule?.payrollEmployeeId ? String(rule.payrollEmployeeId) : "" })
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError("")
    try {
      const { data } = await apiJson(`commissions/sellers/${userId}`, { method: "PUT", body: JSON.stringify({ basis: f.basis, percent: f.percent, active: f.active, ...(employees ? { payrollEmployeeId: f.employee || null } : {}) }) })
      onSaved({ basis: data.basis, percent: data.percent, active: data.active, payrollEmployeeId: f.employee ? Number(f.employee) : null })
      toast.success("Comisión guardada")
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <SelectField label="Gana por" value={f.basis} options={[["SOLD", "Lo que vende, desde que sale la factura"], ["COLLECTED", "Lo que se recauda, cuando el cliente paga"]]} onChange={(v) => set({ basis: v as Rule["basis"] })} />
      {rule && rule.basis !== f.basis && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">El cambio vale para los meses que falten por cerrar. Revisa las facturas viejas: una que ya pagaste por vendida puede volver a contar cuando el cliente la pague.</p>}
      <Field label="Porcentaje" required inputMode="decimal" value={f.percent} onChange={(percent) => set({ percent })} hint="Sobre el valor sin impuestos. Ejemplo: 2,5" />
      {employees && <SelectField label="Empleado en Nómina (opcional)" value={f.employee} empty="No está en Nómina" options={employees.map((e) => [String(e.id), `${e.name} (${e.document})`])} onChange={(employee) => set({ employee })} />}
      <Check label="Gana comisión" checked={f.active} onChange={(active) => set({ active })} />
      <ErrorBox>{error}</ErrorBox>
      <Button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Guardando..." : "Guardar"}</Button>
    </form>
  )
}
