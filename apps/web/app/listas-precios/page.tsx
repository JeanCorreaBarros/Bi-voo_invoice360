"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import toast from "react-hot-toast"
import { ArrowLeft, Download, FileUp, Pencil, Plus, Power, Tags, Trash2 } from "lucide-react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { FIELD, LABEL, SelectField } from "@/components/party-fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useCan } from "@/lib/access"
import { api, apiJson } from "@/lib/api-client"
import { percentLabel, type PriceList } from "@/lib/price-list"
import { pesos } from "@/lib/sales-documents"

const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const CARD = "bg-white rounded-2xl border border-gray-200"
const PAGE = 50
const ROUNDING = [["10", "A decenas ($10)"], ["50", "A $50"], ["100", "A centenas ($100)"], ["500", "A $500"], ["1000", "A miles ($1.000)"]]

type Product = { id: string; name: string; sku: string; price: number; cost: number | null; written: number | null; final: number }
type Detail = PriceList & { products: Product[] }
type Review = { errors: { line: number; sku: string; message: string }[]; changes: { sku: string; name: string; general: number; before: number; price: number | null }[]; same: number }

const message = (err: unknown) => (err instanceof Error ? err.message : "No se pudo completar")
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

export default function PriceListsPage() {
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
  const id = useSearchParams().get("ver")
  const router = useRouter()
  return id
    ? <ListDetail key={id} id={id} onBack={() => router.push("/listas-precios")} />
    : <Lists onOpen={(l) => router.push(`/listas-precios?ver=${l}`)} />
}

