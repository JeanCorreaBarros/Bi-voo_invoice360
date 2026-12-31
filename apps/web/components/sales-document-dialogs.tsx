"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { DeliveryFields } from "@/components/sales-document-form"
import { CreditNotice } from "@/components/credit-notice"
import { apiJson } from "@/lib/api-client"
import { today } from "@/lib/dates"
import { DOC_INFO, PAYMENT_TERMS, pesos, units, type DocOptions, type DocType, type SalesDoc } from "@/lib/sales-documents"

/** Marco común: título, explicación, contenido, error y botones. */
function ActionDialog({ open, title, about, action, danger, onClose, onSubmit, children }: {
  open: boolean; title: string; about: string; action: string; danger?: boolean; onClose: () => void; onSubmit: () => Promise<void>; children: React.ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => { if (open) setError("") }, [open])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError("")
    try { await onSubmit() } catch (err) { setError(err instanceof Error ? err.message : "No se pudo completar") }
    finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="bg-white sm:max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {children}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
            <Button type="submit" disabled={busy} className={danger ? "bg-red-600 hover:bg-red-700 text-white" : "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"}>{busy ? "Un momento..." : action}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function useOptions(open: boolean) {
  const [options, setOptions] = useState<DocOptions | null>(null)
  useEffect(() => { if (open) apiJson("sales-documents/options").then((r) => setOptions(r.data)).catch((err) => toast.error(err.message)) }, [open])
  return options
}

/** Cotización → prefactura o remisión; prefactura → remisión. */
export function ConvertDialog({ doc, to, onClose, onDone }: { doc: SalesDoc; to: DocType | null; onClose: () => void; onDone: (d: SalesDoc) => void }) {
  const open = !!to
  const options = useOptions(open)
  const [quantities, setQuantities] = useState<Record<number, string>>({})
  const [delivery, setDelivery] = useState({ warehouseId: "", deliveryAddress: "", carrier: "" })
  useEffect(() => {
    if (!open) return
    setQuantities(Object.fromEntries(doc.lines.map((l) => [l.id, String(l.pending)])))
    setDelivery({ warehouseId: "", deliveryAddress: doc.customerAddress, carrier: "" })
  }, [open, doc])
  const type = to ?? "PROFORMA"
  const pending = doc.lines.filter((l) => l.pending > 0)
  return (
    <ActionDialog
      open={open} title={`Pasar ${doc.code} a ${DOC_INFO[type].name.toLowerCase()}`} action={`Crear ${DOC_INFO[type].name.toLowerCase()}`}
      about={type === "DELIVERY_NOTE" ? "La mercancía sale del inventario al guardar. Si entregas por partes, escribe solo lo que sale hoy: el resto queda pendiente." : doc.aiu ? "Un contrato con AIU pasa completo. Para cobrar un avance de obra, haz una factura nueva por el valor del acta." : "Se copian los productos y precios. Si vas a cobrar solo una parte, cambia las cantidades: el resto queda pendiente."}
      onClose={onClose}
      onSubmit={async () => {
        const res = await apiJson(`sales-documents/${doc.id}/convert`, {
          method: "POST",
          body: JSON.stringify({ type, items: pending.map((l) => ({ lineId: l.id, quantity: Number(quantities[l.id] || 0) })), ...delivery, warehouseId: delivery.warehouseId || options?.warehouses[0]?.id }),
        })
        toast.success(`${DOC_INFO[type].name} ${res.data.code} creada`)
        onDone(res.data)
      }}
    >
      {!doc.aiu && <div className="space-y-3">
        {pending.map((l) => (
          <div key={l.id} className="flex items-center gap-3">
            <label htmlFor={`c-${l.id}`} className="flex-1 min-w-0 text-sm text-gray-900">
              {l.name}
              <span className="block text-xs text-gray-600">Pendiente: {units(l.pending)}{type === "DELIVERY_NOTE" && !["SERVICE", "KIT"].includes(l.product.type) ? ` · Hay ${units(l.product.stock)} en inventario` : ""}</span>
            </label>
            <input id={`c-${l.id}`} type="number" min="0" max={l.pending} step={l.product.allowsDecimals || l.product.type === "SERVICE" ? "0.01" : "1"} value={quantities[l.id] ?? ""} onChange={(e) => setQuantities({ ...quantities, [l.id]: e.target.value })} className={FIELD.replace("w-full", "w-28 shrink-0")} />
          </div>
        ))}
      </div>}
      {type === "DELIVERY_NOTE" && <DeliveryFields value={{ ...delivery, warehouseId: delivery.warehouseId || options?.warehouses[0]?.id || "" }} onChange={(p) => setDelivery({ ...delivery, ...p })} warehouses={options?.warehouses ?? []} />}
    </ActionDialog>
  )
}

export type Billable = Pick<SalesDoc, "id" | "type" | "code" | "progress" | "total" | "paymentTermDays" | "customerName" | "customerId">

/** Factura una cotización o prefactura, o varias remisiones juntas. */
export function InvoiceDocumentsDialog({ docs, open, onClose, onDone }: { docs: Billable[]; open: boolean; onClose: () => void; onDone: () => void }) {
  const options = useOptions(open)
  const [form, setForm] = useState({ orderPrefix: "", date: today(), paymentTermDays: "0", warehouseId: "" })
  useEffect(() => { if (open) setForm({ orderPrefix: "", date: today(), paymentTermDays: String(docs[0]?.paymentTermDays ?? 0), warehouseId: "" }) }, [open])
  const delivered = docs.every((d) => d.type === "DELIVERY_NOTE")
  const partial = docs.some((d) => d.progress === "PARTIAL")
  const prefix = form.orderPrefix || options?.prefixes[0] || ""
  const codes = docs.map((d) => d.code).join(", ")
  return (
    <ActionDialog
      open={open} title={`Facturar ${codes}`} action="Crear factura" onClose={onClose}
      about={delivered ? "La mercancía ya salió con la remisión, así que la factura no la vuelve a descontar del inventario." : "Al crear la factura la mercancía sale del inventario. Si primero vas a entregar, haz una remisión."}
      onSubmit={async () => {
        const res = await apiJson("sales-documents/invoice", {
          method: "POST",
          body: JSON.stringify({ documentIds: docs.map((d) => d.id), orderPrefix: prefix, date: form.date, paymentTermDays: Number(form.paymentTermDays), warehouseId: form.warehouseId || undefined }),
        })
        toast.success(`Factura ${res.data.code} creada`)
        onDone()
      }}
    >
      <CreditNotice customerId={docs[0]?.customerId ?? undefined} total={partial ? 0 : docs.reduce((s, d) => s + Number(d.total), 0)} onCredit={form.paymentTermDays !== "0"} />
      <p className="text-sm text-gray-800">
        {docs[0]?.customerName}. {partial ? "Se factura solo lo que falta por convertir." : <>Total: <b>{pesos(docs.reduce((s, d) => s + Number(d.total), 0))}</b></>}
      </p>
      {options && options.prefixes.length === 0
        ? <p role="alert" className="text-sm text-red-700">No hay una numeración activa. Créala en Configuración → Numeración.</p>
        : <SelectField label="Numeración" value={prefix} options={(options?.prefixes ?? []).map((p) => [p, p])} onChange={(v) => setForm({ ...form, orderPrefix: v })} />}
      <div>
        <label htmlFor="inv-date" className={LABEL}>Fecha de la factura</label>
        <input id="inv-date" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={FIELD} />
      </div>
      <SelectField label="Forma de pago" value={form.paymentTermDays === "0" ? "" : form.paymentTermDays} options={PAYMENT_TERMS.slice(1)} empty="Contado" onChange={(v) => setForm({ ...form, paymentTermDays: v || "0" })} />
      {!delivered && <SelectField label="Sale de la bodega" value={form.warehouseId || options?.warehouses[0]?.id || ""} options={(options?.warehouses ?? []).map((w) => [w.id, w.name])} onChange={(v) => setForm({ ...form, warehouseId: v })} />}
    </ActionDialog>
  )
}

export function CancelDocumentDialog({ doc, open, onClose, onDone }: { doc: SalesDoc; open: boolean; onClose: () => void; onDone: (d: SalesDoc) => void }) {
  const [reason, setReason] = useState("")
  useEffect(() => { if (open) setReason("") }, [open])
  return (
    <ActionDialog
      open={open} title={`Anular ${doc.code}`} action="Anular" danger onClose={onClose}
      about={doc.type === "DELIVERY_NOTE" ? "La mercancía vuelve a la bodega de donde salió. El número no se reutiliza." : "No se puede deshacer. El número no se reutiliza."}
      onSubmit={async () => {
        const res = await apiJson(`sales-documents/${doc.id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) })
        toast.success(`${doc.code} anulada`)
        onDone(res.data)
      }}
    >
      <div>
        <label htmlFor="cancel-reason" className={LABEL}>¿Por qué se anula?</label>
        <input id="cancel-reason" required minLength={5} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD} />
      </div>
    </ActionDialog>
  )
}
