"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Check, Field, PayrollPage, TABLE, Two, useLoad } from "@/components/payroll-parts"
import { LABEL, SelectField } from "@/components/party-fields"
import { CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle } from "@/components/purchase-parts"
import { SearchPicker } from "@/components/search-picker"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorText } from "@/lib/payroll"
import { pesos } from "@/lib/sales-documents"

type Value = { key: string; name: string; unit: "MONEY" | "PERCENT" | "NUMBER"; current: number; history: { day: string; value: number; ownId: number | null }[] }
type Settings = {
  exoneration: "AUTO" | "YES" | "NO"; saturdayWorkday: boolean; pensionOnUnpaid: boolean; postEntries: boolean; exonerated: { value: boolean; why: string }; withAccounting: boolean; values: Value[]
  tables: Record<"healthEmployee" | "solidarity" | "withholding", { day: string; rows: (number | boolean | null)[][] }[]>
  accountList: { id: string; code: string; name: string }[]; chosen: { key: string; name: string; group: string; code: string; accountId: string | null; usesId: string | null }[]
}
const number = (v: number) => v.toLocaleString("es-CO", { maximumFractionDigits: 4 })
const show = (v: number, unit: Value["unit"]) => (unit === "MONEY" ? pesos(v) : unit === "PERCENT" ? `${number(v)} %` : number(v))
const TABLE_NAMES = { healthEmployee: "Salud del trabajador", solidarity: "Fondo de solidaridad pensional", withholding: "Retención en la fuente" }

