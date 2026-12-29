"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { errorText } from "@/components/opening-balances"
import { FIELD, LABEL } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"

export type PaymentAccount = {
  id: string; bankName: string; accountNumber: string; accountType: string; active: boolean; showOnInvoice: boolean
  holderName: string | null; holderDocument: string | null; paymentKey: string | null
}
export const ACCOUNT_TYPES: Record<string, string> = { AHORROS: "Ahorros", CORRIENTE: "Corriente", DEPOSITO: "Depósito electrónico (Nequi, Daviplata)" }
const MAX = 4

/** Las cuentas que ve el cliente en la factura para saber dónde pagar. */
export function PaymentAccountsSettings({ companyId, companyName, companyDocument, footer, onFooterSaved }: {
  companyId: string | null; companyName: string; companyDocument: string; footer: string; onFooterSaved: (note: string) => void
}) {
  const [items, setItems] = useState<PaymentAccount[] | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<PaymentAccount | "new" | null>(null)
  const empty = { bankName: "", accountNumber: "", accountType: "AHORROS", holderName: companyName, holderDocument: companyDocument, paymentKey: "", showOnInvoice: true, active: true }
  const [form, setForm] = useState(empty)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState(footer)
  const [savingNote, setSavingNote] = useState(false)

  const load = () => apiJson("payment-accounts").then((r) => setItems(r.data)).catch((e) => setError(errorText(e)))
  useEffect(() => { load() }, [])
  useEffect(() => setNote(footer), [footer])

  const open = (a: PaymentAccount | "new") => {
    setForm(a === "new" ? empty : { ...a, holderName: a.holderName ?? "", holderDocument: a.holderDocument ?? "", paymentKey: a.paymentKey ?? "" })
    setEditing(a)
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiJson(editing === "new" ? "payment-accounts" : `payment-accounts/${(editing as PaymentAccount).id}`, {
        method: editing === "new" ? "POST" : "PUT", body: JSON.stringify(form),
      })
      toast.success("Cuenta guardada")
      setEditing(null)
      load()
    } catch (err) { toast.error(errorText(err)) }
    finally { setSaving(false) }
  }

  const saveNote = async () => {
    if (!companyId) return
    setSavingNote(true)
    try {
      await apiJson(`companies/${companyId}`, { method: "PUT", body: JSON.stringify({ invoiceFooter: note.trim() || null }) })
      toast.success("Nota guardada")
      onFooterSaved(note.trim())
    } catch (err) { toast.error(errorText(err)) }
    finally { setSavingNote(false) }
  }

  const input = (key: "bankName" | "accountNumber" | "holderName" | "holderDocument" | "paymentKey", label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`acc-${key}`} className={LABEL}>{label}</label>
      <input id={`acc-${key}`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={FIELD} {...props} />
    </div>
  )

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!items) return <p className="text-sm text-gray-500">Cargando...</p>
  const shown = items.filter((a) => a.active && a.showOnInvoice).length

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-600 max-w-xl">Salen en el PDF de la factura y en el correo que recibe el cliente. Son las mismas cuentas de Contabilidad → Bancos.</p>
          <Button onClick={() => open("new")} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"><Plus className="h-4 w-4 mr-1.5" />Nueva cuenta</Button>
        </div>
        {items.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Todavía no hay cuentas: tus facturas salen sin decir dónde pagar.</p>}
        {shown > MAX && <p className="text-sm text-amber-700">En la factura caben {MAX} cuentas: salen las {MAX} más antiguas.</p>}
        <ul className="space-y-3">
          {items.map((a) => (
            <li key={a.id} className="rounded-2xl border border-gray-200 bg-white p-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-gray-900 break-words">{a.bankName} · {a.accountNumber}</p>
                <p className="text-sm text-gray-600 break-words">{[ACCOUNT_TYPES[a.accountType] ?? a.accountType, a.holderName, a.holderDocument, a.paymentKey && `Llave ${a.paymentKey}`].filter(Boolean).join(" · ")}</p>
                <span className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-xs font-semibold ${a.active && a.showOnInvoice ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"}`}>
                  {!a.active ? "Inactiva" : a.showOnInvoice ? "Sale en la factura" : "No sale en la factura"}
                </span>
              </div>
              <Button variant="outline" size="sm" onClick={() => open(a)} aria-label={`Editar ${a.bankName}`}><Pencil className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Editar</span></Button>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-gray-100 pt-5">
        <label htmlFor="invoice-footer" className={LABEL}>Nota al pie de la factura</label>
        <textarea id="invoice-footer" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="Envía el comprobante al 300 000 0000 con el número de la factura." className={`${FIELD} h-auto py-2.5`} />
        <Button onClick={saveNote} disabled={savingNote || !companyId || note === footer} variant="outline" className="mt-2">{savingNote ? "Guardando..." : "Guardar nota"}</Button>
      </div>

      <Dialog open={!!editing} onOpenChange={(o) => !o && !saving && setEditing(null)}>
        <DialogContent className="bg-white sm:max-w-xl max-h-[calc(100vh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Nueva cuenta de cobro" : "Editar cuenta"}</DialogTitle>
            <DialogDescription>Revisa bien el número: es a donde tus clientes van a mandar el dinero.</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {input("bankName", "Banco o billetera", { required: true, placeholder: "Bancolombia" })}
              <div>
                <label htmlFor="acc-type" className={LABEL}>Tipo</label>
                <select id="acc-type" value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value })} className={FIELD}>
                  {Object.entries(ACCOUNT_TYPES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              {input("accountNumber", "Número de cuenta", { required: true })}
              {input("paymentKey", "Llave (opcional)", { placeholder: "@miempresa, celular o correo" })}
              {input("holderName", "Titular")}
              {input("holderDocument", "NIT o cédula del titular")}
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-800">
              <input type="checkbox" checked={form.showOnInvoice} onChange={(e) => setForm({ ...form, showOnInvoice: e.target.checked })} className="h-4 w-4" />
              Mostrarla en la factura
            </label>
            {editing !== "new" && (
              <label className="flex items-center gap-2 text-sm text-gray-800">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4" />
                Activa: se puede elegir al registrar pagos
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
