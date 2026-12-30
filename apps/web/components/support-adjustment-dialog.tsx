"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { apiJson } from "@/lib/api-client"
import { pesos } from "@/lib/sales-documents"
import { REASONS, round2, type SupportDoc } from "@/lib/support-documents"

/** Nota de ajuste: la única forma de corregir o anular un documento que la DIAN ya aceptó. */
export function AdjustmentDialog({ doc, open, onClose, onSaved }: { doc: SupportDoc; open: boolean; onClose: () => void; onSaved: (d: SupportDoc) => void }) {
  const [reasonCode, setReasonCode] = useState("2")
  const [reason, setReason] = useState("")
  const [amounts, setAmounts] = useState<Record<number, { quantity: string; price: string }>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => { if (open) { setReasonCode("2"); setReason(""); setError(""); setAmounts(Object.fromEntries(doc.details.map((d) => [d.id, { quantity: "", price: String(d.price) }]))) } }, [open, doc])

  const whole = reasonCode === "2"
  const done = doc.adjustments.filter((a) => a.status === "ACTIVE").flatMap((a) => a.details)
  const left = (id: number, total: number) => round2(total - done.filter((d) => d.detailId === id).reduce((s, d) => s + d.total, 0))
  const total = whole ? round2(doc.total - doc.adjusted) : round2(doc.details.reduce((sum, d) => {
    const net = round2((Number(amounts[d.id]?.quantity) || 0) * (Number(amounts[d.id]?.price) || 0))
    return sum + net + round2((net * (d.taxPercent ?? 0)) / 100)
  }, 0))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true); setError("")
    try {
      const items = Object.entries(amounts).filter(([, a]) => Number(a.quantity) > 0).map(([id, a]) => ({ detailId: Number(id), quantity: Number(a.quantity), price: Number(a.price) }))
      const { data } = await apiJson(`support-documents/${doc.id}/adjustments`, { method: "POST", body: JSON.stringify({ reasonCode, reason, ...(whole ? {} : { items }) }) })
      toast.success("Nota de ajuste creada. Falta enviarla a la DIAN")
      onSaved(data)
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo crear") }
    finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-xl max-h-[calc(100dvh-2rem)] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-gray-100 text-left pr-12">
          <DialogTitle>Nota de ajuste al {doc.code}</DialogTitle>
          <DialogDescription>Le quita valor al documento, o lo anula, ante la DIAN y en tu contabilidad.</DialogDescription>
        </DialogHeader>
        <form id="adjust-form" onSubmit={save} noValidate className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          <SelectField label="Motivo" value={reasonCode} options={doc.purchase ? REASONS.filter(([code]) => code === "2") : REASONS} onChange={(v) => setReasonCode(v || "2")}
            hint={doc.purchase ? "Respalda una compra: solo se anula completo. Después corriges la compra y haces otro." : undefined} />
          <div>
            <label htmlFor="adj-reason" className={LABEL}>Explicación</label>
            <input id="adj-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={whole ? "Ej: la compra no se hizo" : "Ej: se devolvió una caja"} className={FIELD} />
          </div>
          {!whole && doc.details.map((d) => (
            <fieldset key={d.id} className="rounded-xl border border-gray-200 p-3">
              <legend className="px-1 text-sm font-semibold text-gray-900 break-words">{d.description}</legend>
              <p className="text-xs text-gray-600 mb-2">Compraste {d.quantity} a {pesos(d.price)}. Quedan {pesos(left(d.id, d.total))} sin ajustar{d.taxKind === "IVA" && ", más IVA"}.</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`aq-${d.id}`} className={LABEL}>Cantidad</label>
                  <input id={`aq-${d.id}`} type="number" inputMode="decimal" min="0" max={d.quantity} step="any" placeholder="0" disabled={left(d.id, d.total) < 0.01} value={amounts[d.id]?.quantity ?? ""} onChange={(e) => setAmounts({ ...amounts, [d.id]: { ...amounts[d.id], quantity: e.target.value } })} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`ap-${d.id}`} className={LABEL}>{reasonCode === "1" ? "Precio de cada una" : "Valor que se quita a cada una"}</label>
                  <input id={`ap-${d.id}`} type="number" inputMode="decimal" min="0" step="any" value={amounts[d.id]?.price ?? ""} onChange={(e) => setAmounts({ ...amounts, [d.id]: { ...amounts[d.id], price: e.target.value } })} className={FIELD} />
                </div>
              </div>
            </fieldset>
          ))}
        </form>
        <div className="px-5 py-4 border-t border-gray-100 bg-gray-50 space-y-3">
          <p className="flex justify-between text-sm font-bold text-gray-900"><span>Valor de la nota</span><span className="tabular-nums">{pesos(total)}</span></p>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" form="adjust-form" disabled={saving} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,22%)] text-white">{saving ? "Creando..." : "Crear nota de ajuste"}</Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
