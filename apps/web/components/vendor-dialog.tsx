"use client"

import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { FIELD, LABEL, VendorFields, emptyVendor, vendorFrom } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"
import type { Vendor } from "@/lib/support-documents"

const empty = { name: "", nit: "", email: "", phone: "", address: "", ...emptyVendor }

/**
 * Crear o completar al vendedor de un documento soporte. Lo que falte para la DIAN se puede dejar para después.
 * `supplier`: el proveedor de una compra o un gasto, que no necesita esos datos.
 */
export function VendorDialog({ open, vendor, start, missing = [], supplier = false, onClose, onSaved }: {
  open: boolean; vendor?: Vendor | null; start?: { name: string; nit: string }; missing?: string[]; supplier?: boolean; onClose: () => void; onSaved: (v: Vendor) => void
}) {
  const [form, setForm] = useState(empty)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const startName = start?.name ?? ""
  const startNit = start?.nit ?? ""
  useEffect(() => {
    if (!open) return
    setError("")
    setForm(vendor
      ? { name: vendor.name, nit: vendor.nit ?? "", email: vendor.email ?? "", phone: vendor.phone ?? "", address: vendor.address ?? "", ...vendorFrom(vendor) }
      : { ...empty, name: startName, nit: startNit })
  }, [open, vendor, startName, startNit])
  const set = (patch: Partial<typeof empty>) => { setForm((f) => ({ ...f, ...patch })); setError("") }

  const save = async () => {
    if (!form.name.trim() || !form.nit.trim()) return setError("Escribe el nombre y el número de documento")
    setSaving(true); setError("")
    try {
      const { data } = supplier ? { data: await apiJson(vendor ? `suppliers/${vendor.id}` : "suppliers", { method: vendor ? "PUT" : "POST", body: JSON.stringify(form) }) } : await apiJson(vendor ? `support-documents/suppliers/${vendor.id}` : "support-documents/suppliers", { method: vendor ? "PUT" : "POST", body: JSON.stringify(form) })
      onSaved(data)
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar") }
    finally { setSaving(false) }
  }
  const input = (key: "name" | "nit" | "email" | "phone" | "address", label: string, type = "text", star = false) => (
    <div>
      <label htmlFor={`ve-${key}`} className={LABEL}>{label}{star && <span className="text-red-600" aria-hidden> *</span>}</label>
      <input id={`ve-${key}`} type={type} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} className={FIELD} />
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-xl max-h-[calc(100dvh-2rem)] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-gray-100 text-left pr-12">
          <DialogTitle>{vendor ? `Completar ${vendor.name}` : supplier ? "Nuevo proveedor" : "Nuevo vendedor"}</DialogTitle>
          <DialogDescription>{supplier ? "Con el nombre y el número de documento basta. Queda guardado en Proveedores." : "Los campos con * los exige la DIAN en el documento soporte. Queda guardado en Proveedores."}</DialogDescription>
        </DialogHeader>
        <form id="vendor-form" noValidate className="flex-1 overflow-y-auto px-5 py-5 space-y-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); save() }}>
          {input("name", "Nombre completo o razón social", "text", true)}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {input("nit", "Cédula o NIT", "text", true)}
            {input("phone", "Teléfono", "tel")}
          </div>
          {input("address", "Dirección", "text", !supplier)}
          {input("email", "Correo", "email")}
          <VendorFields nit={form.nit} value={form} onChange={set} missing={missing} required={!supplier} />
        </form>
        <div className="px-5 py-4 border-t border-gray-100 bg-gray-50 space-y-3">
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" form="vendor-form" disabled={saving} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,22%)] text-white">{saving ? "Guardando..." : "Guardar"}</Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
