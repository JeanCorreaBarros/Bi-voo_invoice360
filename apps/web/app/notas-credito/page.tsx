"use client"

import { NoteActions, useNoteSending, type NoteDian } from "@/components/note-actions"
import { InvoicePicker, type PickedInvoice } from "@/components/invoice-picker"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { sumLines, taxRows, type TaxKind } from "@/lib/tax"
import { useEffect, useState } from "react"
import toast, { Toaster } from "react-hot-toast"
import { Plus, FileMinus, X } from "lucide-react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose, DialogTrigger,
} from "@/components/ui/dialog"

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"

type Returnable = { productId: string; name: string; allowsDecimals: boolean; sold: number; returned: number; net: number; tax: number; taxKind: TaxKind; aiu: boolean }
type CreditNote = {
  id: number
  reason: string
  amount: string
  tax: string | null
  createdAt: string
  invoice: { id: number; orderPrefix: string; orderId: number; orderReceiverName: string; orderReceiverEmail: string | null; dianStatus: string }
  dianDocuments: NoteDian[]
  details: { id: number; quantity: number; price: number; product: { name: string; sku: string } }[]
  user: { name: string } | null
}

function getToken() {
  try {
    return sessionStorage.getItem("token")
  } catch {
    return null
  }
}

function money(n: number | string) {
  return `$${Math.round(Number(n)).toLocaleString("es-CO")}`
}

function CreateDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [invoice, setInvoice] = useState<PickedInvoice | null>(null)
  const invoiceId = invoice?.id
  const [reason, setReason] = useState("")
  const [lines, setLines] = useState<(Returnable & { quantity: string })[]>([])
  // Solo en ventas del punto de venta: el dinero puede salir de la caja.
  const [posSale, setPosSale] = useState<{ due: number; paid: number; shiftOpen: boolean } | null>(null)
  const [refundCash, setRefundCash] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setLines([]); setPosSale(null); setRefundCash(false)
    if (!invoiceId) return
    let current = true
    apiJson(`credit-notes/invoice/${invoiceId}`)
      .then((r) => { if (current) { setLines(r.data.map((l: Returnable) => ({ ...l, quantity: "" }))); setPosSale(r.posSale) } })
      .catch((err) => toast.error(err.message))
    return () => { current = false }
  }, [invoiceId])

  // Mismo cálculo de la API: lo devuelto hasta ahora menos lo devuelto antes.
  const share = (value: number, l: Returnable, quantity: number) =>
    Math.round((value * (l.returned + quantity)) / l.sold * 100) / 100 - Math.round((value * l.returned) / l.sold * 100) / 100
  const totals = sumLines(lines.map((l) => ({ net: share(l.net, l, Number(l.quantity) || 0), tax: share(l.tax, l, Number(l.quantity) || 0), taxKind: l.taxKind, taxPercent: 0 })))
  const available = (l: Returnable) => Math.round((l.sold - l.returned) * 100) / 100
  const overLimit = lines.some((l) => Number(l.quantity) > available(l))

  const toRefund = posSale ? Math.max(0, Math.round((posSale.paid - (posSale.due - totals.total)) * 100) / 100) : 0

  const submit = async () => {
    const items = lines.filter((l) => Number(l.quantity) > 0).map((l) => ({ productId: l.productId, quantity: Number(l.quantity) }))
    if (!invoiceId || !reason.trim() || items.length === 0) {
      toast.error("Selecciona factura, motivo y al menos una cantidad a devolver")
      return
    }
    setSaving(true)
    try {
      const token = getToken()
      const res = await fetch(`${apiBase}credit-notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: token ? `Bearer ${token}` : "" },
        body: JSON.stringify({ invoiceId: invoiceId, reason, items, refundCash: refundCash && toRefund > 0 }),
      })
      const result = await res.json()
      if (!res.ok || !result.ok) throw new Error(result?.message || "No se pudo crear la nota crédito")
      toast.success("Nota crédito creada: la mercancía volvió al inventario y la factura quedó ajustada")
      if (result.data.refunded > 0) toast(`Entrega ${money(result.data.refunded)} en efectivo al cliente: ya se descontó de la caja`, { duration: 9000 })
      if (result.data.refundDue > 0) toast(`La factura ya estaba pagada: quedan ${money(result.data.refundDue)} a favor del cliente`, { duration: 9000 })
      setInvoice(null); setReason(""); setLines([])
      setOpen(false)
      onCreated()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al crear la nota crédito")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)] rounded-xl gap-2">
          <Plus className="h-4 w-4" /> Nueva Nota Crédito
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nueva Nota Crédito</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 space-y-4">
          <InvoicePicker value={invoice} onChange={setInvoice} />

          {invoiceId && lines.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Cantidad a devolver por ítem</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setLines(lines.map((l) => ({ ...l, quantity: available(l) > 0 ? String(available(l)) : "" })))}>Devolver todo</Button>
              </div>
              {lines.some((l) => l.aiu) && <p className="text-xs text-gray-600">Es un contrato con AIU: si acreditas una parte, pon la misma proporción en el costo directo y en cada renglón del AIU (la mitad es 0,5).</p>}
              {lines.map((l, idx) => (
                <div key={l.productId} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-gray-700">{l.name}</span>
                    <span className={`block text-xs ${Number(l.quantity) > available(l) ? "text-red-600" : "text-gray-400"}`}>
                      Puedes devolver hasta {available(l)}{l.returned > 0 ? ` (ya se devolvieron ${l.returned})` : ""}
                    </span>
                  </span>
                  <Input
                    type="number" min="0" max={available(l)} step={l.allowsDecimals ? "0.01" : "1"}
                    aria-label={`Cantidad a devolver de ${l.name}`}
                    value={l.quantity}
                    disabled={available(l) <= 0}
                    onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))}
                    className="h-9 w-24"
                    placeholder="0"
                  />
                </div>
              ))}
              <div className="rounded-xl bg-gray-50 p-3 text-sm text-gray-600 space-y-1">
                <div className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
                {taxRows(totals).map(([label, value]) => <div key={label} className="flex justify-between"><span>{label}</span><span>{money(value)}</span></div>)}
                <div className="flex justify-between font-bold text-gray-900"><span>Total a descontar</span><span>{money(totals.total)}</span></div>
              </div>
            </div>
          )}

          {toRefund > 0 && (posSale!.shiftOpen ? (
            <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 p-3 text-sm text-gray-800 cursor-pointer">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={refundCash} onChange={(e) => setRefundCash(e.target.checked)} />
              <span>Devolver {money(toRefund)} en efectivo<span className="block text-xs text-gray-500">Sale de la caja del turno abierto. Si no lo marcas, queda a favor del cliente.</span></span>
            </label>
          ) : <p className="text-xs text-gray-600">Para devolver {money(toRefund)} en efectivo abre primero el turno de caja en el POS. Si sigues, queda a favor del cliente.</p>)}

          <div className="space-y-1.5">
            <Label className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">Motivo</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej: devolución por producto defectuoso" className="h-11" />
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">Cancelar</Button></DialogClose>
          <Button onClick={submit} disabled={saving || overLimit} className="bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)]">
            {saving ? "Creando..." : "Crear Nota Crédito"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function NotasCreditoPage() {
  const can = useCan()
  const [notes, setNotes] = useState<CreditNote[]>([])
  const [loading, setLoading] = useState(true)

  const fetchNotes = async () => {
    setLoading(true)
    try {
      const token = getToken()
      const res = await fetch(`${apiBase}credit-notes`, { headers: { Authorization: token ? `Bearer ${token}` : "" } })
      const result = await res.json()
      if (res.ok && result.ok) setNotes(result.data)
    } catch {
      toast.error("Error al cargar notas crédito")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchNotes() }, [])
  const canSendDian = useNoteSending()

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Toaster position="top-right" />
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-24 lg:pb-8">
        <div className="max-w-7xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Notas Crédito</h1>
              <p className="text-sm text-gray-500">Devoluciones y ajustes a la baja sobre facturas emitidas</p>
            </div>
            {can("document.manage") && <CreateDialog onCreated={fetchNotes} />}
          </div>

          {loading ? (
            <div className="py-16 text-center text-gray-400 text-sm">Cargando...</div>
          ) : notes.length === 0 ? (
            <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-gray-200">
              <FileMinus className="h-10 w-10 text-gray-200 mx-auto mb-3" />
              <p className="text-sm text-gray-400">No se han creado notas crédito</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    {["Factura", "Cliente", "Motivo", "Impuesto", "Valor", "Fecha", "Usuario", ""].map((h) => (
                      <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {notes.map((n) => (
                    <tr key={n.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-5 py-3 text-sm font-semibold text-gray-900 whitespace-nowrap">{n.invoice.orderPrefix}-{n.invoice.orderId}</td>
                      <td className="px-5 py-3 text-sm text-gray-700">{n.invoice.orderReceiverName}</td>
                      <td className="px-5 py-3 text-sm text-gray-500 max-w-xs truncate">{n.reason}</td>
                      <td className="px-5 py-3 text-sm text-gray-500 whitespace-nowrap">{n.tax == null ? "—" : money(n.tax)}</td>
                      <td className="px-5 py-3 text-sm font-bold text-red-600 whitespace-nowrap">-{money(n.amount)}</td>
                      <td className="px-5 py-3 text-xs text-gray-400 whitespace-nowrap">{new Date(n.createdAt).toLocaleDateString("es-CO")}</td>
                      <td className="px-5 py-3 text-xs text-gray-500">{n.user?.name || "—"}</td>
                      <td className="px-3 py-3"><NoteActions kind="credito" note={n} canSend={canSendDian(n.invoice.orderPrefix)} onChanged={fetchNotes} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
      <MobileBottomNav />
    </div>
  )
}
