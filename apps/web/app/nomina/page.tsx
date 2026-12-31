"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { Plus } from "lucide-react"
import { EmployeePicker, Field, Notice, PayrollPage, TABLE, Two, useLoad } from "@/components/payroll-parts"
import { SelectField } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle, Pager, Tabs } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { END_REASONS, FREQUENCIES, RUN_STATUS, errorText, monthName, type Options, type RunRow } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type Kind = "" | "REGULAR" | "PRIMA" | "SEVERANCE" | "FINAL"
const KINDS: [Exclude<Kind, "">, string, string][] = [
  ["REGULAR", "Nómina", "El sueldo de la quincena o del mes, con sus novedades."],
  ["PRIMA", "Prima de servicios", "Se paga a más tardar el 30 de junio y el 20 de diciembre."],
  ["SEVERANCE", "Cesantías e intereses", "Los intereses se pagan hasta el 31 de enero; las cesantías se consignan hasta el 14 de febrero."],
  ["FINAL", "Liquidación de contrato", "Cuando alguien se retira: sueldo, prima, cesantías, intereses, vacaciones e indemnización."],
]

export default function PayrollRunsPage() {
  const manage = useCan()("payroll.manage")
  const [kind, setKind] = useState<Kind>("")
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const { data, error, loading } = useLoad<{ data: RunRow[]; meta: { pages: number } }>(`payroll/runs?page=${page}${kind ? `&kind=${kind}` : ""}`)
  const { data: options } = useLoad<Options>("payroll/options")
  const { data: late } = useLoad<{ month: string; pending: number; deadline: string; daysLeft: number }[]>("payroll/electronic/pending")
  const nobody = options?.contracts.length === 0

  return (
    <PayrollPage>
      <PageTitle title="Nómina" about="Bi360 calcula; tú revisas y apruebas.">
        {manage && !nobody && <Button className={PRIMARY} disabled={!options} onClick={() => setCreating(true)}><Plus className="h-4 w-4 mr-2" />Liquidar</Button>}
      </PageTitle>
      {late?.map((m) => <Notice key={m.month}>{m.pending === 1 ? "Falta 1 documento" : `Faltan ${m.pending} documentos`} de nómina electrónica de {monthName(m.month).toLowerCase()}. {m.daysLeft < 0 ? `El plazo venció el ${formatDay(m.deadline)}.` : `Hay plazo hasta el ${formatDay(m.deadline)}.`} <Link href={`/nomina/electronica?mes=${m.month}`} className={LINK}>Ver</Link></Notice>)}
      <Tabs label="Tipo" value={kind} onChange={(k) => { setKind(k); setPage(1) }} options={[["", "Todas"], ["REGULAR", "Nómina"], ["PRIMA", "Prima"], ["SEVERANCE", "Cesantías"], ["FINAL", "Retiros"]]} />
      <ErrorBox>{error}</ErrorBox>
      {!data ? loading && <Empty>Cargando...</Empty> : !data.data.length ? (
        <Empty>{nobody ? <>Primero crea a tus empleados. <Link href="/nomina/empleados" className={LINK}>Ir a Empleados</Link></> : "Todavía no hay liquidaciones."}</Empty>
      ) : (
        <div className={`${CARD} overflow-hidden`}>
          <table className={`${TABLE} hidden md:table`}>
            <thead className="bg-gray-50"><tr><th>Liquidación</th><th>Personas</th><th>Se paga</th><th>Estado</th><th className="!text-right">Total que reciben</th></tr></thead>
            <tbody>
              {data.data.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td><Link href={`/nomina/${r.id}`} className={LINK}>{r.number}. {r.name}</Link>{r.person && <p className="text-xs text-gray-600">{r.person}</p>}</td>
                  <td>{r.people}</td><td>{formatDay(r.payDay)}</td><td><Status run={r} /></td><td className="text-right font-semibold tabular-nums">{pesos(r.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="md:hidden divide-y divide-gray-100">
            {data.data.map((r) => (
              <li key={r.id}><Link href={`/nomina/${r.id}`} className="block p-4 space-y-1.5">
                <span className="block font-semibold text-gray-900">{r.number}. {r.name}</span>
                <span className="block text-sm text-gray-600">{r.person ?? (r.people === 1 ? "1 persona" : `${r.people} personas`)}</span>
                <span className="flex justify-between gap-3 items-center"><Status run={r} /><b className="tabular-nums">{pesos(r.net)}</b></span>
              </Link></li>
            ))}
          </ul>
        </div>
      )}
      <Pager page={page} pages={data?.meta.pages ?? 1} onChange={setPage} />
      {creating && options && <NewRun options={options} onClose={() => setCreating(false)} />}
    </PayrollPage>
  )
}

const Status = ({ run }: { run: RunRow }) => {
  if (run.status !== "APPROVED") return <Badge tone={RUN_STATUS[run.status][0]}>{RUN_STATUS[run.status][1]}</Badge>
  return <Badge tone={run.pending > 0 ? "blue" : "green"}>{run.pending > 0 ? (run.pending < run.net ? `Faltan ${pesos(run.pending)}` : "Por pagar") : "Pagada"}</Badge>
}

function NewRun({ options, onClose }: { options: Options; onClose: () => void }) {
  const router = useRouter()
  const now = today()
  const biweekly = options.contracts.some((c) => c.frequency === "BIWEEKLY")
  const [kind, setKind] = useState<Exclude<Kind, "">>("REGULAR")
  const [f, setF] = useState({
    frequency: biweekly ? "BIWEEKLY" : "MONTHLY", month: now.slice(0, 7), half: now.slice(8) <= "15" ? "1" : "2",
    // En enero lo normal es liquidar las cesantías del año que terminó.
    year: now.slice(5) < "03-01" ? String(Number(now.slice(0, 4)) - 1) : now.slice(0, 4), semester: now.slice(5) >= "03-01" && now.slice(5, 7) <= "06" ? "1" : "2", contractId: "", day: now, reason: "", plannedEnd: "", payDay: "",
  })
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))
  const contract = options.contracts.find((c) => String(c.id) === f.contractId)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (kind === "FINAL" && !f.contractId) { setError("Elige el empleado"); return }
    setBusy(true); setError("")
    try {
      const { data } = await apiJson("payroll/runs", { method: "POST", body: JSON.stringify({ ...f, kind }) })
      router.push(`/nomina/${data.id}`)
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  return (
    <Modal open title="Liquidar" about="Queda en borrador: nada se paga ni se contabiliza hasta que lo apruebes." busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="run" busy={busy} onClose={onClose} label="Calcular" working="Calculando..." /></>}>
      <form id="run" onSubmit={submit} className="space-y-4">
        <fieldset className="space-y-2"><legend className="sr-only">Qué vas a liquidar</legend>
          {KINDS.map(([id, name, about]) => (
            <label key={id} className={`flex gap-3 rounded-xl border p-3 cursor-pointer ${kind === id ? "border-[hsl(209,79%,35%)] bg-blue-50" : "border-gray-200"}`}>
              <input type="radio" name="kind" checked={kind === id} onChange={() => setKind(id)} className="mt-1 accent-[hsl(209,79%,27%)]" />
              <span><span className="block text-sm font-semibold text-gray-900">{name}</span><span className="block text-xs text-gray-600">{about}</span></span>
            </label>
          ))}
        </fieldset>
        {kind === "REGULAR" && <Two>
          <SelectField label="Cada cuánto" value={f.frequency} options={FREQUENCIES} onChange={(frequency) => frequency && set({ frequency })} />
          <Field label="Mes" type="month" required value={f.month} onChange={(month) => set({ month })} />
          {f.frequency === "BIWEEKLY" && <SelectField label="Quincena" value={f.half} options={[["1", "Primera (1 al 15)"], ["2", "Segunda (16 al fin de mes)"]]} onChange={(half) => half && set({ half })} />}
        </Two>}
        {kind === "PRIMA" && <Two>
          <Field label="Año" type="number" step="1" required value={f.year} onChange={(year) => set({ year })} />
          <SelectField label="Semestre" value={f.semester} options={[["1", "Primero (enero a junio)"], ["2", "Segundo (julio a diciembre)"]]} onChange={(semester) => semester && set({ semester })} />
        </Two>}
        {kind === "SEVERANCE" && <Two><Field label="Año" type="number" step="1" required value={f.year} onChange={(year) => set({ year })} /></Two>}
        {kind === "FINAL" && <>
          <EmployeePicker options={options.contracts} value={f.contractId} onChange={(contractId) => set({ contractId })} />
          <Two>
            <Field label="Último día de trabajo" type="date" required value={f.day} onChange={(day) => set({ day })} />
            <SelectField label="Por qué termina" required value={f.reason} options={END_REASONS} onChange={(reason) => set({ reason })} />
            {f.reason === "NO_CAUSE" && contract && contract.type !== "INDEFINITE" && !contract.endDay && <Field label="Hasta cuándo iba" type="date" required value={f.plannedEnd} onChange={(plannedEnd) => set({ plannedEnd })} hint="Para calcular la indemnización." />}
          </Two>
        </>}
        <Two><Field label="Fecha de pago (opcional)" type="date" value={f.payDay} onChange={(payDay) => set({ payDay })} hint="Vacío: el último día del periodo." /></Two>
      </form>
    </Modal>
  )
}
