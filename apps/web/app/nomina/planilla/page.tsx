"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Download } from "lucide-react"
import { Field, MonthField, Notice, PayrollPage, TABLE, Two, useLoad } from "@/components/payroll-parts"
import { SelectField } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, PRIMARY, PageTitle, saveFile } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { errorText, lastMonth, monthName } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type Missing = { field: string; text: string }
type Row = { employeeId: number; contractId: number; name: string; document: string; days: number; ibc: number; missing: Missing[]; total: number; health: number; pension: number; arl: number; family: number; parafiscal: number; news: string[] }
type Written = { key: string; kind: "EPS" | "AFP" | "CCF"; kindName: string; name: string; code: string | null; chosen: boolean }
type Pila = {
  month: string; arl: string | null; arlCode: string | null; riskActivities: Record<string, string>; riskClasses: number[]; entities: Record<"EPS" | "AFP" | "ARL" | "CCF", { code: string; name: string }[]>; written: Written[]
  general: Missing[]; review: { level: string; text: string }[]; ready: boolean; total: number; rows: Row[]
}
const placeOf = (m: Missing, r: Row) => (m.field === "novelties" ? "/nomina/novedades" : m.field === "runs" ? "/nomina" : ["employee", "contract"].includes(m.field) ? `/nomina/empleados/${r.employeeId}` : null)
// De la empresa, no de la persona: se dicen una sola vez.
const SHARED = ["company", "risk"]
const PARTS: [keyof Pick<Row, "health" | "pension" | "arl" | "family" | "parafiscal">, string][] = [["health", "Salud"], ["pension", "Pensión"], ["arl", "ARL"], ["family", "Caja"], ["parafiscal", "SENA e ICBF"]]

function Planilla() {
  const wanted = useSearchParams().get("mes")
  const manage = useCan()("payroll.manage")
  const [month, setMonth] = useState(wanted && /^20\d{2}-\d{2}$/.test(wanted) ? wanted : lastMonth())
  const { data, error, reload } = useLoad<Pila>(month ? `payroll/pila/${month}` : null)
  const [busy, setBusy] = useState(false)
  const download = async () => { setBusy(true); try { await saveFile(`payroll/pila/${month}/file`, `PILA_${month}.txt`) } catch (err) { toast.error(errorText(err)) } finally { setBusy(false) } }

  const shared = data ? [...new Set([...data.general, ...data.rows.flatMap((r) => r.missing.filter((m) => SHARED.includes(m.field)))].map((m) => m.text))] : []
  const personal = data?.rows.some((r) => r.missing.some((m) => !SHARED.includes(m.field)))

  return (
    <>
      <PageTitle title="Planilla de aportes" about="El archivo para subir a tu operador (Aportes en Línea, SOI, Mi Planilla, Asopagos u otro).">
        {data && data.rows.length > 0 && <Button className={PRIMARY} disabled={!data.ready || busy} onClick={download}><Download className="h-4 w-4 mr-2" />{busy ? "Preparando..." : "Descargar archivo"}</Button>}
      </PageTitle>
      <MonthField value={month} onChange={setMonth} />
      <ErrorBox>{error}</ErrorBox>
      {!data ? !error && <Empty>Cargando...</Empty> : !data.rows.length ? <Empty>No hay nóminas aprobadas en {monthName(month).toLowerCase()}.</Empty> : <>
        {data.review.map((r) => <Notice key={r.text}>{r.text}.</Notice>)}
        {!data.ready && <Notice><b>Todavía no se puede descargar.</b> {shared.length > 0 && `Falta ${shared.join(", ")}. `}{personal && "Completa lo que está en rojo en cada persona."}</Notice>}
        <Codes key={JSON.stringify([data.arl, data.riskActivities, data.written])} data={data} manage={manage} onSaved={reload} />
        <section className={`${CARD} overflow-hidden`}>
          <div className="p-5 pb-3 flex flex-wrap justify-between gap-2"><h2 className="font-bold text-gray-900">{data.rows.length === 1 ? "1 persona" : `${data.rows.length} personas`}</h2><p className="text-sm text-gray-700">Total de la planilla: <b className="tabular-nums">{pesos(data.total)}</b></p></div>
          <table className={`${TABLE} hidden lg:table`}>
            <thead className="bg-gray-50"><tr><th>Persona</th><th className="!text-right">Días</th><th className="!text-right">Base</th>{PARTS.map(([k, n]) => <th key={k} className="!text-right">{n}</th>)}<th className="!text-right">Total</th></tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={r.contractId}><td><Person row={r} /></td><td className="text-right">{r.days}</td><td className="text-right tabular-nums">{pesos(r.ibc)}</td>{PARTS.map(([k]) => <td key={k} className="text-right tabular-nums">{pesos(r[k])}</td>)}<td className="text-right font-semibold tabular-nums">{pesos(r.total)}</td></tr>
            ))}</tbody>
          </table>
          <ul className="lg:hidden divide-y divide-gray-100">{data.rows.map((r) => (
            <li key={r.contractId} className="p-4 space-y-2"><Person row={r} />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">{([["Días", String(r.days)], ["Base", pesos(r.ibc)], ...PARTS.map(([k, n]) => [n, pesos(r[k])]), ["Total", pesos(r.total)]] as [string, string][]).map(([n, v]) => <div key={n} className="flex justify-between gap-2"><dt className="text-gray-600">{n}</dt><dd className="tabular-nums font-medium">{v}</dd></div>)}</dl></li>
          ))}</ul>
        </section>
        <p className="text-sm text-gray-600">La planilla redondea cada aporte hacia arriba, a cientos, y el operador suma la mora si se paga tarde. Cuando la pagues, regístrala en <Link href="/nomina/pagos" className={LINK}>Pagos</Link> por el valor que te cobró.</p>
      </>}
    </>
  )
}

