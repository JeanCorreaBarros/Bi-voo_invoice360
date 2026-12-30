"use client"

import { useEffect, useState } from "react"
import toast, { Toaster } from "react-hot-toast"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"

const FIELDS = [
  ["personName", "Nombre y apellido del responsable", 120, ""],
  ["companyName", "Razón social", 160, "Como aparece en el RUT"],
  ["nit", "NIT", 20, "Con su dígito de verificación, por ejemplo 900123456-8"],
  ["softwareName", "Nombre del programa", 80, ""],
] as const

/** Quién fabrica Bi360: sale en cada tiquete POS electrónico de todas las empresas. */
export default function SoftwareMakerPage() {
  const allowed = useCan()("platform.companies.manage")
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const show = (data: Record<string, string> | null) => setForm(Object.fromEntries(FIELDS.map(([key]) => [key, data?.[key] ?? (key === "softwareName" ? "Bi360" : "")])))
  useEffect(() => {
    if (allowed) apiJson("admin/software-maker").then((r) => show(r.data)).catch((e) => setError(errorText(e)))
  }, [allowed])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError("")
    try {
      show((await apiJson("admin/software-maker", { method: "PUT", body: JSON.stringify(form) })).data)
      toast.success("Datos del fabricante guardados")
    } catch (err) { setError(errorText(err)) }
    finally { setSaving(false) }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Toaster position="top-right" />
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-28 lg:pb-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Fabricante del programa</h1>
            <p className="text-sm text-gray-600">La DIAN pide estos datos en cada tiquete POS electrónico. Se escriben una sola vez y sirven para todas las empresas. En lo impreso sale «Software Bi360, desarrollado con el apoyo de…» y se aclara que cada empresa responde por los documentos que expide.</p>
          </div>
          {!allowed && <p className="text-sm text-gray-600">Tu usuario no tiene permiso para ver esta página.</p>}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {allowed && !form && !error && <p className="text-sm text-gray-500">Cargando...</p>}
          {form && (
            <form onSubmit={save} className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
              {FIELDS.map(([key, label, max, hint]) => (
                <div key={key}>
                  <label htmlFor={`maker-${key}`} className={LABEL}>{label}</label>
                  <input id={`maker-${key}`} required maxLength={max} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={FIELD} />
                  {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
                </div>
              ))}
              <Button type="submit" disabled={saving} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white">{saving ? "Guardando..." : "Guardar"}</Button>
            </form>
          )}
        </div>
      </main>
      <MobileBottomNav />
    </div>
  )
}
