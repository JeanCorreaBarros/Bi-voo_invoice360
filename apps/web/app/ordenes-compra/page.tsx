"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { ArrowLeft, Download, Mail, Pencil, Plus, Search, ShoppingCart, Trash2, UserPlus } from "lucide-react"
import { FIELD, LABEL } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, LINK, Modal, ModalButtons, PRIMARY, PageTitle, Pager, PurchasePage, Tabs, saveFile, useDelayed } from "@/components/purchase-parts"
import { SearchPicker } from "@/components/search-picker"
import { TaxSelect } from "@/components/tax-fields"
import { Button } from "@/components/ui/button"
import { VendorDialog } from "@/components/vendor-dialog"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { errorMessage, type PurchaseOrder } from "@/lib/purchases"
import { pesos, units } from "@/lib/sales-documents"
import type { Vendor } from "@/lib/support-documents"
import { DEFAULT_TAX_CODE, readTax, sumLines, taxCode, taxRows, type TaxKind } from "@/lib/tax"

const PATH = "/ordenes-compra"
const PAGE_SIZE = 20
const isPending = (o: PurchaseOrder) => o.status === "OPEN" && o.progress !== "DONE"

export default function PurchaseOrdersPage() {
  return <PurchasePage><Suspense><Content /></Suspense></PurchasePage>
}

// ?nueva=1 abre el formulario y ?ver=3 una orden.
function Content() {
  const params = useSearchParams()
  const router = useRouter()
  const can = useCan()
  const [editing, setEditing] = useState<PurchaseOrder | null>(null)
  const id = params.get("ver")
  if (editing) return <OrderForm order={editing} onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />
  if (params.get("nueva") && can("purchase.manage")) return <OrderForm onCancel={() => router.push(PATH)} onSaved={(o) => router.replace(`${PATH}?ver=${o.id}`)} />
  if (id) return <Detail key={id} id={id} onEdit={setEditing} />
  return <List />
}

function OrderBadge({ order }: { order: PurchaseOrder }) {
  if (order.status === "CANCELLED") return <Badge tone="gray">Anulada</Badge>
  if (order.progress === "DONE") return <Badge tone="green">Recibida</Badge>
  if (order.status === "CLOSED") return <Badge tone="gray">Cerrada</Badge>
  if (order.isLate) return <Badge tone="red">Atrasada</Badge>
  return order.progress === "PARTIAL" ? <Badge tone="amber">Recibida en parte</Badge> : <Badge tone="blue">Pendiente</Badge>
}