function Lists({ onOpen }: { onOpen: (id: string) => void }) {
  const can = useCan()
  const [lists, setLists] = useState<PriceList[] | null>(null)
  const [creating, setCreating] = useState(false)
  useEffect(() => { apiJson("price-lists").then((r) => setLists(r.data)).catch((err) => { setLists([]); toast.error(message(err)) }) }, [])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Listas de precios</h1>
          <p className="text-sm text-gray-600">Un precio distinto para cada clase de cliente: mayoristas, distribuidores, empleados. A quien no tiene lista se le cobra el precio general del producto.</p>
        </div>
        {can("product.update") && <Button onClick={() => setCreating(true)} className={PRIMARY}><Plus className="h-4 w-4" /> Nueva lista</Button>}
      </div>
      {lists === null ? <p className="py-16 text-center text-gray-600 text-sm">Cargando...</p> : lists.length === 0 ? (
        <div className="py-16 px-6 text-center bg-white rounded-2xl border border-dashed border-gray-300 space-y-2">
          <Tags className="h-9 w-9 mx-auto text-gray-400" />
          <p className="font-semibold text-gray-900">Todavía no hay listas</p>
          <p className="text-sm text-gray-600">Crea la primera, por ejemplo «Mayorista» con 10 % menos, y asígnala en la ficha del cliente.</p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lists.map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => onOpen(l.id)} className={`${CARD} w-full h-full p-5 text-left hover:border-[hsl(209,79%,35%)] ${l.active ? "" : "bg-gray-50"}`}>
                <span className="flex items-start justify-between gap-2"><b className="text-[hsl(209,79%,30%)] break-words min-w-0">{l.name}</b>{!l.active && <Off />}</span>
                <span className="block mt-1 text-lg font-bold text-gray-900">{percentLabel(l.percent)}</span>
                {l.description && <span className="block text-sm text-gray-600 break-words">{l.description}</span>}
                <span className="block mt-3 text-sm text-gray-700">
                  {l.itemCount === 0 ? "Sin precios escritos" : l.itemCount === 1 ? "1 precio escrito" : `${l.itemCount} precios escritos`} · {l.customerCount === 1 ? "1 cliente" : `${l.customerCount} clientes`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ListDialog open={creating} onClose={() => setCreating(false)} onSaved={(l) => onOpen(l.id)} />
    </div>
  )
}

const Off = () => <span className="shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-200 text-gray-700">Desactivada</span>

function ListDialog({ open, list, onClose, onSaved }: { open: boolean; list?: PriceList; onClose: () => void; onSaved: (l: PriceList) => void }) {
  const [form, setForm] = useState({ name: "", description: "", how: "less", percent: "", rounding: "" })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const set = (patch: Partial<typeof form>) => { setForm((f) => ({ ...f, ...patch })); setError("") }
  useEffect(() => {
    if (!open) return
    setError("")
    setForm(list
      ? { name: list.name, description: list.description ?? "", how: list.percent === 0 ? "written" : list.percent < 0 ? "less" : "more", percent: list.percent ? String(Math.abs(list.percent)) : "", rounding: list.rounding ? String(list.rounding) : "" }
      : { name: "", description: "", how: "less", percent: "", rounding: "" })
  }, [open, list])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const percent = form.how === "written" ? 0 : Number(form.percent) * (form.how === "less" ? -1 : 1)
    if (form.how !== "written" && !percent) return setError("Escribe el porcentaje")
    setSaving(true); setError("")
    try {
      const r = await apiJson(list ? `price-lists/${list.id}` : "price-lists", { method: list ? "PUT" : "POST", body: JSON.stringify({ name: form.name, description: form.description, percent, rounding: Number(form.rounding || 0) }) })
      toast.success("Lista guardada"); onSaved(r.data)
    } catch (err) { setError(message(err)) }
    finally { setSaving(false) }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle>{list ? `Editar ${list.name}` : "Nueva lista de precios"}</DialogTitle>
          <DialogDescription>Los precios van sin impuesto, igual que en el producto.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div><label htmlFor="pl-name" className={LABEL}>Nombre</label><input id="pl-name" required maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} className={FIELD} placeholder="Ej: Mayorista" /></div>
          <div><label htmlFor="pl-desc" className={LABEL}>Descripción (opcional)</label><input id="pl-desc" maxLength={200} value={form.description} onChange={(e) => set({ description: e.target.value })} className={FIELD} placeholder="Ej: compras de más de 50 unidades" /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pl-how" className={LABEL}>Cómo se calcula</label>
              <select id="pl-how" value={form.how} onChange={(e) => set({ how: e.target.value })} className={FIELD}>
                <option value="less">Un porcentaje menos</option><option value="more">Un porcentaje más</option><option value="written">Precios escritos</option>
              </select>
            </div>
            {form.how !== "written" && (
              <div><label htmlFor="pl-percent" className={LABEL}>Porcentaje sobre el precio general</label><input id="pl-percent" type="number" min="0.01" step="0.01" max={form.how === "less" ? "99" : "1000"} inputMode="decimal" value={form.percent} onChange={(e) => set({ percent: e.target.value })} className={FIELD} placeholder="Ej: 10" /></div>
            )}
          </div>
          {form.how !== "written" && <SelectField label="Redondear el precio" value={form.rounding} options={ROUNDING} empty="Sin redondear" onChange={(rounding) => set({ rounding })} />}
          <p className="text-sm text-gray-600">{form.how === "written" ? "Los productos a los que no les escribas precio se cobran al precio general." : "A los productos que quieras les puedes escribir un precio propio; ese manda sobre el porcentaje."}</p>
          {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving} className={PRIMARY}>{saving ? "Guardando..." : "Guardar lista"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ListDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const can = useCan()
  const edit = can("product.update")
  const [list, setList] = useState<Detail | null>(null)
  const [failed, setFailed] = useState("")
  const [changes, setChanges] = useState<Record<string, string>>({})
  const [search, setSearch] = useState("")
  const [onlyWritten, setOnlyWritten] = useState(false)
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const load = useCallback(() => apiJson(`price-lists/${id}`).then((r) => setList(r.data)).catch((err) => setFailed(message(err))), [id])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean)
    return (list?.products ?? []).filter((p) => (!onlyWritten || p.written !== null) && words.every((w) => plain(`${p.name} ${p.sku}`).includes(w)))
  }, [list, search, onlyWritten])
  const pages = Math.max(1, Math.ceil(shown.length / PAGE))
  const current = Math.min(page, pages)

  const back = <Button type="button" variant="ghost" size="icon" onClick={onBack} aria-label="Volver"><ArrowLeft className="h-5 w-5" /></Button>
  if (failed) return <div className="flex items-center gap-3">{back}<p role="alert" className="text-sm text-red-700">{failed}</p></div>
  if (!list) return <p className="py-16 text-center text-gray-600 text-sm">Cargando...</p>

  const act = async (work: () => Promise<string>) => {
    setBusy(true)
    try { toast.success(await work()) } catch (err) { toast.error(message(err)) } finally { setBusy(false) }
  }
  const count = Object.keys(changes).length
  const savePrices = () => act(async () => {
    const r = await apiJson(`price-lists/${id}/prices`, { method: "PUT", body: JSON.stringify({ items: Object.entries(changes).map(([productId, price]) => ({ productId, price })) }) })
    setList(r.data); setChanges({})
    return "Precios guardados"
  })
  const write = (p: Product, value: string) => setChanges((c) => {
    const next = { ...c }
    if (value === (p.written === null ? "" : String(p.written))) delete next[p.id]; else next[p.id] = value
    return next
  })
  const download = () => act(async () => {
    const blob = await (await api(`price-lists/${id}/excel`)).blob()
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob); a.download = `Precios ${list.name}.xlsx`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    return "Archivo descargado"
  })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        {back}<h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words min-w-0">{list.name}</h1>{!list.active && <Off />}
      </div>
      <section className={`${CARD} p-4 sm:p-5 space-y-4`}>
        <p className="text-gray-700 text-sm">
          <b className="block text-lg text-gray-900">{percentLabel(list.percent)}</b>
          {list.description && <span className="block">{list.description}</span>}
          {list.itemCount === 1 ? "1 precio escrito" : `${list.itemCount} precios escritos`} · {list.customerCount === 1 ? "la usa 1 cliente" : `la usan ${list.customerCount} clientes`}
          {list.rounding > 0 && ` · redondea a ${pesos(list.rounding)}`}
        </p>
        <div className="flex flex-wrap gap-2">
          {edit && <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Editar</Button>}
          <Button variant="outline" disabled={busy} onClick={download}><Download className="h-4 w-4" /> Descargar en Excel</Button>
          {edit && <PriceImport id={id} disabled={busy || count > 0} onDone={load} />}
          {edit && <Button variant="outline" disabled={busy} onClick={() => act(async () => { await apiJson(`price-lists/${id}/active`, { method: "PATCH", body: JSON.stringify({ active: !list.active }) }); await load(); return list.active ? "Lista desactivada: a sus clientes se les cobra el precio general" : "Lista activada" })}><Power className="h-4 w-4" /> {list.active ? "Desactivar" : "Activar"}</Button>}
          {edit && list.customerCount === 0 && <Button variant="outline" disabled={busy} className="text-red-700" onClick={() => setRemoving(true)}><Trash2 className="h-4 w-4" /> Eliminar</Button>}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <input type="search" aria-label="Buscar producto" placeholder="Busca por nombre o SKU" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className={`${FIELD} sm:max-w-sm`} />
        <label className="flex items-center gap-2 text-sm text-gray-800 min-h-11"><input type="checkbox" checked={onlyWritten} onChange={(e) => { setOnlyWritten(e.target.checked); setPage(1) }} className="h-4 w-4" /> Solo con precio escrito</label>
      </div>

      {shown.length === 0 ? <p className="py-12 text-center text-sm text-gray-600 bg-white rounded-2xl border border-dashed border-gray-300">{list.products.length === 0 ? "Todavía no hay productos en el catálogo" : "Nada coincide con la búsqueda"}</p> : (
        <div className={CARD}>
          <div className="hidden md:grid grid-cols-[minmax(0,1fr)_150px_190px_160px] gap-4 px-5 py-3 border-b border-gray-200 text-sm font-semibold text-gray-700">
            <span>Producto</span><span className="text-right">Precio general</span><span>Precio en esta lista</span><span className="text-right">Se cobra</span>
          </div>
          <ul className="divide-y divide-gray-100">
            {shown.slice((current - 1) * PAGE, current * PAGE).map((p) => {
              const typed = changes[p.id]
              const value = typed ?? (p.written === null ? "" : String(p.written))
              const automatic = p.written === null ? p.final : null
              const final = value !== "" ? Number(value) : automatic
              return (
                <li key={p.id} className={`grid grid-cols-2 md:grid-cols-[minmax(0,1fr)_150px_190px_160px] gap-x-4 gap-y-2 items-center px-4 md:px-5 py-3 ${typed !== undefined ? "bg-blue-50/60" : ""}`}>
                  <div className="col-span-2 md:col-span-1 min-w-0"><span className="block text-sm font-semibold text-gray-900 break-words">{p.name}</span><span className="text-xs text-gray-600">{p.sku}</span></div>
                  <div className="md:text-right text-sm text-gray-700 tabular-nums"><span className="block md:hidden text-xs text-gray-600">Precio general</span>{pesos(p.price)}</div>
                  <div>
                    {edit
                      ? <input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Precio de ${p.name} en esta lista`} value={value} onChange={(e) => write(p, e.target.value)} placeholder={list.percent ? "Usa el porcentaje" : "Usa el general"} className={FIELD} />
                      : <span className="text-sm text-gray-700">{p.written === null ? "—" : pesos(p.written)}</span>}
                  </div>
                  <div className="col-span-2 md:col-span-1 md:text-right text-sm">
                    <b className="text-gray-900 tabular-nums">{final === null ? "Se calcula al guardar" : pesos(final)}</b>
                    {final !== null && Number(p.cost) > 0 && final < Number(p.cost) && <span className="block text-xs font-medium text-red-700">Por debajo del costo ({pesos(Number(p.cost))})</span>}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-sm text-gray-700">
          <Button variant="outline" disabled={current === 1} onClick={() => setPage(current - 1)}>Anterior</Button><span>Página {current} de {pages}</span><Button variant="outline" disabled={current === pages} onClick={() => setPage(current + 1)}>Siguiente</Button>
        </div>
      )}
      {count > 0 && (
        <div className="sticky bottom-20 lg:bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-lg">
          <span className="text-sm font-semibold text-gray-900">{count === 1 ? "1 precio por guardar" : `${count} precios por guardar`}</span>
          <span className="flex gap-2"><Button variant="outline" disabled={busy} onClick={() => setChanges({})}>Descartar</Button><Button className={PRIMARY} disabled={busy} onClick={savePrices}>{busy ? "Guardando..." : "Guardar precios"}</Button></span>
        </div>
      )}

      <ListDialog open={editing} list={list} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load() }} />
      <Dialog open={removing} onOpenChange={(o) => !o && !busy && setRemoving(false)}>
        <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto">
          <DialogHeader className="text-left"><DialogTitle>Eliminar la lista {list.name}</DialogTitle><DialogDescription>Se borran sus precios escritos. Las facturas que ya se hicieron no cambian. No se puede deshacer.</DialogDescription></DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setRemoving(false)}>Cancelar</Button>
            <Button disabled={busy} className="bg-red-600 hover:bg-red-700 text-white" onClick={() => act(async () => { await apiJson(`price-lists/${id}`, { method: "DELETE" }); onBack(); return "Lista eliminada" })}>Eliminar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function PriceImport({ id, disabled, onDone }: { id: string; disabled: boolean; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async (path: string, chosen: File, extra: Record<string, string> = {}) => {
    const body = new FormData()
    body.append("file", chosen)
    for (const [k, v] of Object.entries(extra)) body.append(k, v)
    return (await apiJson(`price-lists/${id}/${path}`, { method: "POST", body })).data
  }
  const pick = async (chosen?: File) => {
    if (!chosen) return
    setBusy(true)
    try { setReview(await send("review", chosen)); setFile(chosen) }
    catch (err) { toast.error(message(err)) }
    finally { setBusy(false); if (input.current) input.current.value = "" }
  }
  const save = async () => {
    if (!file || !review) return
    setBusy(true)
    try {
      const { saved } = await send("import", file, { expected: String(review.changes.length) })
      toast.success(saved === 1 ? "Se guardó 1 precio" : `Se guardaron ${saved} precios`)
      setReview(null); onDone()
    } catch (err) { toast.error(message(err)) }
    finally { setBusy(false) }
  }
  return (
    <>
      <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Archivo de precios" onChange={(e) => pick(e.target.files?.[0])} />
      <Button variant="outline" disabled={disabled || busy} title={disabled ? "Guarda o descarta primero los precios que escribiste" : undefined} onClick={() => input.current?.click()}><FileUp className="h-4 w-4" /> {busy && !review ? "Leyendo..." : "Subir precios"}</Button>
      <Dialog open={review !== null} onOpenChange={(o) => !o && !busy && setReview(null)}>
        <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-2xl max-h-[calc(100vh-2rem)] flex flex-col">
          <DialogHeader className="text-left">
            <DialogTitle>Revisa los precios</DialogTitle>
            <DialogDescription>Todavía no se ha guardado nada.</DialogDescription>
          </DialogHeader>
          {review && (
            <div className="flex-1 overflow-y-auto space-y-4 text-sm">
              <p className="text-gray-800"><b>{review.changes.length}</b> {review.changes.length === 1 ? "precio cambia" : "precios cambian"} · {review.same} iguales · {review.errors.length} con error</p>
              {review.errors.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
                  <p className="font-semibold">Estas filas no se guardan:</p>
                  <ul className="mt-1 space-y-0.5">{review.errors.slice(0, 50).map((e) => <li key={e.line}>Fila {e.line}{e.sku && ` (${e.sku})`}: {e.message}</li>)}</ul>
                  {review.errors.length > 50 && <p className="mt-1">y {review.errors.length - 50} más</p>}
                </div>
              )}
              {review.changes.length > 0 && (
                <ul className="divide-y divide-gray-100 border border-gray-200 rounded-xl">
                  {review.changes.slice(0, 100).map((c) => (
                    <li key={c.sku} className="flex flex-wrap justify-between gap-x-4 px-3 py-2"><span className="min-w-0"><b className="text-gray-900">{c.name}</b> <span className="text-gray-600">{c.sku}</span></span><span className="tabular-nums text-gray-700">{pesos(c.before)} → <b className="text-gray-900">{c.price === null ? "sin precio propio" : pesos(c.price)}</b></span></li>
                  ))}
                  {review.changes.length > 100 && <li className="px-3 py-2 text-gray-600">y {review.changes.length - 100} más</li>}
                </ul>
              )}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setReview(null)}>Cancelar</Button>
            <Button className={PRIMARY} disabled={busy || !review?.changes.length} onClick={save}>{busy ? "Guardando..." : "Guardar precios"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
