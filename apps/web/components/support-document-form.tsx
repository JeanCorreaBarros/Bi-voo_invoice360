"use client"

import { useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { ArrowLeft, Plus, Trash2, UserPlus } from "lucide-react"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { SearchPicker } from "@/components/search-picker"
import { Button } from "@/components/ui/button"
import { VendorDialog } from "@/components/vendor-dialog"
import { apiJson } from "@/lib/api-client"
import { formatDay, toDay, today } from "@/lib/dates"
import { pesos } from "@/lib/sales-documents"
import { PAYMENT_METHODS, round2, type SupportDoc, type Vendor } from "@/lib/support-documents"
import { withholdings, type WithholdingPercents } from "@/lib/tax"

type PurchaseOption = { id: number; supplierName: string; supplierNit: string | null; invoiceNumber: string; date: string; total: number }
type Options = { suppliers: Vendor[]; accounts: { id: string; code: string; name: string }[]; expenseAccountId: string | null; numbering: { prefix: string; next: number } | null; purchases: PurchaseOption[] }
type Line = { key: number; description: string; quantity: string; price: string; tax: string }
type FromPurchase = { purchaseId: number; invoiceNumber: string; supplierName: string; supplierNit: string | null; total: number } & WithholdingPercents

const CARD = "bg-white rounded-2xl border border-gray-200 p-4 sm:p-5"
const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const TAXES = [["NONE", "Sin IVA"], ["19", "IVA 19%"], ["5", "IVA 5%"], ["0", "Exento (0%)"]]
let nextKey = 0
const emptyLine = (): Line => ({ key: ++nextKey, description: "", quantity: "1", price: "", tax: "NONE" })
const lineFrom = (l: { description: string; quantity: number; price: number; taxKind: string | null; taxPercent: number | null }): Line =>
  ({ key: ++nextKey, description: l.description, quantity: String(l.quantity), price: String(l.price), tax: l.taxKind === "IVA" ? String(l.taxPercent) : "NONE" })
// Los documentos de antes llevaban un solo IVA: se propone el que más se parece.
function linesOf(doc: SupportDoc): Line[] {
  if (!doc.isOld) return doc.details.map(lineFrom)
  const percent = doc.subtotal > 0 ? Math.round((doc.tax / doc.subtotal) * 100) : 0
  const tax = percent === 0 ? "NONE" : percent <= 10 ? "5" : "19"
  return doc.details.map((d) => ({ ...lineFrom(d), tax }))
}

export function SupportDocumentForm({ doc, purchaseId, onSaved, onCancel }: { doc?: SupportDoc; purchaseId?: string | null; onSaved: (d: SupportDoc) => void; onCancel: () => void }) {
  const [options, setOptions] = useState<Options | null>(null)
  const [form, setForm] = useState({
    supplierId: doc?.supplierId ?? "", date: doc ? toDay(doc.date) : today(), concept: doc?.concept ?? "", note: doc?.note ?? "",
    isCredit: doc?.isCredit ?? false, paymentMethod: doc?.paymentMethod ?? "10", dueDate: doc?.dueDate ? toDay(doc.dueDate) : "", expenseAccountId: doc?.expenseAccountId ?? "",
    retencion: String(doc?.retefuente ?? 0), reteica: String(doc?.reteica ?? 0), reteiva: String(doc?.reteiva ?? 0),
  })
  const [lines, setLines] = useState<Line[]>(() => (doc ? linesOf(doc) : [emptyLine()]))
  const [from, setFrom] = useState<FromPurchase | null>(doc?.purchase ? { purchaseId: doc.purchase.id, invoiceNumber: doc.purchase.invoiceNumber, supplierName: doc.supplierName, supplierNit: doc.supplierNit, total: doc.total, retencion: String(doc.retefuente), reteica: String(doc.reteica), reteiva: String(doc.reteiva) } : null)
  const [vendorOpen, setVendorOpen] = useState<"new" | "edit" | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const set = (patch: Partial<typeof form>) => { setForm((f) => ({ ...f, ...patch })); setError("") }
  const setLine = (key: number, patch: Partial<Line>) => { setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l))); setError("") }

  const pickPurchase = async (id: string) => {
    try {
      const { data } = await apiJson(`support-documents/purchases/${id}`)
      setFrom(data)
      setLines(data.items.map(lineFrom))
      setForm((f) => ({ ...f, supplierId: data.supplierId ?? "", date: data.date, concept: f.concept || `Compra ${data.invoiceNumber}` }))
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo abrir la compra") }
  }
  const loadOptions = () => apiJson("support-documents/options").then((r) => setOptions(r.data))
  useEffect(() => {
    loadOptions().catch((e) => setError(e.message))
    if (purchaseId) pickPurchase(purchaseId)
  }, [purchaseId])

  const vendor = options?.suppliers.find((s) => s.id === form.supplierId) ?? (doc?.supplier?.id === form.supplierId ? { ...doc.supplier, missing: doc.missing } : null)
  const vendors = useMemo(() => (options?.suppliers ?? []).map((s) => ({ id: s.id, label: s.name, detail: s.nit ?? undefined })), [options])
  const purchases = useMemo(() => (options?.purchases ?? []).map((p) => ({ id: String(p.id), label: `${p.invoiceNumber} · ${p.supplierName}`, detail: `${formatDay(p.date)} · ${pesos(p.total)}` })), [options])
  const accounts = useMemo(() => (options?.accounts ?? []).map((a) => ({ id: a.id, label: `${a.code} ${a.name}` })), [options])

  const netOf = (l: Line) => round2((Number(l.quantity) || 0) * (Number(l.price) || 0))
  const taxOf = (l: Line) => round2((netOf(l) * (Number(l.tax) || 0)) / 100)
  const subtotal = round2(lines.reduce((s, l) => s + netOf(l), 0))
  const tax = round2(lines.reduce((s, l) => s + taxOf(l), 0))
  const held = withholdings(subtotal, tax, from ?? form)
  const total = round2(subtotal + tax)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.supplierId) return setError("Elige a quién le compraste")
    setSaving(true); setError("")
    try {
      const { data } = await apiJson(doc ? `support-documents/${doc.id}` : "support-documents", {
        method: doc ? "PUT" : "POST",
        body: JSON.stringify({
          ...form, purchaseId: from?.purchaseId ?? null, expenseAccountId: form.expenseAccountId || null,
          reteFuentePercent: Number(form.retencion || 0), reteIcaPercent: Number(form.reteica || 0), reteIvaPercent: Number(form.reteiva || 0),
          items: lines.filter((l) => l.description.trim() || l.price).map((l) => ({ description: l.description, quantity: Number(l.quantity), price: Number(l.price), taxKind: l.tax === "NONE" ? "NONE" : "IVA", taxPercent: l.tax === "NONE" ? 0 : Number(l.tax) })),
        }),
      })
      toast.success(doc ? "Documento guardado" : "Documento soporte creado")
      onSaved(data)
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo guardar") }
    finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      <div>
        <button type="button" onClick={onCancel} className="flex items-center gap-1.5 text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline"><ArrowLeft className="h-4 w-4" /> Volver</button>
        <h1 className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{doc ? `Editar ${doc.code ?? "documento soporte"}` : "Nuevo documento soporte"}</h1>
        <p className="text-sm text-gray-600">{doc?.code ? "Conserva su número." : options?.numbering ? `Será el ${options.numbering.prefix}-${options.numbering.next}.` : options ? "Sin numeración de documento soporte: queda sin número hasta que la agregues en Configuración → Numeración." : ""}</p>
      </div>

      {doc?.isOld && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Este documento se hizo con el formulario anterior. Elige el vendedor en la lista y revisa el IVA de cada línea antes de guardar.</p>}

      <section className={`${CARD} space-y-4`}>
        <h2 className="font-bold text-gray-900">¿A quién le compraste?</h2>
        {from ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50 border border-blue-200 p-3 text-sm text-blue-900">
            <p>Respalda la compra <b>{from.invoiceNumber}</b> de {from.supplierName}. Los productos, la fecha, los valores y las retenciones salen de ella.</p>
            {!doc && !purchaseId && <Button type="button" size="sm" variant="outline" onClick={() => { setFrom(null); setLines([emptyLine()]) }}>Quitar</Button>}
          </div>
        ) : !doc && purchases.length > 0 && (
          <div>
            <label htmlFor="ds-purchase" className={LABEL}>¿Ya la registraste en Compras? (opcional)</label>
            <SearchPicker id="ds-purchase" value="" options={purchases} onSelect={pickPurchase} placeholder="Busca la compra para no escribirla otra vez" />
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label htmlFor="ds-vendor" className={LABEL}>Vendedor (no obligado a facturar)</label>
            <SearchPicker id="ds-vendor" value={form.supplierId} options={vendors} onSelect={(supplierId) => set({ supplierId })} placeholder="Busca por nombre o documento" />
          </div>
          <Button type="button" variant="outline" className="h-11" onClick={() => setVendorOpen("new")}><UserPlus className="h-4 w-4" /> Nuevo vendedor</Button>
        </div>
        {vendor && (vendor.missing?.length ?? 0) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p>Para enviarlo a la DIAN falta: {vendor.missing?.join(", ")}.</p>
            <Button type="button" size="sm" variant="outline" onClick={() => setVendorOpen("edit")}>Completar</Button>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-4">
          <div>
            <label htmlFor="ds-date" className={LABEL}>Fecha de la compra</label>
            <input id="ds-date" type="date" max={today()} disabled={Boolean(from)} value={form.date} onChange={(e) => set({ date: e.target.value })} className={FIELD} />
          </div>
          <div>
            <label htmlFor="ds-concept" className={LABEL}>Concepto</label>
            <input id="ds-concept" value={form.concept} maxLength={300} onChange={(e) => set({ concept: e.target.value })} placeholder="Ej: Transporte de mercancía" className={FIELD} />
          </div>
        </div>
      </section>

      <section className={`${CARD} space-y-3`}>
        <h2 className="font-bold text-gray-900">Qué compraste</h2>
        {from ? (
          <ul className="divide-y divide-gray-100 text-sm">
            {lines.map((l) => (
              <li key={l.key} className="flex justify-between gap-4 py-2 text-gray-800"><span className="min-w-0 break-words">{l.quantity} × {l.description}{l.tax !== "NONE" && ` (IVA ${l.tax}%)`}</span><span className="tabular-nums font-semibold whitespace-nowrap">{pesos(netOf(l) + taxOf(l))}</span></li>
            ))}
          </ul>
        ) : (
          <>
            {lines.map((l, i) => (
              <div key={l.key} role="group" aria-label={`Línea ${i + 1}`} className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_100px_150px_140px_130px_40px] gap-3 items-end border-b border-gray-100 pb-4 last:border-0">
                <div className="col-span-2 lg:col-span-1">
                  <label htmlFor={`dsd-${l.key}`} className={LABEL}>Descripción</label>
                  <input id={`dsd-${l.key}`} value={l.description} maxLength={500} onChange={(e) => setLine(l.key, { description: e.target.value })} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`dsq-${l.key}`} className={LABEL}>Cantidad</label>
                  <input id={`dsq-${l.key}`} type="number" inputMode="decimal" min="0" step="any" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`dsp-${l.key}`} className={LABEL}>Precio sin IVA</label>
                  <input id={`dsp-${l.key}`} type="number" inputMode="decimal" min="0" step="any" value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`dst-${l.key}`} className={LABEL}>IVA</label>
                  <select id={`dst-${l.key}`} value={l.tax} onChange={(e) => setLine(l.key, { tax: e.target.value })} className={FIELD}>{TAXES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                </div>
                <p className="text-right lg:pb-3 text-sm font-bold text-gray-900 tabular-nums"><span className="block lg:hidden text-xs font-normal text-gray-600">Total</span>{pesos(netOf(l) + taxOf(l))}</p>
                <Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} aria-label={`Quitar línea ${i + 1}`} className="col-span-2 lg:col-span-1 text-red-600 justify-self-end"><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" onClick={() => setLines([...lines, emptyLine()])}><Plus className="h-4 w-4" /> Agregar línea</Button>
            <p className="text-xs text-gray-500">Casi siempre va «Sin IVA»: quien no está obligado a facturar no lo cobra.</p>
          </>
        )}
      </section>

      {!from && (
        <section className={`${CARD} space-y-4`}>
          <div>
            <h2 className="font-bold text-gray-900">Retenciones que le haces al vendedor</h2>
            <p className="text-sm text-gray-600">Se descuentan de lo que le pagas y las debes a la DIAN o al municipio. Si no aplican, déjalas en 0. Pregúntale a tu contador cuáles te tocan.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {([["retencion", "Retención en la fuente (%)", "Sobre el subtotal. Ej: 3,5"], ["reteica", "ReteICA (%)", "9,66 por mil se escribe 0,966"], ["reteiva", "ReteIVA (%)", "Sobre el IVA: 15, o 100 si es del exterior"]] as const).map(([key, label, hint]) => (
              <div key={key}>
                <label htmlFor={`dsw-${key}`} className={LABEL}>{label}</label>
                <input id={`dsw-${key}`} type="number" inputMode="decimal" min="0" max="100" step="any" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} className={FIELD} />
                <p className="text-xs text-gray-500 mt-1">{hint}</p>
              </div>
            ))}
          </div>
          {accounts.length > 0 && (
            <div>
              <label htmlFor="ds-account" className={LABEL}>Cuenta del gasto</label>
              <SearchPicker id="ds-account" value={form.expenseAccountId || options?.expenseAccountId || ""} options={accounts} onSelect={(expenseAccountId) => set({ expenseAccountId })} placeholder="Busca por código o nombre" />
              <p className="text-xs text-gray-500 mt-1">Con ella se hace el comprobante contable y se reporta en la información exógena.</p>
            </div>
          )}
        </section>
      )}

      <section className={`${CARD} grid grid-cols-1 lg:grid-cols-2 gap-6`}>
        <div className="space-y-4">
          <h2 className="font-bold text-gray-900">Cómo se paga</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SelectField label="Forma de pago" value={form.isCredit ? "2" : "1"} options={[["1", "De contado"], ["2", "A crédito"]]} onChange={(v) => set({ isCredit: v === "2" })} />
            <SelectField label="Medio de pago" value={form.paymentMethod} options={Object.entries(PAYMENT_METHODS)} onChange={(paymentMethod) => set({ paymentMethod: paymentMethod || "10" })} />
          </div>
          {form.isCredit && (
            <div>
              <label htmlFor="ds-due" className={LABEL}>Se paga el</label>
              <input id="ds-due" type="date" min={form.date} value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className={FIELD} />
            </div>
          )}
          <div>
            <label htmlFor="ds-note" className={LABEL}>Nota (opcional)</label>
            <textarea id="ds-note" rows={2} maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} className={`${FIELD} h-auto py-2`} />
          </div>
        </div>
        <div className="space-y-2 text-sm text-gray-700">
          <p className="flex justify-between gap-4"><span>Subtotal</span><span className="tabular-nums">{pesos(subtotal)}</span></p>
          {tax > 0 && <p className="flex justify-between gap-4"><span>IVA</span><span className="tabular-nums">{pesos(tax)}</span></p>}
          <p className="flex justify-between gap-4 text-lg font-bold text-gray-900 border-t border-gray-200 pt-2"><span>Total</span><span className="tabular-nums">{pesos(total)}</span></p>
          {held.total > 0 && (
            <>
              {([["Retención en la fuente", held.retencion], ["ReteICA", held.reteica], ["ReteIVA", held.reteiva]] as const).filter(([, v]) => v > 0).map(([label, v]) => (
                <p key={label} className="flex justify-between gap-4"><span>{label}</span><span className="tabular-nums">-{pesos(v)}</span></p>
              ))}
              <p className="flex justify-between gap-4 font-bold text-gray-900 border-t border-gray-200 pt-2"><span>Le pagas al vendedor</span><span className="tabular-nums">{pesos(round2(total - held.total))}</span></p>
            </>
          )}
        </div>
      </section>

      {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
        <Button type="submit" disabled={saving || !options} className={PRIMARY}>{saving ? "Guardando..." : doc ? "Guardar cambios" : "Crear documento soporte"}</Button>
      </div>

      <VendorDialog open={Boolean(vendorOpen)} vendor={vendorOpen === "edit" ? vendor : null} missing={vendorOpen === "edit" ? vendor?.missing : undefined}
        start={!form.supplierId && (from || doc) ? { name: (from ?? doc)!.supplierName, nit: (from ?? doc)!.supplierNit ?? "" } : undefined}
        onClose={() => setVendorOpen(null)} onSaved={async (v) => { await loadOptions().catch(() => {}); set({ supplierId: v.id }); setVendorOpen(null) }} />
    </form>
  )
}