function List() {
  const can = useCan()
  const router = useRouter()
  const [orders, setOrders] = useState<PurchaseOrder[] | null>(null)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<"pending" | "all">("pending")
  const [page, setPage] = useState(1)
  const [error, setError] = useState("")
  const term = useDelayed(search)
  useEffect(() => {
    let alive = true
    apiJson(`purchase-orders?search=${encodeURIComponent(term)}`).then((r) => { if (alive) { setOrders(r.data); setPage(1); setError("") } }).catch((e) => alive && setError(e.message))
    return () => { alive = false }
  }, [term])
  const found = orders?.filter((o) => filter === "all" || isPending(o)) ?? []
  return (
    <>
      <PageTitle title="Órdenes de compra" about="Lo que les pides a tus proveedores. No mueve inventario ni contabilidad hasta que llega y registras la compra">
        {can("purchase.manage") && <Button className={`h-11 rounded-xl ${PRIMARY}`} onClick={() => router.push(`${PATH}?nueva=1`)}><Plus className="h-4 w-4" /> Nueva orden</Button>}
      </PageTitle>
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <Tabs label="Qué ver" value={filter} onChange={(f) => { setFilter(f); setPage(1) }} options={[["pending", "Por recibir"], ["all", "Todas"]]} />
        <div className="relative flex-1 sm:max-w-sm sm:ml-auto">
          <Search className="absolute left-3 top-3.5 h-4 w-4 text-gray-400" aria-hidden />
          <input aria-label="Buscar orden" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Número, proveedor o producto" className={`${FIELD} pl-9`} />
        </div>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!orders ? !error && <p className="py-12 text-center text-sm text-gray-600">Cargando...</p> : found.length === 0 ? (
        <Empty>{term ? "Nada coincide con la búsqueda." : orders.length ? "No tienes órdenes por recibir." : "Todavía no hay órdenes de compra."}</Empty>
      ) : (
        <>
          <ul className={`${CARD} divide-y divide-gray-100`}>
            {found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((o) => (
              <li key={o.id}>
                <Link href={`${PATH}?ver=${o.id}`} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-gray-50">
                  <span className="min-w-0">
                    <span className="block font-semibold text-gray-900 break-words">{o.code} · {o.supplierName}</span>
                    <span className="block text-sm text-gray-600 break-words">{o.lines.map((l) => `${units(l.quantity)} ${l.name}`).join(", ")}</span>
                    <span className="block text-xs text-gray-600">{formatDay(o.day)}{o.expectedDay && ` · llega ${formatDay(o.expectedDay)}`}{o.user && ` · ${o.user}`}</span>
                  </span>
                  <span className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0"><b className="text-gray-900 tabular-nums">{pesos(o.total)}</b><OrderBadge order={o} /></span>
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={page} pages={Math.ceil(found.length / PAGE_SIZE)} onChange={setPage} />
        </>
      )}
    </>
  )
}

function Detail({ id, onEdit }: { id: string; onEdit: (o: PurchaseOrder) => void }) {
  const can = useCan()
  const [order, setOrder] = useState<PurchaseOrder | null>(null)
  const [error, setError] = useState("")
  const [mailing, setMailing] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => apiJson(`purchase-orders/${id}`).then((r) => setOrder(r.data)).catch((e) => setError(e.message)), [id])
  useEffect(() => { load() }, [load])

  const back = <Link href={PATH} className="flex items-center gap-1.5 text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline w-fit"><ArrowLeft className="h-4 w-4" /> Órdenes de compra</Link>
  if (error) return <>{back}<ErrorBox>{error}</ErrorBox></>
  if (!order) return <p className="py-16 text-center text-sm text-gray-600">Cargando...</p>
  const manage = can("purchase.manage")
  const setStatus = async (status: string, question: string) => {
    if (question && !window.confirm(question)) return
    setBusy(true)
    try { await apiJson(`purchase-orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }); await load() }
    catch (err) { toast.error(errorMessage(err), { duration: 7000 }) } finally { setBusy(false) }
  }
  return (
    <>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex flex-wrap items-center gap-3">Orden {order.code} <OrderBadge order={order} /></h1>
          <p className="text-gray-900 font-semibold break-words">{order.supplierName}</p>
          <p className="text-sm text-gray-600">{formatDay(order.day)}{order.expectedDay && ` · llega el ${formatDay(order.expectedDay)}`}{order.user && ` · la hizo ${order.user}`}</p>
          {order.emailedAt && <p className="text-sm text-gray-600 break-words">Enviada a {order.emailedTo} el {formatDay(order.emailedAt)}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => saveFile(`purchase-orders/${id}/pdf`, `${order.code}.pdf`).catch((err) => toast.error(errorMessage(err)))}><Download className="h-4 w-4" /> PDF</Button>
          {manage && order.status !== "CANCELLED" && <Button variant="outline" onClick={() => setMailing(true)}><Mail className="h-4 w-4" /> Enviar por correo</Button>}
          {manage && order.status === "OPEN" && order.progress === "NONE" && <Button variant="outline" onClick={() => onEdit(order)}><Pencil className="h-4 w-4" /> Editar</Button>}
          {manage && isPending(order) && <Button asChild className={PRIMARY}><Link href={`/compras?orden=${order.id}`}><ShoppingCart className="h-4 w-4" /> Llegó: registrar la compra</Link></Button>}
        </div>
      </div>
      <section className={`${CARD} p-4 sm:p-5`}>
        <ul className="divide-y divide-gray-100">
          {order.lines.map((l) => (
            <li key={l.id} className="py-3 grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto_140px] sm:gap-6 sm:items-center text-sm">
              <span className="min-w-0"><b className="block text-gray-900 break-words">{l.name}</b><span className="text-gray-600">{units(l.quantity)} × {pesos(l.cost)}</span></span>
              <span className={l.pending > 0 ? "text-amber-900" : "text-emerald-800"}>{l.pending === 0 ? "Llegó completo" : l.received > 0 ? `Llegaron ${units(l.received)}, faltan ${units(l.pending)}` : `Faltan ${units(l.pending)}`}</span>
              <b className="sm:text-right text-gray-900 tabular-nums">{pesos(l.total)}</b>
            </li>
          ))}
        </ul>
        <dl className="sm:ml-auto sm:w-72 border-t border-gray-200 pt-3 space-y-1 text-sm text-gray-700">
          <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{pesos(order.subtotal)}</dd></div>
          <div className="flex justify-between"><dt>Impuestos</dt><dd className="tabular-nums">{pesos(order.tax)}</dd></div>
          <div className="flex justify-between text-base font-bold text-gray-900"><dt>Total</dt><dd className="tabular-nums">{pesos(order.total)}</dd></div>
        </dl>
        {order.note && <p className="mt-4 text-sm text-gray-700 whitespace-pre-wrap break-words"><b>Nota:</b> {order.note}</p>}
      </section>
      {order.purchases.length > 0 && (
        <section className={`${CARD} p-4 sm:p-5`}>
          <h2 className="font-bold text-gray-900">Compras de esta orden</h2>
          <ul className="mt-1 divide-y divide-gray-100 text-sm">
            {order.purchases.map((p) => <li key={p.id} className={`py-2 flex justify-between gap-4 ${p.status === "CANCELLED" ? "line-through text-gray-500" : "text-gray-800"}`}><span>Factura {p.invoiceNumber} · {formatDay(p.date)}</span><span className="tabular-nums">{pesos(p.total)}</span></li>)}
          </ul>
        </section>
      )}
      {manage && order.status !== "CANCELLED" && order.progress !== "DONE" && (
        <div className="flex flex-wrap gap-4 text-sm">
          {order.status === "CLOSED" ? <button type="button" disabled={busy} className={LINK} onClick={() => setStatus("OPEN", "")}>Volver a abrirla</button>
            : order.progress === "PARTIAL" ? <button type="button" disabled={busy} className={LINK} onClick={() => setStatus("CLOSED", "¿Cerrar la orden? Lo que falta ya no se espera.")}>Cerrar: ya no llega lo que falta</button>
              : <button type="button" disabled={busy} className="font-semibold text-red-700 hover:underline" onClick={() => setStatus("CANCELLED", `¿Anular la orden ${order.code}?`)}>Anular la orden</button>}
        </div>
      )}
      {mailing && <MailDialog order={order} onClose={() => setMailing(false)} onSent={() => { setMailing(false); load() }} />}
    </>
  )
}

function MailDialog({ order, onClose, onSent }: { order: PurchaseOrder; onClose: () => void; onSent: () => void }) {
  const [email, setEmail] = useState(order.emailedTo ?? order.supplier?.email ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    try { toast.success((await apiJson(`purchase-orders/${order.id}/email`, { method: "POST", body: JSON.stringify({ email }) })).message); onSent() }
    catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open busy={busy} onClose={onClose} title={`Enviar la orden ${order.code}`} about="Le llega al proveedor con el PDF, desde el correo de tu empresa."
      footer={<><ErrorBox>{error}</ErrorBox><ModalButtons onClose={onClose} busy={busy} form="mail-form" label="Enviar" working="Enviando..." /></>}>
      <form id="mail-form" noValidate onSubmit={send}><label htmlFor="po-mail" className={LABEL}>Correo del proveedor</label><input id="po-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} /></form>
    </Modal>
  )
}

type Product = { id: string; name: string; sku: string; cost: number | null; type: string; taxKind?: TaxKind; taxPercent?: number | null }
type Line = { key: number; productId: string; quantity: string; cost: string; tax: string }
let nextKey = 0
const emptyLine = (): Line => ({ key: ++nextKey, productId: "", quantity: "1", cost: "", tax: DEFAULT_TAX_CODE })

function OrderForm({ order, onSaved, onCancel }: { order?: PurchaseOrder; onSaved: (o: PurchaseOrder) => void; onCancel: () => void }) {
  const can = useCan()
  const [suppliers, setSuppliers] = useState<Vendor[] | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [form, setForm] = useState({ supplierId: order?.supplierId ?? "", date: order?.day ?? today(), expectedDate: order?.expectedDay ?? "", note: order?.note ?? "" })
  const [lines, setLines] = useState<Line[]>(() => order?.lines.map((l) => ({ key: ++nextKey, productId: l.productId, quantity: String(l.quantity), cost: String(l.cost), tax: taxCode(l) })) ?? [emptyLine()])
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const loadSuppliers = () => apiJson("suppliers").then(setSuppliers)
  useEffect(() => {
    loadSuppliers().catch((e) => setError(e.message))
    apiJson("products").then((list: Product[]) => setProducts(list.filter((p) => p.type !== "SERVICE"))).catch((e) => setError(e.message))
  }, [])

  const setLine = (key: number, patch: Partial<Line>) => { setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l))); setError("") }
  const supplierOptions = useMemo(() => (suppliers ?? []).map((s) => ({ id: s.id, label: s.name, detail: s.nit ?? undefined })), [suppliers])
  const productOptions = useMemo(() => products.map((p) => ({ id: p.id, label: p.name, detail: p.sku })), [products])
  const pick = (key: number, productId: string) => {
    const p = products.find((x) => x.id === productId)
    // Lo que se vende con impuesto al consumo se compra casi siempre con IVA.
    setLine(key, { productId, cost: String(p?.cost || ""), tax: !p || p.taxKind === "INC" ? DEFAULT_TAX_CODE : taxCode(p) })
  }
  const netOf = (l: Line) => Math.round((Number(l.quantity) || 0) * (Number(l.cost) || 0) * 100) / 100
  const totals = sumLines(lines.map((l) => ({ net: netOf(l), ...readTax(l.tax) })))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError("")
    try {
      const { data } = await apiJson(order ? `purchase-orders/${order.id}` : "purchase-orders", {
        method: order ? "PUT" : "POST", body: JSON.stringify({ ...form, items: lines.filter((l) => l.productId).map((l) => ({ productId: l.productId, quantity: Number(l.quantity), cost: Number(l.cost), ...readTax(l.tax) })) }),
      })
      toast.success(order ? "Orden guardada" : `Orden ${data.code} creada`)
      onSaved(data)
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-5">
      <div>
        <button type="button" onClick={onCancel} className="flex items-center gap-1.5 text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline"><ArrowLeft className="h-4 w-4" /> Volver</button>
        <h1 className="mt-2 text-xl sm:text-2xl font-bold text-gray-900">{order ? `Editar orden ${order.code}` : "Nueva orden de compra"}</h1>
      </div>
      <section className={`${CARD} p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 min-w-0"><label htmlFor="po-supplier" className={LABEL}>Proveedor</label><SearchPicker id="po-supplier" value={form.supplierId} options={supplierOptions} onSelect={(supplierId) => { setForm({ ...form, supplierId }); setError("") }} placeholder="Busca por nombre o documento" /></div>
          {can("supplier.manage") && <Button type="button" variant="outline" className="h-11" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Nuevo proveedor</Button>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label htmlFor="po-date" className={LABEL}>Fecha</label><input id="po-date" type="date" max={today()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={FIELD} /></div>
          <div><label htmlFor="po-expected" className={LABEL}>Debe llegar el (opcional)</label><input id="po-expected" type="date" min={form.date} value={form.expectedDate} onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} className={FIELD} /></div>
        </div>
      </section>
      <section className={`${CARD} p-4 sm:p-5 space-y-4`}>
        <h2 className="font-bold text-gray-900">Qué pides</h2>
        {lines.map((l, i) => (
          <div key={l.key} role="group" aria-label={`Producto ${i + 1}`} className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_110px_160px_150px_130px_40px] gap-3 items-end border-b border-gray-100 pb-4 last:border-0 last:pb-0">
            <div className="col-span-2 lg:col-span-1"><label htmlFor={`pop-${l.key}`} className={LABEL}>Producto</label><SearchPicker id={`pop-${l.key}`} value={l.productId} options={productOptions} onSelect={(id) => pick(l.key, id)} placeholder="Busca por nombre o código" /></div>
            <div><label htmlFor={`poq-${l.key}`} className={LABEL}>Cantidad</label><input id={`poq-${l.key}`} type="number" inputMode="decimal" min="0" step="any" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} className={FIELD} /></div>
            <div><label htmlFor={`poc-${l.key}`} className={LABEL}>Costo sin IVA</label><input id={`poc-${l.key}`} type="number" inputMode="decimal" min="0" step="any" value={l.cost} onChange={(e) => setLine(l.key, { cost: e.target.value })} className={FIELD} /></div>
            <div><label htmlFor={`pot-${l.key}`} className={LABEL}>Impuesto</label><TaxSelect id={`pot-${l.key}`} value={l.tax} onChange={(tax) => setLine(l.key, { tax })} /></div>
            <p className="text-right lg:pb-3 text-sm font-bold text-gray-900 tabular-nums"><span className="block lg:hidden text-xs font-normal text-gray-600">Sin impuesto</span>{pesos(netOf(l))}</p>
            <Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} aria-label={`Quitar producto ${i + 1}`} className="col-span-2 lg:col-span-1 text-red-600 justify-self-end"><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" onClick={() => setLines([...lines, emptyLine()])}><Plus className="h-4 w-4" /> Agregar producto</Button>
      </section>
      <section className={`${CARD} p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-6`}>
        <div><label htmlFor="po-note" className={LABEL}>Nota para el proveedor (opcional)</label><textarea id="po-note" rows={3} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`${FIELD} h-auto py-2`} /></div>
        <dl className="space-y-2 text-sm text-gray-700">
          {([["Subtotal", totals.subtotal], ...taxRows(totals)] as [string, number][]).map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt>{label}</dt><dd className="tabular-nums">{pesos(value)}</dd></div>)}
          <div className="flex justify-between gap-4 text-lg font-bold text-gray-900 border-t border-gray-200 pt-2"><dt>Total</dt><dd className="tabular-nums">{pesos(totals.total)}</dd></div>
        </dl>
      </section>
      <ErrorBox>{error}</ErrorBox>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancelar</Button>
        <Button type="submit" disabled={busy || !suppliers} className={PRIMARY}>{busy ? "Guardando..." : order ? "Guardar cambios" : "Crear orden"}</Button>
      </div>
      <VendorDialog open={adding} supplier onClose={() => setAdding(false)} onSaved={async (v) => { await loadSuppliers().catch(() => {}); setForm((f) => ({ ...f, supplierId: v.id })); setAdding(false) }} />
    </form>
  )
}
