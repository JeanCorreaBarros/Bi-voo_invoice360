"use client"

import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useState, type ReactNode } from "react"
import toast from "react-hot-toast"
import { ArrowLeft } from "lucide-react"
import { EmployeeForm } from "@/components/employee-form"
import { Field, PayrollPage, TABLE, Two, useLoad } from "@/components/payroll-parts"
import { DOCUMENT_TYPES } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { AREAS, FREQUENCIES, errorText, type EmployeeDetail, type Options } from "@/lib/payroll"
import { pesos, units } from "@/lib/sales-documents"

const Item = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-xs text-gray-600">{label}</dt><dd className="text-sm font-medium text-gray-900 break-words">{children || "Sin escribir"}</dd></div>
const Data = ({ children }: { children: ReactNode }) => <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-3">{children}</dl>

export default function EmployeePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const manage = useCan()("payroll.manage")
  const { data: e, error, reload } = useLoad<EmployeeDetail>(`payroll/employees/${id}`)
  const { data: options } = useLoad<Options>("payroll/options")
  const [open, setOpen] = useState<"" | "PERSON" | "CONTRACT" | "RENEW" | "SALARY">("")
  if (!e) return <PayrollPage>{error ? <ErrorBox>{error}</ErrorBox> : <Empty>Cargando...</Empty>}</PayrollPage>
  const [c, ...older] = e.contracts
  const saved = () => { setOpen(""); reload() }

  const remove = async (path: string, question: string, after: () => void) => {
    if (!window.confirm(question)) return
    try { await apiJson(`payroll/${path}`, { method: "DELETE" }); toast.success("Borrado"); after() } catch (err) { toast.error(errorText(err)) }
  }

  return (
    <PayrollPage>
      <Link href="/nomina/empleados" className={`${LINK} inline-flex items-center gap-1 text-sm`}><ArrowLeft className="h-4 w-4" />Empleados</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words">{e.name}</h1>
          <p className="text-sm text-gray-600">{DOCUMENT_TYPES.find(([code]) => code === e.documentType)?.[1]} {e.document}</p>
        </div>
        {manage && (
          <div className="flex flex-wrap gap-2">
            {c.status === "ACTIVE" ? <Button className={PRIMARY} onClick={() => setOpen("SALARY")}>Cambiar sueldo</Button> : <Button className={PRIMARY} disabled={!options} onClick={() => setOpen("RENEW")}>Nuevo contrato</Button>}
            {!e.slips.length && !e.contracts.some((x) => x.hasSlips) && <Button variant="outline" onClick={() => remove(`employees/${e.id}`, `¿Borrar a ${e.name} con sus novedades y descuentos? No se puede deshacer.`, () => router.push("/nomina/empleados"))}>Borrar</Button>}
          </div>
        )}
      </div>

      <section className={`${CARD} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-3"><h2 className="font-bold text-gray-900">Contrato <Badge tone={c.status === "ACTIVE" ? "green" : "gray"}>{c.status === "ACTIVE" ? "Vigente" : "Terminado"}</Badge></h2>
          {manage && c.status === "ACTIVE" && options && <button type="button" className={`${LINK} text-sm`} onClick={() => setOpen("CONTRACT")}>Editar contrato</button>}</div>
        <Data>
          <Item label="Tipo">{c.typeName}</Item><Item label="Cargo">{c.position}</Item><Item label={c.type === "STUDY" ? "Apoyo mensual" : c.integral ? "Salario integral" : "Sueldo mensual"}>{pesos(c.salary)}</Item>
          <Item label="Ingreso">{formatDay(c.startDay)}</Item>{c.endDay && <Item label={c.status === "ENDED" ? "Retiro" : "Va hasta"}>{formatDay(c.endDay)}</Item>}<Item label="Se le paga">{FREQUENCIES.find(([k]) => k === c.frequency)?.[1]}</Item>
          <Item label="Área">{AREAS.find(([k]) => k === c.area)?.[1]}</Item>{c.costCenterId && <Item label="Centro de costo">{options?.costCenters.find((o) => o.id === c.costCenterId)?.name ?? "Desactivado"}</Item>}
          <Item label="EPS">{c.eps}</Item>{c.type !== "STUDY" && <><Item label="Pensión">{c.pensionExempt ? "No cotiza" : c.pensionFund}</Item>{!c.integral && <Item label="Cesantías">{c.severanceFund}</Item>}<Item label="Caja">{c.familyFund}</Item></>}<Item label="Riesgo ARL">Clase {c.riskClass}</Item>
        </Data>
      </section>

      {c.status === "ACTIVE" && c.type !== "STUDY" && (
        <section className={`${CARD} p-5 space-y-3`}>
          <h2 className="font-bold text-gray-900">Lo que lleva acumulado</h2>
          <Data>
            <Item label="Vacaciones pendientes hoy">{units(c.vacationDays)} días hábiles</Item>
            {!c.integral && <><Item label="Prima">{pesos(c.provisions.prima)}</Item><Item label="Cesantías">{pesos(c.provisions.severance)}</Item><Item label="Intereses de cesantías">{pesos(c.provisions.interest)}</Item></>}
            <Item label="Vacaciones">{pesos(c.provisions.vacation)}</Item>
          </Data>
          <p className="text-xs text-gray-600">Suma lo de las nóminas aprobadas. El valor exacto sale al liquidar cada prestación.</p>
        </section>
      )}

      <section className={`${CARD} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-3"><h2 className="font-bold text-gray-900">Datos personales y de pago</h2>{manage && options && <button type="button" className={`${LINK} text-sm`} onClick={() => setOpen("PERSON")}>Editar datos</button>}</div>
        <Data>
          <Item label="Correo">{e.email}</Item><Item label="Celular">{e.phone}</Item><Item label="Dirección">{[e.address, e.city].filter(Boolean).join(", ")}</Item><Item label="Nacimiento">{e.birthDate && formatDay(e.birthDate)}</Item>
          <Item label="Cuenta">{e.bankAccount && `${e.bankName ?? "Banco"}, ${e.bankAccountType === "CORRIENTE" ? "corriente" : "ahorros"} ${e.bankAccount}`}</Item>
        </Data>
      </section>

      {c.salaries.length > 1 && (
        <section className={`${CARD} p-5`}>
          <h2 className="font-bold text-gray-900 mb-2">Cambios de sueldo</h2>
          <ul className="divide-y divide-gray-100 text-sm">
            {c.salaries.map((s, i) => (
              <li key={s.id} className="flex justify-between gap-3 py-2.5"><span>Desde el {formatDay(s.day)}</span>
                <span className="flex gap-4"><b className="tabular-nums">{pesos(s.amount)}</b>{manage && c.status === "ACTIVE" && i < c.salaries.length - 1 && <button type="button" className={LINK} onClick={() => remove(`contracts/${c.id}/salaries/${s.id}`, `¿Borrar el sueldo que rige desde el ${formatDay(s.day)}?`, reload)}>Borrar</button>}</span></li>
            ))}
          </ul>
        </section>
      )}

      <section className={`${CARD} overflow-hidden`}>
        <h2 className="font-bold text-gray-900 p-5 pb-3">Pagos</h2>
        {!e.slips.length ? <p className="px-5 pb-5 text-sm text-gray-600">Todavía no tiene nóminas aprobadas.</p> : (
          <div className="overflow-x-auto"><table className={TABLE}><tbody>
            {e.slips.map((s) => <tr key={s.id}><td><Link href={`/nomina/${s.runId}?persona=${s.id}`} className={LINK}>{({ REGULAR: "Nómina", PRIMA: "Prima", SEVERANCE: "Cesantías e intereses", FINAL: "Liquidación de contrato" } as Record<string, string>)[s.kind]} {s.number}</Link><p className="text-xs text-gray-600">{formatDay(s.from)} al {formatDay(s.to)}</p></td><td><Badge tone={s.paid ? "green" : "amber"}>{s.paid ? "Pagada" : s.net > 0 ? "Por pagar" : "Sin pago"}</Badge></td><td className="text-right font-semibold tabular-nums">{pesos(s.net)}</td></tr>)}
          </tbody></table></div>
        )}
      </section>
      {older.length > 0 && <section className={`${CARD} p-5`}><h2 className="font-bold text-gray-900 mb-2">Contratos anteriores</h2><ul className="text-sm space-y-1">{older.map((o) => <li key={o.id}>{o.position}, {o.typeName.toLowerCase()}: {formatDay(o.startDay)} al {formatDay(o.endDay)}</li>)}</ul></section>}

      {open === "SALARY" && <SalaryDialog contractId={c.id} current={c.salary} onClose={() => setOpen("")} onSaved={saved} />}
      {(open === "PERSON" || open === "CONTRACT" || open === "RENEW") && options && <EmployeeForm mode={open} employee={e} contract={c} locked={open === "CONTRACT" && c.hasSlips} options={options} onClose={() => setOpen("")} onSaved={saved} />}
    </PayrollPage>
  )
}

function SalaryDialog({ contractId, current, onClose, onSaved }: { contractId: number; current: number; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(current))
  const [day, setDay] = useState(today())
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault(); setBusy(true); setError("")
    try { await apiJson(`payroll/contracts/${contractId}/salaries`, { method: "POST", body: JSON.stringify({ amount, day }) }); toast.success("Sueldo cambiado"); onSaved() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Cambiar sueldo" about="Rige desde la fecha que escribas. Lo ya aprobado no cambia." busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="salary" busy={busy} onClose={onClose} label="Guardar" /></>}>
      <form id="salary" onSubmit={submit}><Two><Field label="Sueldo nuevo" type="number" required value={amount} onChange={setAmount} /><Field label="Desde" type="date" required value={day} onChange={setDay} /></Two></form>
    </Modal>
  )
}
