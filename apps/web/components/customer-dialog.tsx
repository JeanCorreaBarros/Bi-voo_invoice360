"use client"

import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { FIELD, LABEL, PartyFields, emptyParty, missingCustomerData, partyFrom, type PartyExtra } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"

export type CustomerRecord = Partial<Record<keyof PartyExtra | "dv", string | null>> & {
  id: string; name: string; nit: string | null; email: string | null; phone: string | null; address: string | null
  active?: boolean; createdAt?: string
}

const empty = { name: "", nit: "", email: "", phone: "", address: "", ...emptyParty }

/**
 * Crear o editar un cliente con todo lo que pide la factura electrónica. Con
 * ella encendida en Configuración los datos son obligatorios; si no, se puede
 * guardar y completar después.
 */
export function CustomerDialog({ open, customer, onClose, onSaved, remaining = 0, onSkip }: {
  open: boolean; customer?: CustomerRecord | null; onClose: () => void; onSaved: (c: CustomerRecord) => void
  /** Al completar varios seguidos: cuántos quedan después de este. */
  remaining?: number; onSkip?: () => void
}) {
  const [form, setForm] = useState(empty)
  const [required, setRequired] = useState(true)
  const [saving, setSaving] = useState(false)
  const [missing, setMissing] = useState<string[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open) return
    setError(""); setMissing([])
    setForm(customer
      ? { name: customer.name, nit: customer.nit ?? "", email: customer.email ?? "", phone: customer.phone ?? "", address: customer.address ?? "", ...partyFrom(customer) }
      : empty)
    apiJson("customers/requirements").then((r) => setRequired(r.required)).catch(() => {})
  }, [open, customer])

  const set = (patch: Partial<typeof empty>) => { setForm((f) => ({ ...f, ...patch })); setMissing([]); setError("") }

  const save = async (allowIncomplete: boolean) => {
    if (!form.name.trim()) { setError("Escribe el nombre o la razón social"); return }
    const lacks = missingCustomerData(form)
    if (lacks.length && !allowIncomplete) { setMissing(lacks); return }
    setSaving(true); setError("")
    try {
      onSaved(await apiJson(customer ? `customers/${customer.id}` : "customers", { method: customer ? "PUT" : "POST", body: JSON.stringify(form) }))
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar") }
    finally { setSaving(false) }
  }

  const mark = (label: string) => missing.includes(label) ? " border-red-400 bg-red-50" : ""
  const input = (key: "name" | "nit" | "email" | "phone" | "address", label: string, type = "text", need?: string) => (
    <div>
      <label htmlFor={`cu-${key}`} className={LABEL}>{label}{need && <span className="text-red-600" aria-hidden> *</span>}</label>
      <input id={`cu-${key}`} type={type} value={form[key]} aria-required={Boolean(need)} aria-invalid={Boolean(need && missing.includes(need))}
        onChange={(e) => set({ [key]: e.target.value })} className={FIELD + (need ? mark(need) : "")} />
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-xl max-h-[calc(100dvh-2rem)] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-gray-100 text-left pr-12">
          <DialogTitle>{customer ? `Editar ${customer.name}` : "Nuevo cliente"}</DialogTitle>
          <DialogDescription>
            {remaining > 0 ? `Después de este quedan ${remaining} por completar.` : "Los campos con * los exige la DIAN en la factura electrónica."}
          </DialogDescription>
        </DialogHeader>
        <form id="customer-form" noValidate className="flex-1 overflow-y-auto px-5 py-5 space-y-4"
          onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); save(false) }}>
          {input("name", "Nombre completo o razón social", "text", "nombre")}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {input("nit", "NIT o cédula", "text", "número de documento")}
            {input("phone", "Teléfono", "tel")}
          </div>
          {input("email", "Correo donde recibe la factura", "email", "correo")}
          {input("address", "Dirección", "text", "dirección")}
          <PartyFields nit={form.nit} value={form} onChange={set} missing={missing} required />
        </form>
        <div className="px-5 py-4 border-t border-gray-100 bg-gray-50 space-y-3">
          {missing.length > 0 && <p role="alert" className="text-sm text-red-700">Falta: {missing.join(", ")}.</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter className="gap-2">
            {onSkip && remaining > 0
              ? <Button type="button" variant="outline" disabled={saving} onClick={onSkip}>Saltar</Button>
              : <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>}
            {missing.length > 0 && !required && (
              <Button type="button" variant="outline" disabled={saving} onClick={() => save(true)}>Guardar y completar después</Button>
            )}
            <Button type="submit" form="customer-form" disabled={saving} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,22%)] text-white">
              {saving ? "Guardando..." : remaining > 0 ? "Guardar y seguir" : customer ? "Guardar cambios" : "Crear cliente"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
