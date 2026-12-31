"use client"

import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { FIELD, LABEL } from "@/components/party-fields"
import { ErrorBox, Modal, ModalButtons } from "@/components/purchase-parts"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorMessage } from "@/lib/purchases"
import { pesos, units } from "@/lib/sales-documents"

type Row = { detailId: number; name: string; bought: number; cost: number; quantity: number; total: number; tax: number; taxPercent: number }
type Draft = {
  id: number; kind: "GOODS" | "EXPENSE"; code: string; supplierName: string; lines: Row[]
  returns: { id: number; kind: "RETURN" | "DISCOUNT"; number: string | null; day: string; reason: string; status: string; total: number; withheld: number; user: string | null; lines: { name: string; quantity: number; total: number }[] }[]
}
const round2 = (n: number) => Math.round(n * 100) / 100

/** Lo que se le devolvió al proveedor o lo que él rebajó, y lo que ya se había registrado. */
export function PurchaseReturnDialog({ purchaseId, onClose, onChanged }: { purchaseId: number | null; onClose: () => void; onChanged: () => void }) {
  const can = useCan()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [kind, setKind] = useState<"RETURN" | "DISCOUNT">("RETURN")
  const [form, setForm] = useState({ number: "", date: today(), reason: "" })
  const [values, setValues] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    if (!purchaseId) return
    setError(""); setValues({}); setForm({ number: "", date: today(), reason: "" })
    try {
      const { data } = await apiJson(`purchase-returns/purchases/${purchaseId}`)
      setDraft(data); setKind(data.kind === "EXPENSE" ? "DISCOUNT" : "RETURN")
    } catch (err) { setError(errorMessage(err)) }
  }, [purchaseId])
  useEffect(() => { setDraft(null); load() }, [load])

  const isReturn = kind === "RETURN"
  const open = draft?.lines.filter((l) => (isReturn ? l.quantity > 0 : l.total > 0)) ?? []
  const credit = open.reduce((sum, l) => {
    const n = Number(values[l.detailId]) || 0
    if (isReturn && n === l.quantity) return round2(sum + l.total + l.tax)
    const net = isReturn ? round2(n * l.cost) : round2(n)
    return round2(sum + net + round2((net * l.taxPercent) / 100))
  }, 0)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError("")
    try {
      await apiJson(`purchase-returns/purchases/${purchaseId}`, {
        method: "POST", body: JSON.stringify({ kind, ...form, items: open.filter((l) => Number(values[l.detailId]) > 0).map((l) => ({ detailId: l.detailId, [isReturn ? "quantity" : "amount"]: Number(values[l.detailId]) })) }),
      })
      toast.success(isReturn ? "Devolución registrada" : "Rebaja registrada")
      onChanged(); onClose()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  const cancel = async (id: number) => {
    if (!window.confirm("¿Anular este registro? El inventario, lo que le debes al proveedor y la contabilidad vuelven a como estaban.")) return
    setBusy(true); setError("")
    try { await apiJson(`purchase-returns/${id}/cancel`, { method: "PATCH" }); toast.success("Anulada"); onChanged(); await load() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  const manage = can("purchase.manage") && open.length > 0
  return (
    <Modal open={Boolean(purchaseId)} busy={busy} onClose={onClose} wide title={draft?.kind === "EXPENSE" ? "Rebaja del proveedor" : "Devolución o rebaja"} about={draft ? `Factura ${draft.code} de ${draft.supplierName}` : undefined}
      footer={manage ? (
        <>
          <p className="flex justify-between gap-4 text-sm font-bold text-gray-900"><span>Valor con impuestos</span><span className="tabular-nums">{pesos(credit)}</span></p>
          <ErrorBox>{error}</ErrorBox>
          <ModalButtons onClose={onClose} busy={busy} form="return-form" label={isReturn ? "Registrar devolución" : "Registrar rebaja"} />
        </>
      ) : <><ErrorBox>{error}</ErrorBox><div className="text-right"><Button type="button" variant="outline" onClick={onClose}>Cerrar</Button></div></>}>
      {!draft && !error && <p className="py-8 text-center text-sm text-gray-600">Cargando...</p>}
      {draft && draft.returns.length > 0 && (
        <section className="rounded-xl bg-gray-50 border border-gray-200 p-4">
          <h3 className="text-sm font-bold text-gray-900">Ya registradas</h3>
          <ul className="divide-y divide-gray-200">
            {draft.returns.map((r) => (
              <li key={r.id} className="py-2.5 text-sm">
                <div className={`flex justify-between gap-3 ${r.status === "CANCELLED" ? "line-through text-gray-500" : "text-gray-900"}`}>
                  <span className="min-w-0 break-words"><b>{r.kind === "RETURN" ? "Devolución" : "Rebaja"}{r.number && ` · nota ${r.number}`}</b>: {r.reason}</span><b className="tabular-nums whitespace-nowrap">{pesos(r.total)}</b>
                </div>
                <p className="text-xs text-gray-600 break-words">{formatDay(r.day)}{r.user && ` · ${r.user}`} · {r.lines.map((l) => (r.kind === "RETURN" ? `${units(l.quantity)} ${l.name}` : l.name)).join(", ")}{r.status === "CANCELLED" && " · Anulada"}</p>
                {r.status !== "CANCELLED" && can("purchase.manage") && <button type="button" disabled={busy} onClick={() => cancel(r.id)} className="mt-1 text-xs font-semibold text-red-700 hover:underline">Anular</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {draft && can("purchase.manage") && open.length === 0 && draft.returns.length > 0 && <p className="text-sm text-gray-600">Ya no queda nada por devolver ni rebajar.</p>}
      {draft && manage && (
        <form id="return-form" onSubmit={save} noValidate className="space-y-4">
          {draft.kind !== "EXPENSE" && (
            <fieldset className="space-y-2 text-sm text-gray-800">
              <legend className={LABEL}>¿Qué pasó?</legend>
              {([["RETURN", "Le devolví mercancía", "Sale del inventario."], ["DISCOUNT", "Me rebajó el precio", "Me quedo con la mercancía. Baja lo que le debo, no las cantidades."]] as const).map(([value, label, text]) => (
                <label key={value} className="flex items-start gap-2"><input type="radio" name="return-kind" className="mt-0.5 h-4 w-4" checked={kind === value} onChange={() => { setKind(value); setValues({}) }} /><span><b>{label}</b> <span className="text-gray-600">{text}</span></span></label>
              ))}
            </fieldset>
          )}
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 px-4">
            {open.map((l) => (
              <li key={l.detailId} className="py-3 grid grid-cols-[minmax(0,1fr)_130px] gap-3 items-end">
                <div className="min-w-0 text-sm"><p className="font-semibold text-gray-900 break-words">{l.name}</p><p className="text-gray-600">{isReturn ? `Quedan ${units(l.quantity)} a ${pesos(l.cost)}` : `Quedan ${pesos(l.total)} sin impuesto`}</p></div>
                <div>
                  <label htmlFor={`rt-${l.detailId}`} className={LABEL}>{isReturn ? "Devuelvo" : "Rebaja"}<span className="sr-only"> de {l.name}</span></label>
                  <input id={`rt-${l.detailId}`} type="number" inputMode="decimal" min="0" max={isReturn ? l.quantity : l.total} step="any" placeholder="0" value={values[l.detailId] ?? ""} onChange={(e) => setValues({ ...values, [l.detailId]: e.target.value })} className={FIELD} />
                </div>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><label htmlFor="rt-number" className={LABEL}>Número de su nota crédito</label><input id="rt-number" maxLength={40} value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} placeholder="Opcional" className={FIELD} /></div>
            <div><label htmlFor="rt-date" className={LABEL}>Fecha</label><input id="rt-date" type="date" max={today()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={FIELD} /></div>
          </div>
          <div><label htmlFor="rt-reason" className={LABEL}>Motivo</label><input id="rt-reason" maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder={isReturn ? "Ej: llegó dañado" : "Ej: descuento por pronto pago"} className={FIELD} /></div>
          <p className="text-xs text-gray-600">Baja lo que le debes. Si ya habías pagado, queda como saldo a favor en Cuentas por pagar. El IVA y las retenciones se ajustan solos.</p>
        </form>
      )}
    </Modal>
  )
}
