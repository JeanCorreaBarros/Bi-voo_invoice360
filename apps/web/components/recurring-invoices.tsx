"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import toast from "react-hot-toast"
import { AlertTriangle, ArrowLeft, FileText, Pause, Pencil, Play, Plus, Trash2, UserPlus } from "lucide-react"
import { CustomerDialog } from "@/components/customer-dialog"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { emptyLine, itemsOf, LineItems, linesFrom, repriced, Totals, totalsOf, type Line, type Product } from "@/components/sales-document-form"
import { SearchPicker } from "@/components/search-picker"
import { AiuFields } from "@/components/tax-fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { WithholdingFields, WithholdingTotals } from "@/components/withholding-fields"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { usePricing } from "@/lib/price-list"
import { aiuForm, taxLabel, taxRows, type AiuForm, type SavedAiu, type TaxKind } from "@/lib/tax"
import { PAYMENT_TERMS, pesos, termLabel, units, type DocOptions } from "@/lib/sales-documents"

const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const CARD = "bg-white rounded-2xl border border-gray-200"
const FREQUENCIES: [string, string][] = [
  ["WEEKLY", "Cada semana"], ["BIWEEKLY", "Cada 14 días"], ["MONTHLY", "Cada mes"], ["BIMONTHLY", "Cada 2 meses"],
  ["QUARTERLY", "Cada 3 meses"], ["SEMIANNUAL", "Cada 6 meses"], ["YEARLY", "Cada año"],
]
const frequencyLabel = (f: string) => FREQUENCIES.find(([v]) => v === f)?.[1] ?? f
const INVOICE_STATUS: Record<string, string> = { PENDING: "Pendiente", PARTIAL: "Abonada", PAID: "Pagada", OVERDUE: "Vencida", CANCELLED: "Anulada" }

type Item = { productId: string; name: string; description: string | null; quantity: number; price: number; discount: number; taxKind?: TaxKind; taxPercent: number | null }
type Recurring = {
  id: string; name: string; active: boolean; finished: boolean; frequency: string; nextRunAt: string; endsAt: string | null
  lastRunAt: string | null; lastError: string | null; runCount: number; orderPrefix: string; sellerId: string | null
  customerId: string | null; orderReceiverName: string; orderReceiverNit: string; paymentTermDays: number
  reteFuentePercent: number | null; reteIcaPercent: number | null; reteIvaPercent: number | null
  note: string | null; items: Item[]; aiu: Omit<SavedAiu, "base" | "inputs"> | null; total: number; user: { name: string } | null
  generatedInvoices?: { id: number; orderPrefix: string; orderId: number; orderDate: string; status: string; orderTotalAmountDue: string; orderTotalAfterTax: string }[]
}
type Customer = { id: string; name: string; nit: string | null; active: boolean; priceListId?: string | null; creditDays?: number | null }

const message = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")

