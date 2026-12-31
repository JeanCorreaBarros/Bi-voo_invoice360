"use client"

import { useState } from "react"
import toast from "react-hot-toast"
import { Plus } from "lucide-react"
import { Check, EmployeePicker, Field, PayrollPage, Two, useLoad } from "@/components/payroll-parts"
import { SelectField } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, MoneyFields, PRIMARY, PageTitle, moneyBody, newMoney } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { DEDUCTIONS, DESTINATIONS, errorText, type Options } from "@/lib/payroll"
import { pesos, units } from "@/lib/sales-documents"

type Deduction = { id: number; contractId: number; employee: string; kind: string; kindName: string; name: string; beneficiary: string | null; beneficiaryNit: string | null; destination: string; mode: "AMOUNT" | "PERCENT" | "FIFTH"; installment: number; total: number | null; paid: number; balance: number | null; startDay: string; active: boolean; delivered: boolean; ended: boolean }
const each = (d: Deduction) => (d.mode === "FIFTH" ? "La quinta parte de lo que pase del salario mínimo" : d.mode === "PERCENT" ? `${units(d.installment)} % en cada nómina` : `${pesos(d.installment)} en cada nómina`)

export default function DeductionsPage() {
  const can = useCan()
  const manage = can("payroll.manage")
  const [editing, setEditing] = useState<Deduction | "new" | null>(null)
  const { data, error, loading, reload } = useLoad<Deduction[]>("payroll/deductions")
  const { data: options } = useLoad<Options>("payroll/options")
  const act = async (d: Deduction, method: string, path: string, question: string, done: string) => {
    if (question && !window.confirm(question)) return
    try { await apiJson(`payroll/deductions/${d.id}${path}`, { method }); toast.success(done); reload() } catch (err) { toast.error(errorText(err)) }
  }
  return (
    <PayrollPage>
      <PageTitle title="Préstamos y descuentos" about="Lo que se descuenta en cada nómina hasta que se termine o lo detengas.">
        {manage && <Button className={PRIMARY} disabled={!options} onClick={() => setEditing("new")}><Plus className="h-4 w-4 mr-2" />Nuevo descuento</Button>}
      </PageTitle>
      <ErrorBox>{error}</ErrorBox>
      {!data ? loading && <Empty>Cargando...</Empty> : !data.length ? <Empty>No hay préstamos, libranzas ni embargos.</Empty> : (
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {data.map((d) => {
            const finished = d.balance === 0
            return (
              <li key={d.id} className="p-4 flex flex-wrap justify-between gap-x-4 gap-y-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 break-words">{d.employee} <Badge tone={finished ? "green" : d.active && !d.ended ? "blue" : "gray"}>{finished ? "Terminado" : d.ended ? "Se retiró" : d.active ? "Activo" : "Detenido"}</Badge></p>
                  <p className="text-sm text-gray-700">{d.name}{d.name !== d.kindName && ` (${d.kindName.toLowerCase()})`}{d.beneficiary && `, para ${d.beneficiary}`}</p>
                  <p className="text-sm text-gray-600">{each(d)}, desde el {formatDay(d.startDay)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span className="text-gray-700">{d.balance === null ? `Descontado: ${pesos(d.paid)}` : `Debe ${pesos(d.balance)} de ${pesos(d.total!)}`}</span>
                  {manage && !d.ended && !finished && <>
                    <button type="button" className={LINK} onClick={() => setEditing(d)}>Editar</button>
                    <button type="button" className={LINK} onClick={() => act(d, "POST", "/toggle", "", d.active ? "Descuento detenido" : "Descuento activo")}>{d.active ? "Detener" : "Volver a descontar"}</button>
                    {d.paid === 0 && <button type="button" className="font-semibold text-red-700 hover:underline" onClick={() => act(d, "DELETE", "", `¿Borrar «${d.name}» de ${d.employee}?${d.delivered ? " También se anula el comprobante del dinero entregado." : ""}`, "Descuento borrado")}>Borrar</button>}
                  </>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && options && <DeductionDialog options={options} deduction={editing === "new" ? null : editing} canPay={can("payroll.approve")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </PayrollPage>
  )
}

function DeductionDialog({ options, deduction: d, canPay, onClose, onSaved }: { options: Options; deduction: Deduction | null; canPay: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ contractId: d ? String(d.contractId) : "", kind: d?.kind ?? "LOAN", name: d?.name ?? "", beneficiary: d?.beneficiary ?? "", beneficiaryNit: d?.beneficiaryNit ?? "", destination: d?.destination ?? "FUND", mode: d?.mode ?? "AMOUNT", installment: d?.installment ? String(d.installment) : "", total: d?.total ? String(d.total) : "", startDay: d?.startDay ?? today() })
  const [deliver, setDeliver] = useState(false)
  const [money, setMoney] = useState(newMoney)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))
  const loan = f.kind === "LOAN"
  const third = ["LIBRANZA", "EMBARGO", "VOLUNTARY"].includes(f.kind)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!f.contractId) { setError("Elige el empleado"); return }
    setBusy(true); setError("")
    try {
      await apiJson(`payroll/deductions${d ? `/${d.id}` : ""}`, { method: d ? "PUT" : "POST", body: JSON.stringify({ ...f, ...(loan && deliver && !d ? { money: moneyBody(money) } : {}) }) })
      toast.success("Descuento guardado"); onSaved()
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={d ? `${d.name} de ${d.employee}` : "Nuevo descuento"} busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="deduction" busy={busy} onClose={onClose} label="Guardar" /></>}>
      <form id="deduction" onSubmit={submit} className="space-y-4">
        {!d && <EmployeePicker options={options.contracts} value={f.contractId} onChange={(contractId) => set({ contractId })} />}
        {!d && <SelectField label="Qué es" value={f.kind} options={DEDUCTIONS} onChange={(kind) => kind && set({ kind, mode: "AMOUNT" })} />}
        {f.kind === "VOLUNTARY" && <SelectField label="A dónde va" value={f.destination} options={DESTINATIONS} onChange={(destination) => destination && set({ destination })} hint="Define su casilla en el certificado 220 y en la planilla." />}
        {f.kind === "EMBARGO" && <SelectField label="Cómo se descuenta" value={f.mode} options={[["AMOUNT", "Un valor fijo"], ["PERCENT", "Un porcentaje de lo que recibe"], ["FIFTH", "La quinta parte de lo que pase del mínimo"]]} onChange={(mode) => mode && set({ mode: mode as typeof f.mode })} hint="Lo dice el oficio del juzgado." />}
        <Two>
          {f.mode !== "FIFTH" && <Field label={f.mode === "PERCENT" ? "Porcentaje" : "Cuánto en cada nómina"} type="number" required value={f.installment} onChange={(installment) => set({ installment })} />}
          {f.kind !== "VOLUNTARY" && <Field label={loan ? "Valor del préstamo" : "Valor total (opcional)"} type="number" required={loan} disabled={d?.delivered} value={f.total} onChange={(total) => set({ total })} hint={loan ? undefined : "Vacío: se descuenta hasta que lo detengas."} />}
          <Field label="Se descuenta desde" type="date" required value={f.startDay} onChange={(startDay) => set({ startDay })} />
          <Field label="Nombre (opcional)" maxLength={120} disabled={Boolean(d?.paid)} value={f.name} onChange={(name) => set({ name })} hint="Sale en el desprendible." />
          {(third || f.kind === "OTHER") && <>
            <Field label="A quién se le gira" required={third} disabled={Boolean(d?.paid)} maxLength={160} value={f.beneficiary} onChange={(beneficiary) => set({ beneficiary })} placeholder={f.kind === "EMBARGO" ? "Juzgado o entidad" : "Banco, cooperativa o fondo"} />
            <Field label="NIT o cédula (opcional)" maxLength={30} value={f.beneficiaryNit} onChange={(beneficiaryNit) => set({ beneficiaryNit })} />
          </>}
        </Two>
        {loan && !d && canPay && <>
          <Check label="Registrar ahora la entrega del dinero" checked={deliver} onChange={setDeliver} hint="Déjalo sin marcar si el dinero ya salió y está en tus cuentas." />
          {deliver && <MoneyFields id="loan" value={money} onChange={setMoney} banks={options.banks} />}
        </>}
        <p className="text-xs text-gray-600">Entre todos no se descuenta más de la mitad de lo que recibe después de aportes. Primero van los embargos.</p>
      </form>
    </Modal>
  )
}