export default function PayrollSettingsPage() {
  const manage = useCan()("payroll.manage")
  const { data, error, reload } = useLoad<Settings>("payroll/settings")
  const [f, setF] = useState<Settings | null>(null)
  const [accounts, setAccounts] = useState<Record<string, string>>({})
  const [value, setValue] = useState<Value | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (data) { setF(data); setAccounts(Object.fromEntries(data.chosen.filter((c) => c.accountId).map((c) => [c.key, c.accountId!]))) } }, [data])
  if (!f || !data) return <PayrollPage>{error ? <ErrorBox>{error}</ErrorBox> : <Empty>Cargando...</Empty>}</PayrollPage>

  const save = async (body: object) => {
    setBusy(true)
    try { await apiJson("payroll/settings", { method: "PUT", body: JSON.stringify(body) }); toast.success("Ajustes guardados"); await reload() } catch (err) { toast.error(errorText(err)) } finally { setBusy(false) }
  }
  const removeRule = async (id: number) => {
    if (!window.confirm("¿Borrar este valor? Vuelve a regir el de la ley.")) return
    try { await apiJson(`payroll/rules/${id}`, { method: "DELETE" }); toast.success("Valor borrado"); setValue(null); reload() } catch (err) { toast.error(errorText(err)) }
  }
  const groups = [...new Set(data.chosen.map((c) => c.group))]

  return (
    <PayrollPage>
      <PageTitle title="Ajustes de nómina" about="Cómo liquida tu empresa y con qué valores." />
      <section className={`${CARD} p-5 space-y-4`}>
        <h2 className="font-bold text-gray-900">Tu empresa</h2>
        <SelectField label="Exoneración de aportes (salud, SENA e ICBF)" value={f.exoneration} options={[["AUTO", "Que Bi360 lo decida"], ["YES", "Está exonerada"], ["NO", "No está exonerada"]]} onChange={(v) => v && setF({ ...f, exoneration: v as Settings["exoneration"] })}
          hint={`Hoy se calcula ${data.exonerated.value ? "con" : "sin"} exoneración. ${data.exonerated.why}.`} />
        <p className="text-sm text-gray-700">Las entidades sin ánimo de lucro que no declaran renta y las del régimen especial no están exoneradas: confírmalo con tu contador.</p>
        <Check label="El sábado es día hábil para vacaciones" checked={f.saturdayWorkday} disabled={!manage} onChange={(saturdayWorkday) => setF({ ...f, saturdayWorkday })} hint="Quítalo si en la empresa no se trabaja los sábados." />
        <Check label="Pagar la pensión de la empresa en licencias no remuneradas" checked={f.pensionOnUnpaid} disabled={!manage} onChange={(pensionOnUnpaid) => setF({ ...f, pensionOnUnpaid })} />
        {data.withAccounting && <Check label="Hacer los comprobantes contables" checked={f.postEntries} disabled={!manage} onChange={(postEntries) => setF({ ...f, postEntries })} hint="Al aprobar, pagar o entregar un préstamo. Quítalo si tu contador registra la nómina por aparte." />}
        {manage && <Button className={PRIMARY} disabled={busy} onClick={() => save({ exoneration: f.exoneration, saturdayWorkday: f.saturdayWorkday, pensionOnUnpaid: f.pensionOnUnpaid, postEntries: f.postEntries })}>Guardar</Button>}
      </section>

      <section className={`${CARD} overflow-hidden`}>
        <div className="p-5 pb-3"><h2 className="font-bold text-gray-900">Valores de ley</h2><p className="text-sm text-gray-600">Bi360 ya los trae, cada uno con su fecha. Si uno cambia, agrega el nuevo: lo aprobado no se mueve.</p></div>
        <table className={TABLE}><tbody>
          {data.values.map((v) => {
            const next = v.history.find((h) => h.day > today())
            return <tr key={v.key}><td>{v.name}{next && <p className="text-xs text-gray-600">Desde el {formatDay(next.day)}: {show(next.value, v.unit)}</p>}</td><td className="text-right font-semibold tabular-nums whitespace-nowrap">{show(v.current, v.unit)}</td><td className="text-right"><button type="button" className={LINK} onClick={() => setValue(v)}>{manage ? "Cambiar" : "Ver"}</button></td></tr>
          })}
        </tbody></table>
      </section>

      <section className={`${CARD} p-5 space-y-3`}>
        <h2 className="font-bold text-gray-900">Tablas</h2>
        {(Object.keys(TABLE_NAMES) as (keyof typeof TABLE_NAMES)[]).map((key) => data.tables[key].map((t) => (
          <details key={key + t.day} className="rounded-xl border border-gray-200 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold text-gray-900">{TABLE_NAMES[key]}, desde el {formatDay(t.day)}</summary>
            <ul className="mt-2 space-y-1 text-gray-700">
              {t.rows.map((r, i) => {
                if (key === "withholding") return <li key={i}>Más de {number(Number(r[0]))} UVT: {number(Number(r[1]))} %{Number(r[2]) ? ` más ${number(Number(r[2]))} UVT` : ""}</li>
                const from = i ? Number(t.rows[i - 1][0]) : key === "solidarity" ? 4 : 0
                return <li key={i}>{r[0] === null ? (from ? `Más de ${from} salarios mínimos` : "Todos") : from ? `De ${from} a ${r[0]} salarios mínimos` : `Hasta ${r[0]} salarios mínimos`}: {number(Number(r[1]))} %</li>
              })}
            </ul>
          </details>
        )))}
      </section>

      {data.withAccounting && f.postEntries && (
        <section className={`${CARD} p-5 space-y-4`}>
          <div><h2 className="font-bold text-gray-900">Cuentas contables</h2><p className="text-sm text-gray-600">Si dejas la sugerida, Bi360 la crea cuando haga falta. Cámbiala solo si tu contador usa otra.</p></div>
          {groups.map((g) => (
            <details key={g} className="rounded-xl border border-gray-200 px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-gray-900">{g}</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
                {data.chosen.filter((c) => c.group === g).map((c) => (
                  <div key={c.key}><label htmlFor={c.key} className={LABEL}>{c.name}</label>
                    {manage ? <SearchPicker id={c.key} value={accounts[c.key] ?? c.usesId ?? ""} placeholder={`${c.code} (se crea sola)`} onSelect={(accountId) => setAccounts((a) => ({ ...a, [c.key]: accountId }))} options={data.accountList.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))} />
                      : <p className="text-sm">{data.accountList.find((a) => a.id === c.usesId)?.code ?? c.code}</p>}
                    {accounts[c.key] && manage && <button type="button" className={`${LINK} text-xs mt-1`} onClick={() => setAccounts(({ [c.key]: _, ...rest }) => rest)}>Volver a la sugerida ({c.code})</button>}
                  </div>
                ))}
              </div>
            </details>
          ))}
          {manage && <Button className={PRIMARY} disabled={busy} onClick={() => save({ accounts })}>Guardar cuentas</Button>}
        </section>
      )}
      {value && <ValueDialog value={value} manage={manage} onRemove={removeRule} onClose={() => setValue(null)} onSaved={() => { setValue(null); reload() }} />}
    </PayrollPage>
  )
}

function ValueDialog({ value, manage, onClose, onSaved, onRemove }: { value: Value; manage: boolean; onClose: () => void; onSaved: () => void; onRemove: (id: number) => void }) {
  const [amount, setAmount] = useState("")
  const [day, setDay] = useState(`${Number(today().slice(0, 4)) + 1}-01-01`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try { await apiJson("payroll/rules", { method: "POST", body: JSON.stringify({ key: value.key, value: amount, day }) }); toast.success("Valor guardado"); onSaved() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={value.name} busy={busy} onClose={onClose} footer={manage && <><ErrorBox>{error}</ErrorBox><ModalButtons form="rule" busy={busy} onClose={onClose} label="Guardar" /></>}>
      <ul className="divide-y divide-gray-100 border border-gray-200 rounded-xl text-sm">
        {value.history.map((h) => <li key={h.day} className="flex justify-between gap-3 px-3 py-2.5"><span>Desde el {formatDay(h.day)}</span><span className="flex gap-4"><b className="tabular-nums">{show(h.value, value.unit)}</b>{h.ownId && manage && <button type="button" className={LINK} onClick={() => onRemove(h.ownId!)}>Borrar</button>}</span></li>)}
      </ul>
      {manage && <form id="rule" onSubmit={submit}><Two><Field label="Valor nuevo" type="number" required value={amount} onChange={setAmount} /><Field label="Desde" type="date" required value={day} onChange={setDay} /></Two></form>}
    </Modal>
  )
}