const Person = ({ row: r }: { row: Row }) => (
  <div className="min-w-40">
    <p className="font-semibold text-gray-900 break-words">{r.name}</p>
    {r.news.length > 0 && <p className="text-xs text-gray-600">{[...new Set(r.news)].join(", ")}</p>}
    {r.missing.filter((m) => !SHARED.includes(m.field)).map((m) => { const href = placeOf(m, r); return <p key={m.text} className="text-sm text-red-700">Falta {m.text}. {href && <Link href={href} className={LINK}>Completar</Link>}</p> })}
  </div>
)

/** Lo que la planilla pide de la empresa y Bi360 no puede saber por el nombre. */
function Codes({ data, manage, onSaved }: { data: Pila; manage: boolean; onSaved: () => void }) {
  const [arl, setArl] = useState(data.arl ?? "")
  const [activities, setActivities] = useState(data.riskActivities)
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [other, setOther] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const pending = !data.arlCode || data.riskClasses.some((r) => !data.riskActivities[r]) || data.written.some((w) => !w.code)
  const [open, setOpen] = useState(pending)
  useEffect(() => { if (pending) setOpen(true) }, [pending])
  const nameOf = (w: Written) => data.entities[w.kind].find((e) => e.code === w.code)?.name
  const arlNames = data.entities.ARL.map((e) => [e.name, e.name])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try { await apiJson("payroll/pila/settings", { method: "PUT", body: JSON.stringify({ arl, riskActivities: activities, entityCodes: codes }) }); toast.success("Datos guardados"); onSaved() } catch (err) { toast.error(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <details className={`${CARD} p-5`} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-bold text-gray-900">Datos de la planilla {pending ? <Badge tone="amber">Por completar</Badge> : <Badge tone="green">Completos</Badge>}</summary>
      <form onSubmit={submit} className="space-y-5 pt-4">
        <fieldset disabled={!manage} className="space-y-5 min-w-0">
          <SelectField label="ARL de la empresa" value={arl} options={arlNames} onChange={setArl} />
          <div className="space-y-3">
            <p className="text-sm text-gray-700">Actividad económica ante la ARL: son 7 números y los trae el certificado de afiliación. El primero es la clase de riesgo.</p>
            <Two>{data.riskClasses.map((r) => <Field key={r} label={`Actividad de la clase ${r}`} inputMode="numeric" maxLength={7} placeholder={`${r}000000`} value={activities[r] ?? ""} onChange={(v) => setActivities({ ...activities, [r]: v.replace(/\D/g, "") })} />)}</Two>
          </div>
          <div className="space-y-3">
            <p className="text-sm text-gray-700">Con qué código va cada entidad. Bi360 reconoce las más comunes por su nombre: revisa que sean.</p>
            <ul className="space-y-3">{data.written.map((w) => {
              const value = codes[w.key] ?? w.code ?? ""
              return (
                <li key={w.key} className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 sm:items-end">
                  <SelectField label={`${w.kindName}: ${w.name}`} value={other[w.key] ? "OTHER" : value} options={[...data.entities[w.kind].map((x) => [x.code, `${x.name} (${x.code})`]), ["OTHER", "Otra: escribir el código"]]} onChange={(v) => { setOther({ ...other, [w.key]: v === "OTHER" }); setCodes({ ...codes, [w.key]: v === "OTHER" ? "" : v }) }} />
                  {other[w.key] ? <Field label="Código" maxLength={6} value={codes[w.key] ?? ""} onChange={(v) => setCodes({ ...codes, [w.key]: v.toUpperCase() })} /> : w.code && !w.chosen && !codes[w.key] && <p className="text-xs text-gray-600 sm:pb-3">Bi360 la reconoció como {nameOf(w)}.</p>}
                </li>
              )
            })}</ul>
          </div>
        </fieldset>
        {manage && <Button type="submit" className={PRIMARY} disabled={busy}>{busy ? "Guardando..." : "Guardar"}</Button>}
      </form>
    </details>
  )
}

export default function PilaPage() {
  return <PayrollPage><Suspense fallback={<Empty>Cargando...</Empty>}><Planilla /></Suspense></PayrollPage>
}
