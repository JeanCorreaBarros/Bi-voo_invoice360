"use client"

import { useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { ArrowLeft, Plus, Trash2, UserPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CustomerDialog } from "@/components/customer-dialog"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { SearchPicker } from "@/components/search-picker"
import { CreditNotice } from "@/components/credit-notice"
import { apiJson } from "@/lib/api-client"
import { usePricing } from "@/lib/price-list"
import { toDay, today } from "@/lib/dates"
import { DOC_INFO, PAYMENT_TERMS, pesos, units, type DocOptions, type DocType, type SalesDoc } from "@/lib/sales-documents"
import { AiuFields, TaxSelect } from "@/components/tax-fields"
import { aiuForm, DEFAULT_TAX_CODE, documentTotals, lineTax, readTax, taxCode, taxRows, type AiuForm, type SavedAiu, type Tax, type TaxKind } from "@/lib/tax"

export type Product = { id: string; name: string; sku: string; price: number; stock: number; type: string; taxKind?: TaxKind; taxPercent: number | null; allowsDecimals: boolean; active: boolean }
type Customer = { id: string; name: string; nit: string | null; address: string | null; active: boolean; priceListId?: string | null; creditDays?: number | null }
export type Line = { key: number; productId: string; quantity: string; price: string; discount: string; tax: string; description: string }

const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
let nextKey = 0
export const emptyLine = (): Line => ({ key: ++nextKey, productId: "", quantity: "1", price: "", discount: "", tax: DEFAULT_TAX_CODE, description: "" })
const inDays = (n: number) => toDay(new Date(Date.now() + n * 86400000))

function amounts(l: Line) {
  const gross = round2((Number(l.price) || 0) * (Number(l.quantity) || 0))
  const discount = round2(Number(l.discount) || 0)
  const tax = lineTax(gross - discount, readTax(l.tax).taxPercent)
  return { gross, discount, tax, total: round2(gross - discount + tax) }
}

export const totalsOf = (lines: Line[], aiu: AiuForm | null = null) =>
  documentTotals(lines.map((l) => ({ quantity: Number(l.quantity) || 0, price: Number(l.price) || 0, discount: round2(Number(l.discount) || 0), tax: l.tax })), aiu)

/** Lo que se envía a la API de cada línea que ya tiene producto. */
export const itemsOf = (lines: Line[]) => lines.filter((l) => l.productId).map((l) => ({
  productId: l.productId, quantity: Number(l.quantity), price: Number(l.price || 0), discount: Number(l.discount || 0), ...readTax(l.tax), description: l.description,
}))

type SavedLine = Tax & { productId: string; quantity: number; price: number | string; discount: number | string; description: string | null; product?: Tax }
/** Con AIU, los precios vuelven como se escribieron y sin los renglones que calcula el programa. */
export const linesFrom = (items: SavedLine[], aiu?: SavedAiu | null): Line[] =>
  (aiu ? items.slice(0, aiu.inputs.length).map((l, i) => ({ ...l, ...aiu.inputs[i] })) : items).map((l) => ({ key: ++nextKey, productId: l.productId, quantity: String(l.quantity), price: String(Number(l.price)), discount: Number(l.discount) ? String(Number(l.discount)) : "", tax: taxCode(l.taxKind === "NONE" ? l.product ?? {} : l), description: l.description ?? "" }))

/** Al cambiar de lista de precios solo se mueven los precios que nadie escribió a mano. */
export const repriced = (lines: Line[], products: Product[], before: (p: Product) => number, after: (p: Product) => number) => lines.map((l) => {
  const p = products.find((x) => x.id === l.productId)
  return p && l.price !== "" && Math.abs(Number(l.price) - before(p)) < 0.005 ? { ...l, price: String(after(p)) } : l
})

export function LineItems({ lines, onChange, products, priceOf = (p) => p.price, checkStock = false, untaxed = false, hint }: {
  lines: Line[]; onChange: (lines: Line[]) => void; products: Product[]; priceOf?: (p: Product) => number; checkStock?: boolean; untaxed?: boolean; hint?: string
}) {
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const productOptions = useMemo(() => products.map((p) => ({
    id: p.id, label: p.name, detail: [p.sku, pesos(priceOf(p)), ["SERVICE", "KIT"].includes(p.type) ? null : `Hay ${units(p.stock)}`].filter(Boolean).join(" · "),
  })), [products, priceOf])
  const setLine = (key: number, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const pickProduct = (key: number, id: string) => {
    const p = byId.get(id)
    if (p) setLine(key, { productId: id, price: String(priceOf(p)), tax: taxCode(p) })
  }

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-3">
      <h2 className="font-bold text-gray-900">Productos y servicios</h2>
      {hint && <p className="text-sm text-gray-600">{hint}</p>}
      {lines.map((l, i) => {
        const p = byId.get(l.productId)
        const a = amounts(l)
        const short = checkStock && p && !["SERVICE", "KIT"].includes(p.type) && Number(l.quantity) > p.stock
        return (
          <div key={l.key} role="group" aria-label={`Producto ${i + 1}`} className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_90px_130px_110px_130px_130px_40px] gap-3 items-end border-b border-gray-100 pb-4 last:border-0">
            <div className="col-span-2 lg:col-span-1">
              <label htmlFor={`p-${l.key}`} className={LABEL}>Producto o servicio</label>
              <SearchPicker id={`p-${l.key}`} value={l.productId} options={productOptions} onSelect={(id) => pickProduct(l.key, id)} placeholder="Busca por nombre o código" />
            </div>
            <Num id={`q-${l.key}`} label="Cantidad" value={l.quantity} step={!p || p.allowsDecimals || p.type === "SERVICE" ? "0.01" : "1"} onChange={(v) => setLine(l.key, { quantity: v })} />
            <Num id={`v-${l.key}`} label="Precio sin impuesto" value={l.price} onChange={(v) => setLine(l.key, { price: v })} />
            <Num id={`d-${l.key}`} label="Descuento $" value={l.discount} placeholder="0" onChange={(v) => setLine(l.key, { discount: v })} />
            <div>
              <label htmlFor={`t-${l.key}`} className={LABEL}>Impuesto</label>
              <TaxSelect id={`t-${l.key}`} value={l.tax} none={untaxed} onChange={(tax) => setLine(l.key, { tax })} />
            </div>
            <div className="text-right lg:pb-3">
              <span className="block lg:hidden text-xs text-gray-600">Total</span>
              <span className="text-sm font-bold text-gray-900 tabular-nums">{pesos(untaxed ? a.gross - a.discount : a.total)}</span>
            </div>
            <Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => onChange(lines.filter((x) => x.key !== l.key))} aria-label={`Quitar producto ${i + 1}`} className="text-red-600 justify-self-end">
              <Trash2 className="h-4 w-4" />
            </Button>
            {short && <p className="col-span-2 lg:col-span-7 text-sm text-red-700">Solo hay {units(p.stock)} de {p.name}</p>}
            {a.discount > a.gross && <p className="col-span-2 lg:col-span-7 text-sm text-red-700">El descuento supera el valor de la línea</p>}
            <input aria-label={`Detalle del producto ${i + 1}`} value={l.description} maxLength={500} onChange={(e) => setLine(l.key, { description: e.target.value })} placeholder="Detalle (opcional): color, medida, condición..." className={`${FIELD} col-span-2 lg:col-span-7`} />
          </div>
        )
      })}
      <Button type="button" variant="outline" onClick={() => onChange([...lines, emptyLine()])}><Plus className="h-4 w-4" /> Agregar línea</Button>
    </section>
  )
}

