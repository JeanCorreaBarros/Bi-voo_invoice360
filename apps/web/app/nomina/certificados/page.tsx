"use client"

import { useState } from "react"
import toast from "react-hot-toast"
import { FileText, Mail } from "lucide-react"
import { Field, Notice, PayrollPage, useLoad } from "@/components/payroll-parts"
import { SelectField } from "@/components/party-fields"
import { CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorText } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type Row = { employeeId: number; name: string; document: string; email: string | null; boxes: Record<string, number>; total: number; before: Record<string, number>; unpaid: number; opening: string | null; emailedAt: string | null; emailedTo: string | null }
type List = { year: number; ended: boolean; boxes: { box: number; name: string }[]; rows: Row[] }
// Las que usa una empresa corriente; las demás siguen a mano en «Otras casillas».
const COMMON = [36, 41, 42, 46, 47, 49, 53, 54, 60]

export default function CertificatesPage() {
  const manage = useCan()("payroll.manage")
  const now = Number(today().slice(0, 4))
  // Hasta julio se expiden los del año que terminó.
  const [year, setYear] = useState(String(today().slice(5, 7) <= "07" ? now - 1 : now))
  const { data, error, reload } = useLoad<List>(`payroll/certificates/${year}`)
  const [editing, setEditing] = useState<Row | null>(null)
  const [mailing, setMailing] = useState<Row | null>(null)
  const [busy, setBusy] = useState("")
  const paid = data?.rows.filter((r) => r.total > 0) ?? []
  const pendingMail = paid.filter((r) => r.email && !r.emailedAt)
  const unpaid = paid.reduce((t, r) => t + r.unpaid, 0)
  const file = async (path: string, name: string) => { setBusy(path); try { await saveFile(`payroll/certificates/${year}${path}/pdf`, name) } catch (err) { toast.error(errorText(err)) } finally { setBusy("") } }
  const mailAll = async () => {
    if (!window.confirm(`¿Enviar el certificado de ${year} a ${pendingMail.length === 1 ? "1 persona" : `${pendingMail.length} personas`}?`)) return
    let sent = 0
    const failed: string[] = []
    for (const r of pendingMail) {
      setBusy(`Enviando ${sent + 1} de ${pendingMail.length}...`)
      try { await apiJson(`payroll/certificates/${r.employeeId}/email`, { method: "POST", body: JSON.stringify({ year }) }); sent++ } catch (err) { failed.push(`${r.name}: ${errorText(err)}`); if (!sent) break }
    }
    setBusy("")
    if (sent) toast.success(sent === 1 ? "Se envió 1 certificado" : `Se enviaron ${sent} certificados`)
    if (failed.length) toast.error(failed.join("; "), { duration: 9000 })
    reload()
  }

  return (
    <PayrollPage>
      <PageTitle title="Certificados de ingresos y retenciones" about="El formulario 220 de cada empleado, para su declaración de renta.">
        {paid.length > 0 && <div className="flex flex-wrap gap-2">
          {manage && pendingMail.length > 0 && <Button variant="outline" disabled={Boolean(busy)} onClick={mailAll}><Mail className="h-4 w-4 mr-2" />{busy.startsWith("Enviando") ? busy : "Enviar por correo"}</Button>}
          <Button className={PRIMARY} disabled={Boolean(busy)} onClick={() => file("", `certificados_220_${year}.pdf`)}><FileText className="h-4 w-4 mr-2" />Descargar todos</Button>
        </div>}
      </PageTitle>
      <div className="max-w-xs"><SelectField label="Año gravable" value={year} options={Array.from({ length: now - 2023 }, (_, i) => [String(now - i), String(now - i)])} onChange={(v) => v && setYear(v)} /></div>
      <ErrorBox>{error}</ErrorBox>
      {data && !data.ended && <Notice>El año {year} no ha terminado: los valores van hasta hoy. Se entregan al año siguiente, en el plazo que fija el Gobierno, normalmente hasta marzo.</Notice>}
      {unpaid > 0 && <Notice>El certificado va por la fecha de pago y hay {unpaid === 1 ? "un pago sin registrar" : `${unpaid} pagos sin registrar`}: se tomó la fecha programada. Regístralos en Pagos.</Notice>}
      {!data ? !error && <Empty>Cargando...</Empty> : !data.rows.length ? <Empty>En {year} no hay empleados.</Empty> : (
        <ul className={`${CARD} divide-y divide-gray-100`}>
          {data.rows.map((r) => (
            <li key={r.employeeId} className="p-4 flex flex-wrap justify-between gap-x-4 gap-y-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-semibold text-gray-900 break-words">{r.name}</p>
                <p className="text-sm text-gray-600">{r.total > 0 ? `Ingresos ${pesos(r.total)}, retención ${pesos(r.boxes[60])}` : `Sin pagos en ${year}`}</p>
                {r.opening && <p className="text-sm text-amber-800">Se liquida en Bi360 desde el {formatDay(r.opening)}: escribe lo que se le pagó antes.</p>}
                {Object.keys(r.before).length > 0 && <p className="text-sm text-gray-600">Incluye lo que escribiste de antes de Bi360.</p>}
                {r.emailedAt && <p className="text-xs text-gray-600">Enviado el {formatDay(r.emailedAt.slice(0, 10))} a {r.emailedTo}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {r.total > 0 && <button type="button" className={LINK} disabled={Boolean(busy)} onClick={() => file(`/${r.employeeId}`, `certificado_220_${year}_${r.document}.pdf`)}>Descargar</button>}
                {r.total > 0 && manage && <button type="button" className={LINK} onClick={() => setMailing(r)}>Enviar</button>}
                {manage && <button type="button" className={LINK} onClick={() => setEditing(r)}>Pagos de antes</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && data && <BeforeDialog row={editing} list={data} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
      {mailing && <MailDialog row={mailing} year={year} onClose={() => setMailing(null)} onSent={() => { setMailing(null); reload() }} />}
    </PayrollPage>
  )
}

function BeforeDialog({ row, list, onClose, onSaved }: { row: Row; list: List; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(row.before).map(([k, v]) => [k, String(v)])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try { await apiJson(`payroll/certificates/${row.employeeId}`, { method: "PUT", body: JSON.stringify({ year: list.year, figures: f }) }); toast.success("Valores guardados"); onSaved() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  const field = ({ box, name }: List["boxes"][number]) => <Field key={box} label={`${box}. ${name}`} type="number" value={f[box] ?? ""} onChange={(v) => setF({ ...f, [box]: v })} hint={box === 59 ? "Si lo escribes, reemplaza el que calcula Bi360." : undefined} />
  return (
    <Modal open wide title={`Pagos de ${list.year} por fuera de Bi360`} about={`${row.name}. Se suman a lo que Bi360 ya tiene. Deja vacío lo que no aplica.`} busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="before" busy={busy} onClose={onClose} label="Guardar" /></>}>
      <form id="before" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:items-end">{list.boxes.filter((b) => COMMON.includes(b.box)).map(field)}</div>
        <details className="rounded-xl border border-gray-200 px-4 py-3" open={Object.keys(row.before).some((b) => !COMMON.includes(Number(b)))}>
          <summary className="cursor-pointer text-sm font-bold text-gray-900">Otras casillas</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 sm:items-end">{list.boxes.filter((b) => !COMMON.includes(b.box)).map(field)}</div>
        </details>
      </form>
    </Modal>
  )
}

function MailDialog({ row, year, onClose, onSent }: { row: Row; year: string; onClose: () => void; onSent: () => void }) {
  const [to, setTo] = useState(row.email ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try { await apiJson(`payroll/certificates/${row.employeeId}/email`, { method: "POST", body: JSON.stringify({ year, to }) }); toast.success("Certificado enviado"); onSent() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Enviar certificado" about={`${row.name}, año ${year}.`} busy={busy} onClose={onClose} footer={<><ErrorBox>{error}</ErrorBox><ModalButtons form="mail220" busy={busy} onClose={onClose} label="Enviar" working="Enviando..." /></>}>
      <form id="mail220" onSubmit={submit}><Field label="Correo" type="email" required maxLength={250} value={to} onChange={setTo} /></form>
    </Modal>
  )
}