function Status({ r }: { r: Recurring }) {
  const [text, style] = r.finished ? ["Terminada", "bg-gray-100 text-gray-600"]
    : !r.active ? ["En pausa", "bg-amber-50 text-amber-800"]
    : r.lastError ? ["Con un problema", "bg-red-50 text-red-700"] : ["Activa", "bg-emerald-50 text-emerald-800"]
  return <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${style}`}>{text}</span>
}

export function RecurringInvoicesPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-28 lg:pb-8">
        <div className="max-w-6xl mx-auto"><Suspense><Router /></Suspense></div>
      </main>
      <MobileBottomNav />
    </div>
  )
}

function Router() {
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const id = params.get("ver")
  if (id) return <Detail key={id} id={id} onBack={() => router.push(path)} />
  if (params.get("nueva")) return <Form onCancel={() => router.push(path)} onSaved={(r) => router.replace(`${path}?ver=${r.id}`)} />
  return <List onOpen={(r) => router.push(`${path}?ver=${r}`)} onNew={() => router.push(`${path}?nueva=1`)} />
}

function List({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [rows, setRows] = useState<Recurring[] | null>(null)
  const [search, setSearch] = useState("")
  useEffect(() => {
    apiJson("recurring-invoice-templates").then((r) => setRows(r.data)).catch((err) => { setRows([]); toast.error(message(err)) })
  }, [])
  const wanted = search.trim().toLowerCase()
  const shown = (rows ?? []).filter((r) => `${r.name} ${r.orderReceiverName} ${r.orderReceiverNit}`.toLowerCase().includes(wanted))
  const problems = (rows ?? []).filter((r) => r.active && r.lastError).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Facturas recurrentes</h1>
          <p className="text-sm text-gray-600">Lo que le cobras igual a un cliente cada cierto tiempo: arriendos, mensualidades, mantenimientos. La factura se hace sola en su fecha.</p>
        </div>
        <Button onClick={onNew} className={PRIMARY}><Plus className="h-4 w-4" /> Nueva recurrente</Button>
      </div>
      {problems > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          {problems === 1 ? "Hay una factura que no se pudo hacer." : `Hay ${problems} facturas que no se pudieron hacer.`} Ábrela para ver el motivo: apenas lo corrijas, se hace sola.
        </p>
      )}
      {(rows?.length ?? 0) > 0 && <input type="search" aria-label="Buscar" placeholder="Busca por nombre o cliente" value={search} onChange={(e) => setSearch(e.target.value)} className={`${FIELD} lg:max-w-sm`} />}

      {rows === null ? <p className="py-16 text-center text-gray-600 text-sm">Cargando...</p> : shown.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-600 bg-white rounded-2xl border border-dashed border-gray-300">{search ? "Nada coincide con la búsqueda" : "Todavía no hay facturas recurrentes"}</p>
      ) : (
        <>
          <div className={`${CARD} hidden md:block overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-gray-700">
                  {["Nombre", "Cliente", "Cada cuánto", "Próxima", "Estado"].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}
                  <th className="px-5 py-3 font-semibold text-right">Total</th><th className="px-5 py-3 font-semibold">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((r) => (
                  <tr key={r.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => onOpen(r.id)}>
                    <td className="px-5 py-3"><button type="button" className="text-left font-bold text-[hsl(209,79%,30%)] hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(r.id) }}>{r.name}</button></td>
                    <td className="px-5 py-3 text-gray-900">{r.orderReceiverName}</td>
                    <td className="px-5 py-3 text-gray-700 whitespace-nowrap">{frequencyLabel(r.frequency)}</td>
                    <td className="px-5 py-3 text-gray-700 whitespace-nowrap">{r.active ? formatDay(r.nextRunAt) : "—"}</td>
                    <td className="px-5 py-3"><Status r={r} /></td>
                    <td className="px-5 py-3 text-right font-bold text-gray-900 whitespace-nowrap tabular-nums">{pesos(r.total)}</td>
                    <td className="px-5 py-3 text-gray-700">{r.user?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden space-y-3">
            {shown.map((r) => (
              <li key={r.id} className={CARD}>
                <button type="button" onClick={() => onOpen(r.id)} className="w-full p-4 text-left">
                  <span className="flex items-center justify-between gap-2"><b className="min-w-0 truncate text-[hsl(209,79%,30%)]">{r.name}</b><Status r={r} /></span>
                  <span className="block truncate text-sm text-gray-900 mt-1">{r.orderReceiverName}</span>
                  <span className="flex justify-between gap-2 text-sm mt-1"><span className="text-gray-600">{r.active ? `Próxima: ${formatDay(r.nextRunAt)}` : frequencyLabel(r.frequency)}</span><b className="text-gray-900 tabular-nums">{pesos(r.total)}</b></span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const [r, setR] = useState<Recurring | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<"run" | "delete" | null>(null)
  const load = useCallback(() => apiJson(`recurring-invoice-templates/${id}`).then((res) => setR(res.data)).catch((err) => setError(message(err))), [id])
  useEffect(() => { load() }, [load])

  const back = <Button type="button" variant="ghost" size="icon" onClick={onBack} aria-label="Volver"><ArrowLeft className="h-5 w-5" /></Button>
  if (error) return <div className="flex items-center gap-3">{back}<p role="alert" className="text-sm text-red-700">{error}</p></div>
  if (!r) return <p className="py-16 text-center text-gray-600 text-sm">Cargando...</p>
  if (editing) return <Form current={r} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); load() }} />

  const act = async (work: () => Promise<string>, done?: () => void) => {
    setBusy(true)
    try { toast.success(await work()); setAsking(null); if (done) done(); else await load() }
    catch (err) { toast.error(message(err)) }
    finally { setBusy(false) }
  }
  const toggle = () => act(async () => {
    await apiJson(`recurring-invoice-templates/${id}/${r.active ? "deactivate" : "activate"}`, { method: "PATCH" })
    return r.active ? "Quedó en pausa" : "Quedó activa"
  })
  const run = () => act(async () => {
    const res = await apiJson(`recurring-invoice-templates/${id}/run`, { method: "POST" })
    return `Se hizo la factura ${res.data.code}`
  })
  const remove = () => act(async () => {
    await apiJson(`recurring-invoice-templates/${id}`, { method: "DELETE" })
    return "Factura recurrente eliminada"
  }, onBack)

  const invoices = r.generatedInvoices ?? []
  const totals = totalsOf(linesFrom(r.items), aiuForm(r.aiu))
  const facts: [string, string][] = [
    ["Cliente", `${r.orderReceiverName} · ${r.orderReceiverNit}`], ["Cada cuánto", frequencyLabel(r.frequency)],
    ["Próxima factura", r.active ? formatDay(r.nextRunAt) : "—"], ["Hasta", r.endsAt ? formatDay(r.endsAt) : "Sin fecha final"],
    ["Forma de pago", termLabel(r.paymentTermDays)], ["Numeración", r.orderPrefix], ["Facturas hechas", String(r.runCount)], ["Creada por", r.user?.name ?? "—"],
  ]
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">{back}<h1 className="text-xl sm:text-2xl font-bold text-gray-900">{r.name}</h1><Status r={r} /></div>
      <div className="flex flex-wrap gap-2">
        {r.active && <Button className={PRIMARY} disabled={busy} onClick={() => setAsking("run")}><FileText className="h-4 w-4" /> Facturar ahora</Button>}
        <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Editar</Button>
        <Button variant="outline" disabled={busy} onClick={toggle}>{r.active ? <><Pause className="h-4 w-4" /> Pausar</> : <><Play className="h-4 w-4" /> Reanudar</>}</Button>
        {r.runCount === 0 && invoices.length === 0 && <Button variant="outline" disabled={busy} className="text-red-700" onClick={() => setAsking("delete")}><Trash2 className="h-4 w-4" /> Eliminar</Button>}
      </div>
      {r.lastError && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-bold">La factura del {formatDay(r.nextRunAt)} no se pudo hacer</p>
          <p>{r.lastError}</p>
          <p className="mt-1">Corrígelo y se hace sola en unos minutos, o usa «Facturar ahora».</p>
        </div>
      )}
      <section className={`${CARD} p-4 sm:p-5`}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          {facts.map(([k, v]) => <div key={k}><dt className="text-gray-600">{k}</dt><dd className="font-semibold text-gray-900 break-words">{v}</dd></div>)}
        </dl>
      </section>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className={`${CARD} p-4 sm:p-5`}>
          <h2 className="font-bold text-gray-900 mb-2">Lo que se factura</h2>
          <ul className="divide-y divide-gray-100 text-sm">
            {r.items.map((i, n) => (
              <li key={n} className="flex justify-between gap-4 py-3">
                <span className="min-w-0"><b className="text-gray-900">{i.name}</b>{i.description && <span className="block text-gray-600 break-words">{i.description}</span>}<span className="block text-gray-600">{units(i.quantity)} × {pesos(i.price)} · {taxLabel(r.aiu ? { taxKind: "NONE" } : i)}{i.discount > 0 && ` · descuento ${pesos(i.discount)}`}</span></span>
                <b className="text-gray-900 whitespace-nowrap tabular-nums">{pesos(i.price * i.quantity - i.discount)}</b>
              </li>
            ))}
          </ul>
          {r.aiu && <p className="mt-3 text-sm text-gray-700 border-t border-gray-100 pt-3">Contrato con AIU: {r.aiu.contract}</p>}
          {r.note && <p className="mt-3 text-sm text-gray-700 whitespace-pre-line border-t border-gray-100 pt-3">{r.note}</p>}
        </section>
        <section className={`${CARD} p-4 sm:p-5 h-fit`}>
          <Totals subtotal={totals.gross} discount={totals.discount} taxes={taxRows(totals)} total={totals.total} />
          <WithholdingTotals base={totals.withholdingBase} tax={totals.iva} total={totals.total} money={pesos} percents={{ retencion: String(r.reteFuentePercent ?? 0), reteica: String(r.reteIcaPercent ?? 0), reteiva: String(r.reteIvaPercent ?? 0) }} />
        </section>
      </div>
      <section className={`${CARD} p-4 sm:p-5`}>
        <h2 className="font-bold text-gray-900 mb-2">Facturas que ha hecho</h2>
        {invoices.length === 0 ? <p className="text-sm text-gray-600">Todavía ninguna.</p> : (
          <ul className="divide-y divide-gray-100 text-sm">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
                <b className="text-gray-900">{i.orderPrefix}-{i.orderId}</b><span className="text-gray-700">{formatDay(i.orderDate)}</span>
                <span className="text-gray-700">{INVOICE_STATUS[i.status] ?? i.status}</span><b className="text-gray-900 tabular-nums">{pesos(i.orderTotalAfterTax)}</b>
              </li>
            ))}
          </ul>
        )}
        {invoices.length > 0 && <Link href="/" className="mt-2 inline-block text-sm font-semibold text-[hsl(209,79%,30%)] hover:underline">Ver en Facturas</Link>}
      </section>

      <Dialog open={asking !== null} onOpenChange={(o) => !o && !busy && setAsking(null)}>
        <DialogContent className="bg-white sm:max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{asking === "delete" ? "Eliminar esta factura recurrente" : "Facturar ahora"}</DialogTitle>
            <DialogDescription>{asking === "delete"
              ? "Nunca ha hecho facturas, así que se borra del todo. No se puede deshacer."
              : `Se hace la factura del ${formatDay(r.nextRunAt)} con fecha de hoy, por ${pesos(r.total)} a ${r.orderReceiverName}. La siguiente queda para el próximo periodo.`}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(null)}>Cancelar</Button>
            {asking === "delete"
              ? <Button disabled={busy} className="bg-red-600 hover:bg-red-700 text-white" onClick={remove}>{busy ? "Un momento..." : "Eliminar"}</Button>
              : <Button disabled={busy} className={PRIMARY} onClick={run}>{busy ? "Un momento..." : "Hacer la factura"}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Form({ current, onSaved, onCancel }: { current?: Recurring; onSaved: (r: Recurring) => void; onCancel: () => void }) {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [options, setOptions] = useState<DocOptions | null>(null)
  const [form, setForm] = useState({
    name: current?.name ?? "", customerId: current?.customerId ?? "", frequency: current?.frequency ?? "MONTHLY",
    nextRunAt: current?.nextRunAt ?? today(), endsAt: current?.endsAt ?? "", paymentTermDays: String(current?.paymentTermDays ?? 0),
    orderPrefix: current?.orderPrefix ?? "", sellerId: current?.sellerId ?? "", note: current?.note ?? "",
  })
  const [percents, setPercents] = useState({
    retencion: String(current?.reteFuentePercent ?? 0), reteica: String(current?.reteIcaPercent ?? 0), reteiva: String(current?.reteIvaPercent ?? 0),
  })
  const [lines, setLines] = useState<Line[]>(() => (current ? linesFrom(current.items) : [emptyLine()]))
  const [aiu, setAiu] = useState<AiuForm | null>(() => aiuForm(current?.aiu))
  const [newCustomer, setNewCustomer] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  useEffect(() => {
    Promise.all([apiJson("customers"), apiJson("products"), apiJson("sales-documents/options")])
      .then(([c, p, o]) => {
        setCustomers(c.filter((x: Customer) => x.active)); setProducts(p.filter((x: Product) => x.active)); setOptions(o.data)
        setForm((f) => ({ ...f, orderPrefix: f.orderPrefix || o.data.prefixes[0] || "" }))
      })
      .catch((err) => toast.error(message(err)))
  }, [])

  const customerOptions = useMemo(() => customers.map((c) => ({ id: c.id, label: c.name, detail: c.nit ?? undefined })), [customers])
  const totals = totalsOf(lines, aiu)
  const pricing = usePricing((before, after) => setLines((prev) => repriced(prev, products, before, after)))
  useEffect(() => { if (current && customers.length) pricing.use(customers.find((c) => c.id === current.customerId)?.priceListId) }, [customers.length > 0])
  const pickCustomer = (customerId: string, list = customers) => {
    const c = list.find((x) => x.id === customerId)
    set({ customerId, ...(c?.creditDays != null ? { paymentTermDays: String(c.creditDays) } : {}) })
    pricing.choose(c?.priceListId)
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const items = itemsOf(lines)
    if (!form.customerId) return setError("Elige el cliente")
    if (items.length === 0) return setError("Agrega al menos un producto o servicio")
    setSaving(true); setError("")
    try {
      const res = await apiJson(current ? `recurring-invoice-templates/${current.id}` : "recurring-invoice-templates", {
        method: current ? "PUT" : "POST",
        body: JSON.stringify({ ...form, ...percents, paymentTermDays: Number(form.paymentTermDays), items, aiu }),
      })
      toast.success("Factura recurrente guardada")
      onSaved(res.data)
    } catch (err) { setError(message(err)) }
    finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="flex items-center gap-3">
        <Button type="button" variant="ghost" size="icon" onClick={onCancel} aria-label="Volver"><ArrowLeft className="h-5 w-5" /></Button>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{current ? `Editar ${current.name}` : "Nueva factura recurrente"}</h1>
      </div>
      <section className={`${CARD} p-4 sm:p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4`}>
        <div className="sm:col-span-2">
          <label htmlFor="rec-name" className={LABEL}>Nombre para reconocerla</label>
          <input id="rec-name" required maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} className={FIELD} placeholder="Ej: Arriendo local 2" />
        </div>
        <div className="sm:col-span-2">
          <div className="flex items-end justify-between gap-2">
            <label htmlFor="rec-customer" className={LABEL}>Cliente</label>
            <button type="button" onClick={() => setNewCustomer(true)} className="mb-1.5 text-sm font-semibold text-[hsl(209,79%,35%)] hover:underline inline-flex items-center gap-1"><UserPlus className="h-4 w-4" /> Nuevo cliente</button>
          </div>
          <SearchPicker id="rec-customer" value={form.customerId} options={customerOptions} onSelect={(id) => pickCustomer(id)} placeholder="Busca por nombre o documento" />
        </div>
        <SelectField label="Cada cuánto" value={form.frequency} options={FREQUENCIES} onChange={(frequency) => set({ frequency })} />
        <div>
          <label htmlFor="rec-next" className={LABEL}>{current ? "Próxima factura" : "Primera factura"}</label>
          <input id="rec-next" type="date" required value={form.nextRunAt} onChange={(e) => set({ nextRunAt: e.target.value })} className={FIELD} />
          <p className="text-xs text-gray-500 mt-1">Las demás siguen ese mismo día</p>
        </div>
        <div>
          <label htmlFor="rec-end" className={LABEL}>Hasta (opcional)</label>
          <input id="rec-end" type="date" min={form.nextRunAt} value={form.endsAt} onChange={(e) => set({ endsAt: e.target.value })} className={FIELD} />
          <p className="text-xs text-gray-500 mt-1">Vacío: sigue hasta que la pauses</p>
        </div>
        <SelectField label="Forma de pago" value={form.paymentTermDays === "0" ? "" : form.paymentTermDays} options={PAYMENT_TERMS.slice(1)} empty="Contado" onChange={(v) => set({ paymentTermDays: v || "0" })} />
        <SelectField label="Numeración" value={form.orderPrefix} options={(options?.prefixes ?? []).map((p) => [p, p])} onChange={(orderPrefix) => set({ orderPrefix })} />
        <SelectField label="Vendedor (opcional)" value={form.sellerId} options={(options?.sellers ?? []).map((s) => [s.id, s.name])} empty="Sin vendedor" onChange={(sellerId) => set({ sellerId })} />
        {pricing.lists.length > 0 && <SelectField label="Lista de precios" value={pricing.listId} options={pricing.lists.map((l) => [l.id, l.name])} empty="Precio general" onChange={pricing.choose} />}
      </section>

      <LineItems lines={lines} onChange={setLines} products={products} priceOf={pricing.priceOf} untaxed={Boolean(aiu)} hint="Si escribes {mes} en el detalle o en las notas, cada factura pone el mes que cobra. Ej: Arriendo de {mes}." />
      <AiuFields value={aiu} onChange={setAiu} totals={totals} />

      <section className={`${CARD} p-4 sm:p-5`}>
        <WithholdingFields value={{ ...percents, autoretencion: "" }} withOwn={false} onChange={(key, v) => setPercents((p) => ({ ...p, [key]: v }))} />
      </section>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className={`${CARD} p-4 sm:p-5`}>
          <label htmlFor="rec-note" className={LABEL}>Notas para el cliente (opcional)</label>
          <textarea id="rec-note" rows={4} maxLength={2000} value={form.note} onChange={(e) => set({ note: e.target.value })} className={`${FIELD} h-auto py-2.5`} />
        </section>
        <section className={`${CARD} p-4 sm:p-5`}>
          <Totals subtotal={totals.gross} discount={totals.discount} taxes={taxRows(totals)} total={totals.total} />
          <WithholdingTotals base={totals.withholdingBase} tax={totals.iva} total={totals.total} percents={percents} money={pesos} />
        </section>
      </div>

      <p className="text-sm text-gray-600">Cada factura queda pendiente de pago en Facturas y en Cartera. El correo al cliente y el envío a la DIAN los haces tú desde allá.</p>
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
        <Button type="submit" disabled={saving} className={PRIMARY}>{saving ? "Guardando..." : "Guardar"}</Button>
      </div>
      <CustomerDialog open={newCustomer} onClose={() => setNewCustomer(false)} onSaved={(c) => {
        setCustomers((all) => [{ ...c, active: true }, ...all]); pickCustomer(c.id, [{ ...c, active: true }]); setNewCustomer(false)
      }} />
    </form>
  )
}