export function SalesDocumentForm({ type, doc, onSaved, onCancel }: {
  type: DocType; doc?: SalesDoc; onSaved: (d: SalesDoc) => void; onCancel: () => void
}) {
  const info = DOC_INFO[type]
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [options, setOptions] = useState<DocOptions | null>(null)
  const [form, setForm] = useState({
    customerId: doc?.customerId ?? "", date: doc ? toDay(doc.date) : today(),
    validUntil: type !== "QUOTE" ? "" : doc ? (doc.validUntil ? toDay(doc.validUntil) : "") : inDays(15),
    paymentTermDays: String(doc?.paymentTermDays ?? 0), sellerId: doc?.sellerId ?? "", note: doc?.note ?? "",
    warehouseId: "", deliveryAddress: "", carrier: "",
  })
  const [lines, setLines] = useState<Line[]>(() => doc
    ? linesFrom(doc.lines, doc.aiu)
    : [emptyLine()])
  const [aiu, setAiu] = useState<AiuForm | null>(() => aiuForm(doc?.aiu))
  const [newCustomer, setNewCustomer] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    Promise.all([apiJson("customers"), apiJson("products"), apiJson("sales-documents/options")])
      .then(([c, p, o]) => {
        setCustomers(c.filter((x: Customer) => x.active)); setProducts(p.filter((x: Product) => x.active)); setOptions(o.data)
        setForm((f) => ({ ...f, warehouseId: f.warehouseId || o.data.warehouses[0]?.id || "" }))
      })
      .catch((err) => toast.error(err.message))
  }, [])

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const customerOptions = useMemo(() => customers.map((c) => ({ id: c.id, label: c.name, detail: c.nit ?? undefined })), [customers])

  const pricing = usePricing((before, after) => setLines((prev) => repriced(prev, products, before, after)))
  // El documento guardado conserva sus precios; la lista del cliente vale para lo que se agregue.
  useEffect(() => { if (doc && customers.length) pricing.use(customers.find((c) => c.id === doc.customerId)?.priceListId) }, [customers.length > 0])
  const pickCustomer = (id: string, list = customers) => {
    const c = list.find((x) => x.id === id)
    set({ customerId: id, deliveryAddress: c?.address ?? "", ...(c?.creditDays != null ? { paymentTermDays: String(c.creditDays) } : {}) })
    pricing.choose(c?.priceListId)
  }
  const totals = totalsOf(lines, aiu)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const items = itemsOf(lines)
    if (!form.customerId) return setError("Elige el cliente")
    if (items.length === 0) return setError("Agrega al menos un producto o servicio")
    setSaving(true); setError("")
    try {
      const body = {
        ...form, type, paymentTermDays: Number(form.paymentTermDays),
        items, aiu,
      }
      const res = await apiJson(doc ? `sales-documents/${doc.id}` : "sales-documents", { method: doc ? "PUT" : "POST", body: JSON.stringify(body) })
      toast.success(`${info.name} ${res.data.code} guardada`)
      onSaved(res.data)
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo guardar") }
    finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="flex items-center gap-3">
        <Button type="button" variant="ghost" size="icon" onClick={onCancel} aria-label="Volver"><ArrowLeft className="h-5 w-5" /></Button>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{doc ? `Editar ${doc.code}` : info.create}</h1>
      </div>

      <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <div className="flex items-end justify-between gap-2">
            <label htmlFor="doc-customer" className={LABEL}>Cliente</label>
            <button type="button" onClick={() => setNewCustomer(true)} className="mb-1.5 text-sm font-semibold text-[hsl(209,79%,35%)] hover:underline inline-flex items-center gap-1"><UserPlus className="h-4 w-4" /> Nuevo cliente</button>
          </div>
          <SearchPicker id="doc-customer" value={form.customerId} options={customerOptions} onSelect={(id) => pickCustomer(id)} placeholder="Busca por nombre o documento" />
        </div>
        <div>
          <label htmlFor="doc-date" className={LABEL}>Fecha</label>
          <input id="doc-date" type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} className={FIELD} />
        </div>
        {type === "QUOTE" && (
          <div>
            <label htmlFor="doc-valid" className={LABEL}>Válida hasta</label>
            <input id="doc-valid" type="date" min={form.date} value={form.validUntil} onChange={(e) => set({ validUntil: e.target.value })} className={FIELD} />
          </div>
        )}
        <SelectField label="Forma de pago" value={form.paymentTermDays === "0" ? "" : form.paymentTermDays} options={PAYMENT_TERMS.slice(1)} empty="Contado" onChange={(v) => set({ paymentTermDays: v || "0" })} />
        <SelectField label="Vendedor (opcional)" value={form.sellerId} options={(options?.sellers ?? []).map((s) => [s.id, s.name])} empty="Sin vendedor" onChange={(v) => set({ sellerId: v })} />
        {pricing.lists.length > 0 && <SelectField label="Lista de precios" value={pricing.listId} options={pricing.lists.map((l) => [l.id, l.name])} empty="Precio general" onChange={pricing.choose} />}
        {type === "DELIVERY_NOTE" && (
          <DeliveryFields value={form} onChange={set} warehouses={options?.warehouses ?? []} />
        )}
      </section>
      <CreditNotice customerId={form.customerId} total={totals.total} onCredit={form.paymentTermDays !== "0"} />

      <LineItems lines={lines} onChange={setLines} products={products} priceOf={pricing.priceOf} checkStock={type === "DELIVERY_NOTE"} untaxed={Boolean(aiu)} />
      {type !== "DELIVERY_NOTE" && <AiuFields value={aiu} onChange={setAiu} totals={totals} />}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
          <label htmlFor="doc-note" className={LABEL}>Notas para el cliente (opcional)</label>
          <textarea id="doc-note" rows={4} maxLength={2000} value={form.note} onChange={(e) => set({ note: e.target.value })} className={`${FIELD} h-auto py-2.5`} placeholder="Tiempo de entrega, garantía, condiciones..." />
        </section>
        <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5"><Totals subtotal={totals.gross} discount={totals.discount} taxes={taxRows(totals)} total={totals.total} /></section>
      </div>

      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
        <Button type="submit" disabled={saving} className={PRIMARY}>{saving ? "Guardando..." : `Guardar ${info.name.toLowerCase()}`}</Button>
      </div>

      <CustomerDialog open={newCustomer} onClose={() => setNewCustomer(false)} onSaved={(c) => {
        const list = [{ ...c, active: true }, ...customers]
        setCustomers(list); pickCustomer(c.id, list); setNewCustomer(false)
      }} />
    </form>
  )
}

