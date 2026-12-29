"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { apiJson } from "@/lib/api-client"
import { type Invoice } from "@/lib/invoice-data"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const METHODS = [
  { value: "CASH", label: "Efectivo" },
  { value: "TRANSFER", label: "Transferencia" },
  { value: "CARD", label: "Tarjeta" },
  { value: "NEQUI", label: "Nequi" },
  { value: "DAVIPLATA", label: "Daviplata" },
  { value: "OTHER", label: "Otro" },
]

const pesos = (n: number) => `$${n.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Registra el dinero recibido de una factura. Con `invoice` en null está cerrado. */
export function RegisterPaymentDialog({ invoice, onClose, onPaid }: {
  invoice: Pick<Invoice, "id" | "number" | "balanceDue"> | null
  onClose: () => void
  onPaid: () => void
}) {
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("CASH")
  const [reference, setReference] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!invoice) return
    setAmount(String(invoice.balanceDue))
    setMethod("CASH")
    setReference("")
  }, [invoice?.id])

  const value = Number(amount)
  const valid = value > 0 && !!invoice && value <= invoice.balanceDue + 0.01

  const submit = async () => {
    if (!invoice || !valid) return
    setSaving(true)
    try {
      await apiJson("payments", {
        method: "POST",
        body: JSON.stringify({ invoiceId: Number(invoice.id), amount: value, method, reference: reference.trim() || undefined }),
      })
      toast.success(`Pago de ${pesos(value)} registrado`)
      onClose()
      onPaid()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar el pago")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!invoice} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-[425px] max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar pago</DialogTitle>
          <DialogDescription>
            Factura #{invoice?.number}. Saldo pendiente: <b className="text-gray-900">{pesos(invoice?.balanceDue ?? 0)}</b>
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="payment-amount">Valor recibido</Label>
            <Input id="payment-amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={saving} />
            {value > 0 && !valid && <p className="text-xs text-red-600">El valor supera el saldo pendiente</p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="payment-method">¿Cómo pagó?</Label>
            <Select value={method} onValueChange={setMethod} disabled={saving}>
              <SelectTrigger id="payment-method" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {method !== "CASH" && (
            <div className="grid gap-2">
              <Label htmlFor="payment-reference">Número de comprobante (opcional)</Label>
              <Input id="payment-reference" value={reference} onChange={(e) => setReference(e.target.value)} disabled={saving} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={submit} disabled={saving || !valid} className="bg-green-600 hover:bg-green-700 text-white">
            {saving ? "Guardando..." : "Guardar pago"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
