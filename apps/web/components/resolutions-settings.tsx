"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { useHasModule } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"

type Resolution = {
  id: number; kind: string; prefix: string; currentNumber: number; fromNumber: number; toNumber: number; active: boolean
  resolutionNumber: string | null; resolutionDate: string | null; validFrom: string | null; validTo: string | null; technicalKey: string | null
}

const EMPTY = { kind: "INVOICE", prefix: "", fromNumber: "1", toNumber: "5000", resolutionNumber: "", resolutionDate: "", validFrom: "", validTo: "", technicalKey: "", active: true }
const day = (iso: string | null) => iso?.slice(0, 10) ?? ""

function warning(r: Resolution): string | null {
  if (!r.active) return null
  const left = r.toNumber - Math.max(r.currentNumber, r.fromNumber - 1)
  if (left <= 0) return "Se acabaron los números autorizados"
  if (r.validTo) {
    const days = Math.round((Date.parse(day(r.validTo)) - Date.parse(today())) / 86400000)
    if (days < 0) return `Se venció el ${formatDay(r.validTo)}: pide una nueva en la DIAN`
    if (days <= 30) return `Se vence el ${formatDay(r.validTo)} (${days === 0 ? "hoy" : `en ${days} ${days === 1 ? "día" : "días"}`})`
  }
  if (left <= 50) return `Quedan solo ${left} números`
  return null
}

/** Prefijos y autorizaciones de numeración de la DIAN. */
export function ResolutionsSettings() {
  const hasDocuments = useHasModule("documents")
  const hasPos = useHasModule("pos")
  const uses = [["INVOICE", "Facturas"], ...(hasPos ? [["POS", "Tiquetes POS electrónicos"]] : []), ...(hasDocuments ? [["SUPPORT", "Documentos soporte (compras a quien no factura)"]] : [])]
  const [items, setItems] = useState<Resolution[] | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<Resolution | "new" | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  const load = () => apiJson("resolutions").then(setItems).catch((e) => setError(errorText(e)))
  useEffect(() => { load() }, [])

  const open = (r: Resolution | "new") => {
    setForm(r === "new" ? EMPTY : {
      kind: r.kind, prefix: r.prefix, fromNumber: String(r.fromNumber), toNumber: String(r.toNumber), active: r.active,
      resolutionNumber: r.resolutionNumber ?? "", technicalKey: r.technicalKey ?? "",
      resolutionDate: day(r.resolutionDate), validFrom: day(r.validFrom), validTo: day(r.validTo),
    })
    setEditing(r)
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiJson(editing === "new" ? "resolutions" : `resolutions/${(editing as Resolution).id}`, {
        method: editing === "new" ? "POST" : "PUT", body: JSON.stringify(form),
      })
      toast.success("Numeración guardada")
      setEditing(null)
      load()
    } catch (err) { toast.error(errorText(err)) }
    finally { setSaving(false) }
  }

  const input = (key: Exclude<keyof typeof EMPTY, "active" | "kind">, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`res-${key}`} className={LABEL}>{label}</label>
      <input id={`res-${key}`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={FIELD} {...props} />
    </div>
  )

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!items) return <p className="text-sm text-gray-500">Cargando...</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-600 max-w-xl">Con qué prefijo y números facturas{hasPos && ", haces tiquetes"}{hasDocuments && " y documentos soporte"}. Copia los datos de la autorización de numeración que te entrega la DIAN.</p>
        <Button onClick={() => open("new")} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"><Plus className="h-4 w-4 mr-1.5" />Nueva numeración</Button>
      </div>

      {items.length === 0 && <p className="py-8 text-center text-sm text-gray-500">Todavía no hay numeraciones. Sin una no se puede facturar.</p>}
      <ul className="space-y-3">
        {items.map((r) => {
          const alert = warning(r)
          return (
            <li key={r.id} className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-gray-900">{r.prefix}
                    <span className={`ml-2 px-2 py-0.5 rounded-full text-xs font-semibold ${r.active ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"}`}>{r.active ? "Activa" : "Inactiva"}</span>
                    {r.kind === "SUPPORT" && <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">Documento soporte</span>}
                    {r.kind === "POS" && <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">Tiquetes POS</span>}
                  </p>
                  <p className="text-sm text-gray-600 mt-1">Del {r.fromNumber} al {r.toNumber}. Sigue {r.kind === "INVOICE" ? "la" : "el"} {r.prefix}-{Math.max(r.currentNumber + 1, r.fromNumber)}.</p>
                  <p className="text-sm text-gray-600">
                    {r.resolutionNumber
                      ? <>Autorización {r.resolutionNumber}{r.resolutionDate && ` del ${formatDay(r.resolutionDate)}`}{r.validTo && `, vigente hasta ${formatDay(r.validTo)}`}</>
                      : "Falta el número de autorización de la DIAN"}
                  </p>
                  {alert && <p className="text-sm font-semibold text-amber-700 mt-1">{alert}</p>}
                </div>
                <Button variant="outline" size="sm" onClick={() => open(r)} aria-label={`Editar ${r.prefix}`}><Pencil className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Editar</span></Button>
              </div>
            </li>
          )
        })}
      </ul>

      <Dialog open={!!editing} onOpenChange={(o) => !o && !saving && setEditing(null)}>
        <DialogContent className="bg-white sm:max-w-xl max-h-[calc(100vh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Nueva numeración" : `Numeración ${form.prefix}`}</DialogTitle>
            <DialogDescription>El número, las fechas y la clave técnica están en la autorización de la DIAN. Si aún no la tienes, déjalos en blanco.</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            {(editing === "new" || (editing && editing.currentNumber < editing.fromNumber)) && uses.length > 1 && <SelectField label="¿Para qué es?" value={form.kind} options={uses} onChange={(kind) => setForm({ ...form, kind: kind || "INVOICE" })} />}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {input("prefix", "Prefijo", { required: true, maxLength: 10, placeholder: "FV" })}
              {input("fromNumber", "Desde", { required: true, type: "number", min: 1 })}
              {input("toNumber", "Hasta", { required: true, type: "number", min: 1 })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {input("resolutionNumber", "Número de autorización", { inputMode: "numeric", placeholder: "18764000001234" })}
              {input("resolutionDate", "Fecha de la autorización", { type: "date" })}
              {input("validFrom", "Vigente desde", { type: "date" })}
              {input("validTo", "Vigente hasta", { type: "date" })}
            </div>
            {form.kind === "INVOICE" && input("technicalKey", "Clave técnica (opcional)", { autoComplete: "off" })}
            {editing !== "new" && (
              <label className="flex items-center gap-2 text-sm text-gray-800">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4" />
                Activa: se puede usar
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={saving}>Cancelar</Button>
              <Button type="submit" disabled={saving} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">{saving ? "Guardando..." : "Guardar"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