function Num({ id, label, value, onChange, step = "0.01", placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; step?: string; placeholder?: string }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} type="number" min="0" step={step} inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </div>
  )
}

export function Totals({ subtotal, discount, taxes, total }: { subtotal: number | string; discount: number | string; taxes: [string, number][]; total: number | string }) {
  const rows: [string, string][] = [["Subtotal", pesos(subtotal)], ...(Number(discount) > 0 ? [["Descuentos", `-${pesos(discount)}`] as [string, string]] : []), ...taxes.map(([label, value]) => [label, pesos(value)] as [string, string])]
  return (
    <dl className="space-y-2 text-sm text-gray-700 tabular-nums">
      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt>{k}</dt><dd>{v}</dd></div>)}
      <div className="flex justify-between gap-4 border-t border-gray-200 pt-3 text-lg font-bold text-gray-900"><dt>Total</dt><dd>{pesos(total)}</dd></div>
    </dl>
  )
}

export type Delivery = { warehouseId: string; deliveryAddress: string; carrier: string }
export function DeliveryFields({ value, onChange, warehouses }: { value: Delivery; onChange: (p: Partial<Delivery>) => void; warehouses: DocOptions["warehouses"] }) {
  return (
    <>
      <SelectField label="Sale de la bodega" value={value.warehouseId} options={warehouses.map((w) => [w.id, w.name])} onChange={(v) => onChange({ warehouseId: v })} />
      <div>
        <label htmlFor="doc-address" className={LABEL}>Entregar en</label>
        <input id="doc-address" maxLength={300} value={value.deliveryAddress} onChange={(e) => onChange({ deliveryAddress: e.target.value })} className={FIELD} placeholder="Dirección de entrega" />
      </div>
      <div>
        <label htmlFor="doc-carrier" className={LABEL}>Quién transporta (opcional)</label>
        <input id="doc-carrier" maxLength={200} value={value.carrier} onChange={(e) => onChange({ carrier: e.target.value })} className={FIELD} placeholder="Nombre, empresa o placa" />
      </div>
    </>
  )
}
