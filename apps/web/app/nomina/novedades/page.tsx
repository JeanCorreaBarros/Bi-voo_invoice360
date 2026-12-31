"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Plus } from "lucide-react"
import { EmployeePicker, Field, PayrollPage, Two, useLoad } from "@/components/payroll-parts"
import { FIELD, LABEL } from "@/components/party-fields"
import { CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle, Pager, Tabs } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { NOVELTY_GROUPS, errorText, noveltyShape, type Options } from "@/lib/payroll"
import { pesos, units } from "@/lib/sales-documents"

type Novelty = { id: number; contractId: number; employee: string; kind: string; name: string; day: string; endDay: string | null; hours: number | null; days: number | null; amount: number | null; percent: number | null; priorDays: number; note: string | null; runs: { id: number; number: number }[]; value: number }
const plural = (n: number, one: string, many: string) => `${units(n)} ${n === 1 ? one : many}`
const summary = (v: Novelty) => (v.hours ? plural(v.hours, "hora", "horas") : v.amount ? pesos(v.amount) : v.days ? plural(v.days, "día hábil", "días hábiles") : "")

export default function NoveltiesPage() {
  const manage = useCan()("payroll.manage")
  const [status, setStatus] = useState<"PENDING" | "DONE">("PENDING")
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Novelty | "new" | null>(null)
  const { data, error, loading, reload } = useLoad<{ data: Novelty[]; meta: { pages: number } }>(`payroll/novelties?status=${status}&page=${page}`)
  const { data: options } = useLoad<Options>("payroll/options")
  const remove = async (v: Novelty) => {
    if (!window.confirm(`¿Borrar «${v.name}» de ${v.employee}?`)) return
    try { await apiJson(`payroll/novelties/${v.id}`, { method: "DELETE" }); toast.success("Novedad borrada"); reload() } catch (err) { toast.error(errorText(err)) }
  }
  return (
    <PayrollPage>
      <PageTitle title="Novedades" about="Lo que cambia un pago: horas extras, incapacidades, vacaciones, comisiones.">
        {manage && <Button className={PRIMARY} disabled={!options} onClick={() => setEditing("new")}><Plus className="h-4 w-4 mr-2" />Nueva novedad</Button>}
      </PageTitle>
      <Tabs label="Estado" value={status} onChange={(s) => { setStatus(s); setPage(1) }} options={[["PENDING", "Por liquidar"], ["DONE", "Ya liquidadas"]]} />
      <ErrorBox>{error}</ErrorBox>
      {!data ? loading && <Empty>Cargando...</Empty> : data.data.length === 0 ? <Empty>{status === "PENDING" ? "No hay novedades por liquidar. Las que registres entran solas en la próxima nómina." : "Todavía no hay novedades liquidadas."}</Empty> : (
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {data.data.map((v) => (
            <li key={v.id} className="p-4 flex flex-wrap justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 break-words">{v.employee}</p>
                <p className="text-sm text-gray-700">{v.name}{summary(v) && `: ${summary(v)}`}</p>
                <p className="text-sm text-gray-600">{formatDay(v.day)}{v.endDay && v.endDay !== v.day ? ` al ${formatDay(v.endDay)}` : ""}{v.note ? `. ${v.note}` : ""}</p>
              </div>
              <div className="flex items-center gap-4 text-sm">
                {v.runs.map((r) => <Link key={r.id} href={`/nomina/${r.id}`} className={LINK}>Nómina {r.number}</Link>)}
                {v.runs.length > 0 && v.value > 0 && <span className="font-semibold tabular-nums">{pesos(v.value)}</span>}
                {manage && !v.runs.length && <><button type="button" className={LINK} onClick={() => setEditing(v)}>Editar</button><button type="button" className="font-semibold text-red-700 hover:underline" onClick={() => remove(v)}>Borrar</button></>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} pages={data?.meta.pages ?? 1} onChange={setPage} />
      {editing && options && <NoveltyDialog options={options} novelty={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setStatus("PENDING"); reload() }} />}
    </PayrollPage>
  )
}

function NoveltyDialog({ options, novelty: v, onClose, onSaved }: { options: Options; novelty: Novelty | null; onClose: () => void; onSaved: () => void }) {
  const text = (n?: number | null) => (n ? String(n) : "")
  const [f, setF] = useState({ contractId: text(v?.contractId), kind: v?.kind ?? "", day: v?.day ?? today(), endDay: v?.endDay ?? "", hours: text(v?.hours), days: text(v?.days), amount: text(v?.amount), percent: text(v?.percent), priorDays: text(v?.priorDays), note: v?.note ?? "" })
  const [until, setUntil] = useState<{ endDay: string; calendarDays: number; returns: string } | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))
  const shape = f.kind ? noveltyShape(f.kind) : null
  const vacation = f.kind === "VACATION"

  useEffect(() => {
    if (!vacation || !f.day || !/^\d+$/.test(f.days) || Number(f.days) < 1 || Number(f.days) > 120) { setUntil(null); return }
    let live = true
    apiJson(`payroll/novelties/vacation-end?day=${f.day}&days=${f.days}`).then((r) => live && setUntil(r.data)).catch(() => live && setUntil(null))
    return () => { live = false }
  }, [vacation, f.day, f.days])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!f.contractId) { setError("Elige el empleado"); return }
    setBusy(true); setError("")
    try {
      await apiJson(`payroll/novelties${v ? `/${v.id}` : ""}`, { method: v ? "PUT" : "POST", body: JSON.stringify(f) })
      toast.success("Novedad guardada"); onSaved()
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={v ? "Editar novedad" : "Nueva novedad"} about="Entra sola en la próxima nómina que apruebes." busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="novelty" busy={busy} onClose={onClose} label="Guardar" /></>}>
      <form id="novelty" onSubmit={submit} className="space-y-4">
        <EmployeePicker options={options.contracts} value={f.contractId} onChange={(contractId) => set({ contractId })} />
        <div>
          <label htmlFor="kind" className={LABEL}>Novedad</label>
          <select id="kind" required value={f.kind} onChange={(e) => set({ kind: e.target.value })} className={FIELD}>
            <option value="">Elige una opción</option>
            {NOVELTY_GROUPS.map((g) => <optgroup key={g.name} label={g.name}>{g.list.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</optgroup>)}
          </select>
        </div>
        {shape && (
          <Two>
            <Field label={shape === "ABSENCE" ? "Desde" : "Fecha"} type="date" required value={f.day} onChange={(day) => set({ day })} />
            {shape === "HOURS" && <Field label="Cuántas horas" type="number" required value={f.hours} onChange={(hours) => set({ hours })} />}
            {shape === "MONEY" && <Field label="Valor" type="number" required value={f.amount} onChange={(amount) => set({ amount })} />}
            {shape === "DAYS" && <Field label="Días hábiles que se pagan" type="number" required value={f.days} onChange={(days) => set({ days })} hint="La ley permite pagar en dinero hasta la mitad, si la persona lo pide por escrito." />}
            {vacation && <Field label="Días hábiles que toma" type="number" step="1" required value={f.days} onChange={(days) => set({ days })} />}
            {shape === "ABSENCE" && !vacation && <Field label="Hasta" type="date" required min={f.day} value={f.endDay} onChange={(endDay) => set({ endDay })} />}
            {f.kind === "SICK" && <>
              <Field label="Días que ya llevaba" type="number" step="1" value={f.priorDays} onChange={(priorDays) => set({ priorDays })} hint="Solo si es prórroga de otra incapacidad." />
              <Field label="La empresa completa hasta (%)" type="number" max={100} value={f.percent} onChange={(percent) => set({ percent })} hint="Vacío: solo lo que ordena la ley." />
            </>}
          </Two>
        )}
        {vacation && until && <p className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-gray-800">Van hasta el {formatDay(until.endDay)} ({until.calendarDays} días calendario). Vuelve el {formatDay(until.returns)}.</p>}
        {shape && <Field label={f.kind === "DISCOUNT" ? "Por qué es" : "Detalle (opcional)"} required={f.kind === "DISCOUNT"} maxLength={200} value={f.note} onChange={(note) => set({ note })} hint={shape === "MONEY" ? "Sale en el desprendible." : undefined} />}
        {f.kind === "DISCOUNT" && <p className="text-xs text-gray-600">Los descuentos necesitan la autorización escrita del trabajador.</p>}
      </form>
    </Modal>
  )
}
