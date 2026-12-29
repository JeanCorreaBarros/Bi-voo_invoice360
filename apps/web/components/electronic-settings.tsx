"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { CheckCircle2, Circle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"

type Check = { label: string; ok: boolean; hint?: string | null; tab?: string; href?: string }
type Settings = { mode: string; softwareId: string | null; testSetId: string | null; hasPin: boolean; checklist: Check[] }

const MODES = [
  { value: "NONE", title: "Todavía no facturo electrónicamente", text: "Las facturas de Bi360 son un documento interno de cobro." },
  { value: "DIAN_FREE", title: "Uso la facturación gratuita de la DIAN", text: "Haces la factura en la página de la DIAN y anotas aquí su número y su CUFE. No necesitas comprar certificado: la DIAN te da uno que solo sirve en su herramienta." },
  { value: "OWN_SOFTWARE", title: "Quiero que Bi360 envíe a la DIAN", text: "En preparación: puedes ir dejando listos los datos, pero Bi360 todavía no envía. Cada empresa necesita su propio certificado digital." },
]

/** Cómo factura la empresa ante la DIAN y qué le falta para hacerlo. */
export function ElectronicSettings({ onGoTo }: { onGoTo: (tab: string) => void }) {
  const [data, setData] = useState<Settings | null>(null)
  const [form, setForm] = useState({ mode: "NONE", softwareId: "", testSetId: "", pin: "" })
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const apply = (s: Settings) => {
    setData(s)
    setForm({ mode: s.mode, softwareId: s.softwareId ?? "", testSetId: s.testSetId ?? "", pin: "" })
  }
  useEffect(() => { apiJson("electronic-invoicing/settings").then((r) => apply(r.data)).catch((e) => setError(errorText(e))) }, [])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      apply((await apiJson("electronic-invoicing/settings", { method: "PUT", body: JSON.stringify(form) })).data)
      toast.success("Configuración guardada")
    } catch (err) { toast.error(errorText(err)) }
    finally { setSaving(false) }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Cargando...</p>
  const missing = data.checklist.filter((c) => !c.ok).length

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-5">
        <fieldset className="space-y-3">
          <legend className={LABEL}>¿Cómo factura tu empresa ante la DIAN?</legend>
          {MODES.map((m) => (
            <label key={m.value} className={`flex gap-3 rounded-2xl border p-4 cursor-pointer ${form.mode === m.value ? "border-[hsl(209,79%,35%)] bg-blue-50/50" : "border-gray-200 bg-white"}`}>
              <input type="radio" name="dian-mode" checked={form.mode === m.value} onChange={() => setForm({ ...form, mode: m.value })} className="mt-1 h-4 w-4 shrink-0" />
              <span><b className="text-sm text-gray-900">{m.title}</b><span className="block text-sm text-gray-600 mt-0.5">{m.text}</span></span>
            </label>
          ))}
        </fieldset>
        {form.mode === "OWN_SOFTWARE" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="dian-software" className={LABEL}>Identificador del software</label>
              <input id="dian-software" value={form.softwareId} onChange={(e) => setForm({ ...form, softwareId: e.target.value })} className={FIELD} autoComplete="off" />
              <p className="text-xs text-gray-500 mt-1">Te lo da la DIAN al registrar el modo «Software propio».</p>
            </div>
            <div>
              <label htmlFor="dian-pin" className={LABEL}>PIN del software</label>
              <input id="dian-pin" type="password" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} className={FIELD} autoComplete="new-password"
                placeholder={data.hasPin ? "Guardado. Escribe otro para cambiarlo" : ""} />
              <p className="text-xs text-gray-500 mt-1">El que escribiste al registrarlo. Se guarda cifrado.</p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="dian-test" className={LABEL}>Identificador del set de pruebas</label>
              <input id="dian-test" value={form.testSetId} onChange={(e) => setForm({ ...form, testSetId: e.target.value })} className={FIELD} autoComplete="off" />
            </div>
          </div>
        )}
        <Button type="submit" disabled={saving} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">{saving ? "Guardando..." : "Guardar"}</Button>
      </form>

      {data.checklist.length > 0 && (
        <section className="border-t border-gray-100 pt-5">
          <h3 className="text-sm font-bold text-gray-900">{missing ? `Te ${missing === 1 ? "falta 1 cosa" : `faltan ${missing} cosas`}` : "Los datos están completos"}</h3>
          <ul className="mt-3 space-y-3">
            {data.checklist.map((c) => (
              <li key={c.label} className="flex items-start gap-2.5 text-sm">
                {c.ok ? <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" aria-label="Listo" /> : <Circle className="h-5 w-5 text-amber-500 shrink-0" aria-label="Falta" />}
                <div className="min-w-0 flex-1">
                  <p className="text-gray-900">{c.label}</p>
                  {!c.ok && c.hint && <p className="text-gray-600">{c.hint}</p>}
                </div>
                {!c.ok && c.tab && <button type="button" onClick={() => onGoTo(c.tab!)} className="font-semibold text-[hsl(209,79%,35%)] hover:underline shrink-0">Completar</button>}
                {!c.ok && c.href && <Link href={c.href} className="font-semibold text-[hsl(209,79%,35%)] hover:underline shrink-0">Completar</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
