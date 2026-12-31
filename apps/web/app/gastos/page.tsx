"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { Ban, FileSpreadsheet, Pencil, Plus, Repeat, Search, Undo2 } from "lucide-react"
import { ExpenseForm } from "@/components/expense-form"
import { FIELD, LABEL } from "@/components/party-fields"
import { Badge, CARD, Empty, ErrorBox, PRIMARY, PageTitle, Pager, PurchasePage, Tabs, saveFile, useDelayed } from "@/components/purchase-parts"
import { PurchaseReturnDialog } from "@/components/purchase-return-dialog"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay, today } from "@/lib/dates"
import { CATEGORIES, EVERY, errorMessage, type Expense, type ReceivedDraft, type Recurring } from "@/lib/purchases"
import { pesos } from "@/lib/sales-documents"

const PATH = "/gastos"
type Editing = { expense?: Expense; repeat?: Recurring; template?: Recurring | "new" }

export default function ExpensesPage() {
  return <PurchasePage><Suspense><Content /></Suspense></PurchasePage>
}

// ?nuevo=1 abre el formulario; ?recibida=8 lo llena con esa factura electrónica.
function Content() {
  const params = useSearchParams()
  const router = useRouter()
  const can = useCan()
  const received = params.get("recibida")
  const [draft, setDraft] = useState<ReceivedDraft | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<Editing | null>(null)
  const [tab, setTab] = useState<"list" | "repeat">("list")
  const [recurring, setRecurring] = useState<Recurring[] | null>(null)
  const asked = useRef("")

  const loadRecurring = useCallback(() => apiJson("expenses/recurring").then((r) => setRecurring(r.data)).catch(() => setRecurring([])), [])
  useEffect(() => { loadRecurring() }, [loadRecurring])
  useEffect(() => {
    if (!received || asked.current === received) return
    asked.current = received
    apiJson(`received-invoices/${received}/draft`, { method: "POST" }).then((r) => setDraft(r.data)).catch((e) => setError(e.message))
  }, [received])

  if (received && can("purchase.manage")) {
    const back = () => router.push("/facturas-recibidas")
    if (error) return <><ErrorBox>{error}</ErrorBox><Button variant="outline" onClick={back}>Volver a Facturas recibidas</Button></>
    return draft ? <ExpenseForm received={draft} onCancel={back} onSaved={back} /> : <p className="py-16 text-center text-sm text-gray-600">Cargando...</p>
  }
  const isNew = params.get("nuevo") && can("purchase.manage")
  if (isNew || editing) {
    const close = () => { setEditing(null); if (isNew) router.replace(PATH) }
    return <ExpenseForm {...editing} onCancel={close} onSaved={() => { close(); loadRecurring() }} />
  }

  const due = recurring?.filter((r) => r.isDue) ?? []
  return (
    <>
      <PageTitle title="Gastos y servicios" about="Arriendo, honorarios, luz, internet y todo lo que pagas y no entra al inventario">
        {can("purchase.manage") && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setEditing({ template: "new" })}><Repeat className="h-4 w-4" /> Uno que se repite</Button>}
        {can("purchase.manage") && <Button className={`h-11 rounded-xl ${PRIMARY}`} onClick={() => router.push(`${PATH}?nuevo=1`)}><Plus className="h-4 w-4" /> Registrar gasto</Button>}
      </PageTitle>
      {due.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
          <h2 className="font-bold text-amber-950">{due.length === 1 ? "Hay un gasto por registrar" : `Hay ${due.length} gastos por registrar`}</h2>
          <ul className="mt-2 divide-y divide-amber-200">
            {due.map((r) => (
              <li key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950">
                <span className="min-w-0 break-words"><b>{r.name}</b> · {r.supplier.name} · del {formatDay(r.nextDay)}</span>
                {can("purchase.manage") && (
                  <span className="flex gap-2">
                    <Skip item={r} onDone={loadRecurring} />
                    <Button size="sm" className={PRIMARY} onClick={() => setEditing({ repeat: r })}>Registrar</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Tabs label="Gastos" value={tab} onChange={setTab} options={[["list", "Registrados"], ["repeat", `Se repiten${recurring?.length ? ` (${recurring.length})` : ""}`]]} />
      {tab === "list" ? <List onEdit={(expense) => setEditing({ expense })} /> : <RecurringList list={recurring} onEdit={setEditing} onChanged={loadRecurring} />}
    </>
  )
}

function Skip({ item, onDone }: { item: Recurring; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const skip = async () => {
    if (!window.confirm(`¿Saltar ${item.name} del ${formatDay(item.nextDay)}? No se registra nada y te lo recordamos en la próxima fecha.`)) return
    setBusy(true)
    try { await apiJson(`expenses/recurring/${item.id}/skip`, { method: "PATCH" }); onDone() } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  return <Button size="sm" variant="outline" disabled={busy} onClick={skip}>Saltar</Button>
}

const stateOf = (e: Expense) => {
  if (e.status === "CANCELLED") return <Badge tone="gray">Anulado</Badge>
  if (e.balance <= -0.01) return <Badge tone="blue">A favor {pesos(-e.balance)}</Badge>
  if (e.balance < 0.01) return <Badge tone="green">Pagado</Badge>
  return e.dueDay && e.dueDay < today() ? <Badge tone="red">Vencido</Badge> : <Badge tone="amber">{e.paid > 0 ? "Pagado en parte" : "Por pagar"}</Badge>
}

function List({ onEdit }: { onEdit: (e: Expense) => void }) {
  const can = useCan()
  const [filters, setFilters] = useState({ search: "", category: "", from: "", to: "" })
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<{ data: Expense[]; total: number; totalPages: number; sum: number } | null>(null)
  const [error, setError] = useState("")
  const [returning, setReturning] = useState<number | null>(null)
  const settled = useDelayed(filters)
  const turn = useRef(0)
  const query = new URLSearchParams(Object.entries(settled).filter(([, v]) => v)).toString()

  const load = useCallback(async () => {
    const mine = ++turn.current
    try {
      const data = await apiJson(`expenses?page=${page}&${query}`)
      if (mine === turn.current) { setResult(data); setError("") }
    } catch (err) { if (mine === turn.current) setError(errorMessage(err)) }
  }, [query, page])
  useEffect(() => { load() }, [load])
  const set = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1) }

  const cancel = async (e: Expense) => {
    if (!window.confirm(`¿Anular el gasto ${e.invoiceNumber} de ${e.supplierName}? También se anula su comprobante contable. No se puede deshacer.`)) return
    try { await apiJson(`expenses/${e.id}/cancel`, { method: "PATCH" }); toast.success("Gasto anulado"); load() } catch (err) { toast.error(errorMessage(err), { duration: 7000 }) }
  }

  return (
    <>
      <div className={`${CARD} p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_190px_150px_150px_auto] gap-3 items-end`}>
        <div className="relative sm:col-span-2 lg:col-span-1">
          <label htmlFor="exl-search" className={LABEL}>Buscar</label>
          <Search className="absolute left-3 bottom-3.5 h-4 w-4 text-gray-400" aria-hidden />
          <input id="exl-search" value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Proveedor, factura o descripción" className={`${FIELD} pl-9`} />
        </div>
        <div>
          <label htmlFor="exl-kind" className={LABEL}>Clase</label>
          <select id="exl-kind" value={filters.category} onChange={(e) => set({ category: e.target.value })} className={FIELD}><option value="">Todas</option>{CATEGORIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        </div>
        <div><label htmlFor="exl-from" className={LABEL}>Desde</label><input id="exl-from" type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className={FIELD} /></div>
        <div><label htmlFor="exl-to" className={LABEL}>Hasta</label><input id="exl-to" type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className={FIELD} /></div>
        <Button variant="outline" className="h-11 rounded-xl" disabled={!result?.total} onClick={() => saveFile(`expenses/export/excel?${query}`, "gastos.xlsx").catch((err) => toast.error(errorMessage(err)))}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!result ? !error && <p className="py-12 text-center text-sm text-gray-600">Cargando...</p> : result.total === 0 ? (
        <Empty>{query ? "Nada coincide con la búsqueda." : "Todavía no hay gastos registrados."}</Empty>
      ) : (
        <>
          <p className="text-sm text-gray-700">{result.total} {result.total === 1 ? "gasto" : "gastos"} · <b>{pesos(result.sum)}</b> sin contar los anulados</p>
          <ul className={`${CARD} divide-y divide-gray-100`}>
            {result.data.map((e) => (
              <li key={e.id} className="p-4 sm:px-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_170px_auto] lg:items-center">
                <div className="min-w-0">
                  <p className={`font-semibold break-words ${e.status === "CANCELLED" ? "line-through text-gray-500" : "text-gray-900"}`}>{e.supplierName}</p>
                  <p className="text-sm text-gray-600 break-words">{e.details.map((d) => d.description).join(", ")}</p>
                  <p className="text-xs text-gray-600">{e.categoryName} · Factura {e.invoiceNumber} · {formatDay(e.day)}{e.dueDay && ` · vence ${formatDay(e.dueDay)}`}</p>
                </div>
                <div className="flex lg:flex-col items-center lg:items-end justify-between gap-1.5">
                  <span className="text-right"><b className="text-gray-900 tabular-nums">{pesos(e.total)}</b>{e.withheld > 0 && <span className="block text-xs text-gray-600 tabular-nums">Retenido {pesos(e.withheld)}</span>}{e.credited > 0 && <span className="block text-xs text-gray-600 tabular-nums">Rebajado {pesos(e.credited)}</span>}</span>
                  {stateOf(e)}
                </div>
                {e.status !== "CANCELLED" && can("purchase.manage") ? (
                  <div className="flex flex-wrap gap-1 lg:w-[270px] lg:justify-end">
                    {e.returns.length === 0 && <Button size="sm" variant="ghost" onClick={() => onEdit(e)} aria-label={`Editar ${e.invoiceNumber}`}><Pencil className="h-4 w-4" /> Editar</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setReturning(e.id)} aria-label={`Rebaja de ${e.invoiceNumber}`}><Undo2 className="h-4 w-4" /> Rebaja</Button>
                    <Button size="sm" variant="ghost" className="text-red-700" onClick={() => cancel(e)} aria-label={`Anular ${e.invoiceNumber}`}><Ban className="h-4 w-4" /> Anular</Button>
                  </div>
                ) : <span className="hidden lg:block lg:w-[270px]" />}
              </li>
            ))}
          </ul>
          <Pager page={page} pages={result.totalPages} onChange={setPage} />
        </>
      )}
      <PurchaseReturnDialog purchaseId={returning} onClose={() => setReturning(null)} onChanged={load} />
    </>
  )
}

function RecurringList({ list, onEdit, onChanged }: { list: Recurring[] | null; onEdit: (e: Editing) => void; onChanged: () => void }) {
  const can = useCan()
  const act = async (r: Recurring, path: string, method: string, question: string) => {
    if (question && !window.confirm(question)) return
    try { await apiJson(`expenses/recurring/${r.id}${path}`, { method }); onChanged() } catch (err) { toast.error(errorMessage(err)) }
  }
  if (!list) return <p className="py-12 text-center text-sm text-gray-600">Cargando...</p>
  if (!list.length) return <Empty>Agrega el arriendo, el internet o lo que pagas siempre: Bi360 te lo recuerda con todo lleno y tú solo revisas el valor.</Empty>
  return (
    <ul className={`${CARD} divide-y divide-gray-100`}>
      {list.map((r) => (
        <li key={r.id} className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-gray-900 break-words">{r.name} {!r.active ? <Badge tone="gray">En pausa</Badge> : r.isFinished ? <Badge tone="gray">Terminado</Badge> : r.isDue && <Badge tone="amber">Por registrar</Badge>}</p>
            <p className="text-sm text-gray-600 break-words">{r.supplier.name} · {pesos(r.data.items.reduce((s, i) => s + i.amount, 0))} sin impuesto</p>
            <p className="text-xs text-gray-600">{EVERY.find(([n]) => Number(n) === r.everyMonths)?.[1]} · próximo {formatDay(r.nextDay)}{r.endDay && ` · hasta ${formatDay(r.endDay)}`}</p>
          </div>
          {can("purchase.manage") && (
            <div className="flex flex-wrap gap-1">
              {r.active && !r.isFinished && <Button size="sm" variant="ghost" onClick={() => onEdit({ repeat: r })}>Registrar</Button>}
              <Button size="sm" variant="ghost" onClick={() => onEdit({ template: r })}>Editar</Button>
              <Button size="sm" variant="ghost" onClick={() => act(r, "/toggle", "PATCH", "")}>{r.active ? "Pausar" : "Activar"}</Button>
              <Button size="sm" variant="ghost" className="text-red-700" onClick={() => act(r, "", "DELETE", `¿Quitar ${r.name}? Los gastos que ya registraste se conservan.`)}>Quitar</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
