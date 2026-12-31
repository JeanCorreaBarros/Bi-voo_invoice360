"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState } from "react"
import toast from "react-hot-toast"
import { FileUp, Search, UserPlus } from "lucide-react"
import { EmployeeForm } from "@/components/employee-form"
import { PayrollPage, TABLE, useLoad } from "@/components/payroll-parts"
import { FIELD } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, PRIMARY, PageTitle, Tabs, saveFile, useDelayed } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { api, apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { errorText, type EmployeeRow, type Options } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type List = { data: EmployeeRow[]; counts: { active: number; ended: number }; raise: { day: string; minWage: number; count: number } | null }

export default function EmployeesPage() {
  const manage = useCan()("payroll.manage")
  const router = useRouter()
  const [status, setStatus] = useState<"ACTIVE" | "ENDED">("ACTIVE")
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState<"" | "new" | "import">("")
  const [busy, setBusy] = useState(false)
  const { data, error, loading, reload } = useLoad<List>(`payroll/employees?status=${status}&search=${encodeURIComponent(useDelayed(search))}`)
  const { data: options } = useLoad<Options>("payroll/options")

  const raise = async () => {
    if (!data?.raise || !window.confirm(`¿Subir a ${pesos(data.raise.minWage)} a quienes ganan menos del mínimo, desde el ${formatDay(data.raise.day)}? A quien trabaja menos horas se le sube en proporción.`)) return
    setBusy(true)
    try {
      const { data: done } = await apiJson("payroll/employees/raise", { method: "POST", body: JSON.stringify({ day: data.raise.day }) })
      toast.success(done.count === 1 ? "Se subió 1 sueldo" : `Se subieron ${done.count} sueldos`)
      reload()
    } catch (err) { toast.error(errorText(err)) } finally { setBusy(false) }
  }

  return (
    <PayrollPage>
      <PageTitle title="Empleados" about="Sus datos, su contrato y dónde se les paga.">
        {manage && <>
          <Button variant="outline" onClick={() => setOpen("import")}><FileUp className="h-4 w-4 mr-2" />Subir Excel</Button>
          <Button className={PRIMARY} disabled={!options} onClick={() => setOpen("new")}><UserPlus className="h-4 w-4 mr-2" />Nuevo empleado</Button>
        </>}
      </PageTitle>
      {data?.raise && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="min-w-0 flex-1 basis-60">El salario mínimo {data.raise.day.slice(0, 4)} es {pesos(data.raise.minWage)}. {data.raise.count === 1 ? "Una persona gana" : `${data.raise.count} personas ganan`} menos.</p>
          {manage && <Button size="sm" disabled={busy} className={PRIMARY} onClick={raise}>Subir al mínimo</Button>}
        </div>
      )}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <Tabs label="Estado" value={status} onChange={setStatus} options={[["ACTIVE", `Vigentes${data ? ` (${data.counts.active})` : ""}`], ["ENDED", `Retirados${data ? ` (${data.counts.ended})` : ""}`]]} />
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-gray-500" aria-hidden />
          <input aria-label="Buscar empleado" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Busca por nombre, documento o cargo" className={`${FIELD} pl-9`} />
        </div>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!data ? loading && <Empty>Cargando...</Empty> : data.data.length === 0 ? (
        <Empty>{search ? "No hay empleados con esa búsqueda." : status === "ENDED" ? "Nadie se ha retirado." : "Crea tu primer empleado o súbelos todos desde Excel."}</Empty>
      ) : (
        <div className={`${CARD} overflow-hidden`}>
          <table className={`${TABLE} hidden md:table`}>
            <thead className="bg-gray-50"><tr><th>Empleado</th><th>Cargo</th><th>Contrato</th><th>Ingreso</th><th className="!text-right">Sueldo</th></tr></thead>
            <tbody>
              {data.data.map((e) => (
                <tr key={e.id} className="hover:bg-gray-50">
                  <td><Link href={`/nomina/empleados/${e.id}`} className={LINK}>{e.name}</Link><p className="text-xs text-gray-600">{e.document}</p></td>
                  <td>{e.contract?.position}</td><td>{e.contract?.typeName}</td><td>{formatDay(e.contract?.startDay)}</td><td className="text-right font-semibold tabular-nums">{pesos(e.contract?.salary ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="md:hidden divide-y divide-gray-100">
            {data.data.map((e) => (
              <li key={e.id}><Link href={`/nomina/empleados/${e.id}`} className="flex justify-between gap-3 p-4">
                <span className="min-w-0"><span className="block font-semibold text-gray-900 break-words">{e.name}</span><span className="block text-sm text-gray-600">{e.contract?.position}</span></span>
                <span className="font-semibold tabular-nums shrink-0">{pesos(e.contract?.salary ?? 0)}</span>
              </Link></li>
            ))}
          </ul>
        </div>
      )}
      {open === "new" && options && <EmployeeForm mode="NEW" options={options} onClose={() => setOpen("")} onSaved={(id) => router.push(`/nomina/empleados/${id}`)} />}
      {open === "import" && <ImportDialog onClose={() => setOpen("")} onDone={() => { setOpen(""); reload() }} />}
    </PayrollPage>
  )
}

type Review = { total: number; wrong: number; items: { line: number; name: string; document: string; position: string | null; salary: number | null; errors: string[] }[] }

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const send = async (path: string, chosen: File) => {
    const body = new FormData()
    body.append("file", chosen)
    return (await (await api(`payroll/employees/${path}`, { method: "POST", body })).json()).data
  }
  const choose = async (chosen?: File) => {
    if (!chosen) return
    setFile(chosen); setReview(null); setError(""); setBusy(true)
    try { setReview(await send("review", chosen)) } catch (err) { setError(errorText(err)) } finally { setBusy(false); if (input.current) input.current.value = "" }
  }
  const save = async () => {
    setBusy(true); setError("")
    try { const { count } = await send("import", file!); toast.success(count === 1 ? "Se creó 1 empleado" : `Se crearon ${count} empleados`); onDone() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open wide title="Subir empleados" about="Descarga la plantilla, llénala y súbela. Antes de guardar te mostramos lo que haya que corregir." busy={busy} onClose={onClose}
      footer={<><ErrorBox>{error}</ErrorBox><div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>
        <Button className={PRIMARY} disabled={busy || !review || review.wrong > 0} onClick={save}>{busy ? "Un momento..." : review ? `Crear ${review.total === 1 ? "1 empleado" : `${review.total} empleados`}` : "Crear empleados"}</Button>
      </div></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Button variant="outline" onClick={() => saveFile("payroll/employees/template", "plantilla_empleados.xlsx").catch((err) => setError(errorText(err)))}>Descargar plantilla</Button>
        <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>{file ? "Elegir otro archivo" : "Elegir archivo"}</Button>
        <input ref={input} type="file" accept=".xlsx,.csv,.txt" className="hidden" aria-label="Archivo de empleados" onChange={(e) => choose(e.target.files?.[0])} />
      </div>
      {file && <p className="text-sm text-gray-700 break-all">{file.name}</p>}
      {review && <>
        <p className="text-sm font-semibold">{review.wrong ? `${review.wrong} de ${review.total} filas tienen errores. Corrígelas y vuelve a subir el archivo.` : `${review.total === 1 ? "La fila está" : `Las ${review.total} filas están`} bien.`}</p>
        <ul className="divide-y divide-gray-100 border border-gray-200 rounded-xl text-sm">
          {[...review.items].sort((a, b) => b.errors.length - a.errors.length).slice(0, 100).map((i) => (
            <li key={i.line} className="px-3 py-2.5 flex justify-between gap-3">
              <div className="min-w-0"><p className="font-medium break-words">Fila {i.line}: {i.name || "sin nombre"}</p>{i.errors.length ? i.errors.map((e) => <p key={e} className="text-red-700">{e}</p>) : <p className="text-gray-600">{i.position}</p>}</div>
              {i.errors.length ? <Badge tone="red">Corregir</Badge> : <span className="tabular-nums shrink-0">{pesos(i.salary ?? 0)}</span>}
            </li>
          ))}
        </ul>
      </>}
    </Modal>
  )
}
