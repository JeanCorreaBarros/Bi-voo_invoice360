"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import toast from "react-hot-toast"
import { ArrowLeft, Ban, Check, Download, FileText, Pencil, Plus, Send, Truck, X } from "lucide-react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { FIELD } from "@/components/party-fields"
import { CancelDocumentDialog, ConvertDialog, InvoiceDocumentsDialog, type Billable } from "@/components/sales-document-dialogs"
import { SalesDocumentForm, Totals } from "@/components/sales-document-form"
import { SendDocumentDialog } from "@/components/send-invoice-dialog"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { sumLines, taxLabel, taxRows } from "@/lib/tax"
import { useAuth } from "@/lib/auth-context"
import { sellsProducts } from "@/lib/nav-access"
import { api, apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { DOC_INFO, pesos, STATE_STYLE, stateLabel, termLabel, units, type DocState, type DocType, type SalesDoc } from "@/lib/sales-documents"

const PRIMARY = "bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"
const CARD = "bg-white rounded-2xl border border-gray-200"

function StateBadge({ type, state }: { type: DocType; state: DocState }) {
  return <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${STATE_STYLE[state]}`}>{stateLabel(type, state)}</span>
}

export function SalesDocumentsPage({ type }: { type: DocType }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-28 lg:pb-8">
        <div className="max-w-6xl mx-auto"><Suspense><Router type={type} /></Suspense></div>
      </main>
      <MobileBottomNav />
    </div>
  )
}

// ?ver=12 abre un documento y ?nueva=1 el formulario: así «atrás» funciona y
// los documentos se pueden enlazar entre sí.
function Router({ type }: { type: DocType }) {
  const params = useSearchParams()
  const router = useRouter()
  const path = usePathname()
  const can = useCan()
  const id = params.get("ver")
  if (id) return <Detail key={id} id={id} onBack={() => router.push(path)} />
  if (params.get("nueva") && can(DOC_INFO[type].permission)) {
    return <SalesDocumentForm type={type} onCancel={() => router.push(path)} onSaved={(d) => router.replace(`${path}?ver=${d.id}`)} />
  }
  return <List type={type} onOpen={(docId) => router.push(`${path}?ver=${docId}`)} onNew={() => router.push(`${path}?nueva=1`)} />
}

function List({ type, onOpen, onNew }: { type: DocType; onOpen: (id: number) => void; onNew: () => void }) {
  const info = DOC_INFO[type]
  const can = useCan()
  const [rows, setRows] = useState<SalesDoc[] | null>(null)
  const [page, setPage] = useState(1)
  const [lastPage, setLastPage] = useState(1)
  const [search, setSearch] = useState("")
  const [state, setState] = useState("")
  const [picked, setPicked] = useState<SalesDoc[]>([])
  const [invoicing, setInvoicing] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      apiJson(`sales-documents?${new URLSearchParams({ type, page: String(page), search, state })}`)
        .then((r) => { if (current) { setRows(r.data); setLastPage(r.lastPage) } })
        .catch((err) => { if (current) { setRows([]); toast.error(err.message) } })
    }, search ? 300 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [type, page, search, state, version])

  const canPick = type === "DELIVERY_NOTE" && can("invoice.create")
  const pickable = (d: SalesDoc) => d.state === "OPEN" && (picked.length === 0 || (picked[0].customerId === d.customerId && picked[0].customerNit === d.customerNit))
  const toggle = (d: SalesDoc) => setPicked((p) => (p.some((x) => x.id === d.id) ? p.filter((x) => x.id !== d.id) : [...p, d]))
  const filters: [string, string][] = [
    ["", "Todas"], ["PENDING", type === "DELIVERY_NOTE" ? "Por facturar" : "Pendientes"], ["DONE", type === "DELIVERY_NOTE" ? "Facturadas" : "Convertidas"],
    ...(type === "QUOTE" ? [["EXPIRED", "Vencidas"], ["REJECTED", "Rechazadas"]] as [string, string][] : []), ["CANCELLED", "Anuladas"],
  ]
  const check = (d: SalesDoc) => (
    <input type="checkbox" className="h-5 w-5 accent-[hsl(209,79%,35%)]" aria-label={`Elegir ${d.code} para facturar`} checked={picked.some((x) => x.id === d.id)} disabled={!pickable(d)} onChange={() => toggle(d)} />
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{info.plural}</h1>
          <p className="text-sm text-gray-600">{info.about}</p>
        </div>
        {can(info.permission) && <Button onClick={onNew} className={PRIMARY}><Plus className="h-4 w-4" /> {info.create}</Button>}
      </div>

      <div className="flex flex-col lg:flex-row gap-3">
        <input type="search" aria-label="Buscar" placeholder="Busca por cliente, documento o número" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className={`${FIELD} lg:max-w-sm`} />
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filtrar por estado">
          {filters.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={state === value} onClick={() => { setState(value); setPage(1) }}
              className={`px-4 h-11 rounded-xl text-sm font-semibold whitespace-nowrap border ${state === value ? "bg-[hsl(209,79%,27%)] text-white border-transparent" : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"}`}>{label}</button>
          ))}
        </div>
      </div>

      {picked.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          <p><b>{picked.map((d) => d.code).join(", ")}</b> de {picked[0].customerName}: {pesos(picked.reduce((s, d) => s + Number(d.total), 0))}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setPicked([])}>Quitar selección</Button>
            <Button size="sm" className={PRIMARY} onClick={() => setInvoicing(true)}>Facturar {picked.length === 1 ? "esta remisión" : `${picked.length} juntas`}</Button>
          </div>
        </div>
      )}

      {rows === null ? <p className="py-16 text-center text-gray-600 text-sm">Cargando...</p> : rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-600 bg-white rounded-2xl border border-dashed border-gray-300">{search || state ? "Nada coincide con la búsqueda" : info.empty}</p>
      ) : (
        <>
          <div className={`${CARD} hidden md:block overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-gray-700">
                  {canPick && <th className="pl-5 py-3 w-10"><span className="sr-only">Elegir</span></th>}
                  <th className="px-5 py-3 font-semibold">Número</th><th className="px-5 py-3 font-semibold">Cliente</th><th className="px-5 py-3 font-semibold">Fecha</th>
                  {type === "QUOTE" && <th className="px-5 py-3 font-semibold">Válida hasta</th>}
                  <th className="px-5 py-3 font-semibold">Estado</th><th className="px-5 py-3 font-semibold text-right">Total</th><th className="px-5 py-3 font-semibold">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((d) => (
                  <tr key={d.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => onOpen(d.id)}>
                    {canPick && <td className="pl-5 py-3" onClick={(e) => e.stopPropagation()}>{d.state === "OPEN" && check(d)}</td>}
                    <td className="px-5 py-3 whitespace-nowrap"><button type="button" className="font-bold text-[hsl(209,79%,30%)] hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(d.id) }}>{d.code}</button></td>
                    <td className="px-5 py-3 text-gray-900">{d.customerName}</td>
                    <td className="px-5 py-3 text-gray-700 whitespace-nowrap">{formatDay(d.date)}</td>
                    {type === "QUOTE" && <td className="px-5 py-3 text-gray-700 whitespace-nowrap">{formatDay(d.validUntil)}</td>}
                    <td className="px-5 py-3"><StateBadge type={type} state={d.state} /></td>
                    <td className="px-5 py-3 text-right font-bold text-gray-900 whitespace-nowrap tabular-nums">{pesos(d.total)}</td>
                    <td className="px-5 py-3 text-gray-700">{d.user?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden space-y-3">
            {rows.map((d) => (
              <li key={d.id} className={`${CARD} flex items-start gap-3 p-4`}>
                {canPick && d.state === "OPEN" && check(d)}
                <button type="button" onClick={() => onOpen(d.id)} className="flex-1 min-w-0 text-left">
                  <span className="flex items-center justify-between gap-2"><b className="text-[hsl(209,79%,30%)]">{d.code}</b><StateBadge type={type} state={d.state} /></span>
                  <span className="block truncate text-sm text-gray-900 mt-1">{d.customerName}</span>
                  <span className="flex justify-between text-sm mt-1"><span className="text-gray-600">{formatDay(d.date)}</span><b className="text-gray-900 tabular-nums">{pesos(d.total)}</b></span>
                </button>
              </li>
            ))}
          </ul>
          {lastPage > 1 && (
            <div className="flex items-center justify-center gap-4 text-sm text-gray-700">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
              Página {page} de {lastPage}
              <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>Siguiente</Button>
            </div>
          )}
        </>
      )}
      <InvoiceDocumentsDialog docs={picked} open={invoicing} onClose={() => setInvoicing(false)} onDone={() => { setInvoicing(false); setPicked([]); setVersion((v) => v + 1) }} />
    </div>
  )
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const can = useCan()
  const user = useAuth().user
  const router = useRouter()
  const [doc, setDoc] = useState<SalesDoc | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const [dialog, setDialog] = useState<"PROFORMA" | "DELIVERY_NOTE" | "invoice" | "cancel" | "email" | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => apiJson(`sales-documents/${id}`).then((r) => setDoc(r.data)).catch((err) => setError(err.message)), [id])
  useEffect(() => { load() }, [load])

  const back = <Button variant="ghost" size="icon" onClick={onBack} aria-label="Volver a la lista"><ArrowLeft className="h-5 w-5" /></Button>
  if (error) return <div className="flex items-center gap-3">{back}<p role="alert" className="text-sm text-red-700">{error}</p></div>
  if (!doc) return <p className="py-16 text-center text-gray-600 text-sm">Cargando...</p>
  if (editing) return <SalesDocumentForm type={doc.type} doc={doc} onCancel={() => setEditing(false)} onSaved={(d) => { setDoc(d); setEditing(false) }} />

  const manage = can(DOC_INFO[doc.type].permission)
  const usable = ["OPEN", "ACCEPTED", "PARTIAL"].includes(doc.state)
  const answerable = doc.type === "QUOTE" && doc.progress === "NONE" && doc.status !== "CANCELLED" && manage
  const answer = async (status: string) => {
    setBusy(true)
    try { setDoc((await apiJson(`sales-documents/${doc.id}/answer`, { method: "PATCH", body: JSON.stringify({ status }) })).data) }
    catch (err) { toast.error(err instanceof Error ? err.message : "No se pudo guardar") }
    finally { setBusy(false) }
  }
  const download = async (withPrices: boolean) => {
    setBusy(true)
    try {
      const url = URL.createObjectURL(await (await api(`sales-documents/${doc.id}/pdf${withPrices ? "" : "?prices=0"}`)).blob())
      const a = document.createElement("a")
      a.href = url; a.download = `${doc.code}.pdf`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (err) { toast.error(err instanceof Error ? err.message : "No se pudo descargar") }
    finally { setBusy(false) }
  }
  const open = (d: SalesDoc) => { setDialog(null); router.push(`${DOC_INFO[d.type].path}?ver=${d.id}`) }
  const facts: [string, string | null][] = [
    ["Fecha", formatDay(doc.date)], ["Válida hasta", doc.validUntil && formatDay(doc.validUntil)], ["Forma de pago", termLabel(doc.paymentTermDays)],
    ["Vendedor", doc.seller], ["Salió de", doc.warehouse], ["Entregar en", doc.deliveryAddress], ["Transporta", doc.carrier], ["Hecha por", doc.user?.name ?? null],
  ]
  const showPending = doc.state === "PARTIAL"

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        {back}
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{DOC_INFO[doc.type].name} {doc.code}</h1>
        <StateBadge type={doc.type} state={doc.state} />
      </div>

      <div className="flex flex-wrap gap-2">
        {usable && can("invoice.create") && <Button className={PRIMARY} onClick={() => setDialog("invoice")}><FileText className="h-4 w-4" /> Facturar</Button>}
        {usable && doc.type !== "DELIVERY_NOTE" && !doc.aiu && sellsProducts(user) && can("deliveryNote.manage") && <Button variant="outline" onClick={() => setDialog("DELIVERY_NOTE")}><Truck className="h-4 w-4" /> Hacer remisión</Button>}
        {usable && doc.type === "QUOTE" && manage && <Button variant="outline" onClick={() => setDialog("PROFORMA")}><FileText className="h-4 w-4" /> Pasar a prefactura</Button>}
        {answerable && doc.status !== "ACCEPTED" && <Button variant="outline" disabled={busy} onClick={() => answer("ACCEPTED")}><Check className="h-4 w-4" /> La aceptó</Button>}
        {answerable && doc.status !== "REJECTED" && <Button variant="outline" disabled={busy} onClick={() => answer("REJECTED")}><X className="h-4 w-4" /> La rechazó</Button>}
        {answerable && doc.status === "REJECTED" && <Button variant="outline" disabled={busy} onClick={() => answer("OPEN")}>Reabrir</Button>}
        {manage && doc.type !== "DELIVERY_NOTE" && doc.progress === "NONE" && doc.status !== "CANCELLED" && !doc.source && <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Editar</Button>}
        <Button variant="outline" disabled={busy} onClick={() => download(true)}><Download className="h-4 w-4" /> {doc.type === "DELIVERY_NOTE" ? "PDF con precios" : "PDF"}</Button>
        {doc.type === "DELIVERY_NOTE" && <Button variant="outline" disabled={busy} onClick={() => download(false)}><Download className="h-4 w-4" /> PDF sin precios</Button>}
        {manage && doc.status !== "CANCELLED" && <Button variant="outline" onClick={() => setDialog("email")}><Send className="h-4 w-4" /> Enviar</Button>}
        {manage && doc.status !== "CANCELLED" && doc.progress === "NONE" && <Button variant="ghost" className="text-red-700" onClick={() => setDialog("cancel")}><Ban className="h-4 w-4" /> Anular</Button>}
      </div>

      {doc.state === "EXPIRED" && <p className="rounded-xl bg-orange-50 text-orange-900 text-sm p-4">Venció el {formatDay(doc.validUntil)}. Para convertirla, edítala con otra fecha o marca que el cliente la aceptó.</p>}
      {doc.cancelReason && <p className="rounded-xl bg-gray-100 text-gray-800 text-sm p-4">Anulada: {doc.cancelReason}</p>}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px] items-start">
        <div className="space-y-5 min-w-0">
          <section className={`${CARD} p-4 sm:p-5`}>
            <h2 className="font-bold text-gray-900">{doc.customerName}</h2>
            <p className="text-sm text-gray-700 break-words">{[doc.customerNit, doc.customerPhone, doc.customerEmail, doc.customerAddress].filter(Boolean).join(" · ")}</p>
            <dl className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
              {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-gray-600">{k}</dt><dd className="font-semibold text-gray-900 break-words">{v}</dd></div>)}
            </dl>
          </section>
          <section className={`${CARD} divide-y divide-gray-100`}>
            {doc.lines.map((l) => (
              <div key={l.id} className="p-4 sm:px-5 flex items-start justify-between gap-4 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900">{l.name}</p>
                  {l.description && <p className="text-gray-700 break-words">{l.description}</p>}
                  <p className="text-gray-600">{units(l.quantity)} × {pesos(l.price)}{Number(l.discount) > 0 && ` − ${pesos(l.discount)}`} · {taxLabel(l)}</p>
                  {showPending && <p className={l.pending > 0 ? "text-amber-800" : "text-emerald-800"}>{l.pending > 0 ? `Pendiente: ${units(l.pending)}` : "Completo"}</p>}
                </div>
                <span className="font-bold text-gray-900 whitespace-nowrap tabular-nums">{pesos(l.total)}</span>
              </div>
            ))}
          </section>
          {doc.aiu && <section className={`${CARD} p-4 sm:p-5 text-sm`}><h2 className="font-bold text-gray-900 mb-1">Contrato con AIU</h2><p className="text-gray-800 break-words">{doc.aiu.contract}</p></section>}
          {doc.note && <section className={`${CARD} p-4 sm:p-5 text-sm`}><h2 className="font-bold text-gray-900 mb-1">Notas</h2><p className="text-gray-800 whitespace-pre-wrap break-words">{doc.note}</p></section>}
        </div>
        <div className="space-y-5">
          <section className={`${CARD} p-4 sm:p-5`}><Totals {...doc} taxes={taxRows(sumLines(doc.lines.map((l) => ({ net: 0, tax: Number(l.tax), taxKind: l.taxKind, taxPercent: l.taxPercent }))))} /></section>
          {(doc.source || doc.children.length > 0 || doc.invoices.length > 0) && (
            <section className={`${CARD} p-4 sm:p-5 text-sm`}>
              <h2 className="font-bold text-gray-900 mb-2">Documentos relacionados</h2>
              <ul className="space-y-2">
                {doc.source && <li className="text-gray-700">Viene de <DocLink d={doc.source} /></li>}
                {doc.children.map((c) => <li key={c.id} className="text-gray-700">{DOC_INFO[c.type].name} <DocLink d={c} />{c.status === "CANCELLED" && " (anulada)"}</li>)}
                {doc.invoices.map((i) => <li key={i.id} className="text-gray-700">Factura <b className="text-gray-900">{i.code}</b>{i.status === "CANCELLED" && " (anulada)"}</li>)}
              </ul>
            </section>
          )}
          {doc.emailedAt && <p className="text-sm text-gray-700 break-words">Enviada a {doc.emailedTo} el {formatDay(doc.emailedAt)}</p>}
        </div>
      </div>

      <ConvertDialog doc={doc} to={dialog === "PROFORMA" || dialog === "DELIVERY_NOTE" ? dialog : null} onClose={() => setDialog(null)} onDone={open} />
      <InvoiceDocumentsDialog docs={[doc] as Billable[]} open={dialog === "invoice"} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load() }} />
      <CancelDocumentDialog doc={doc} open={dialog === "cancel"} onClose={() => setDialog(null)} onDone={(d) => { setDialog(null); setDoc(d) }} />
      <SendDocumentDialog
        open={dialog === "email"} onClose={() => setDialog(null)} onSent={load} path={`sales-documents/${doc.id}/email`} email={doc.customerEmail}
        title={`Enviar ${doc.code} por correo`} about={`${doc.customerName} recibe el PDF.`}
        extra={doc.type === "DELIVERY_NOTE" ? { key: "prices", label: "Mostrar los precios" } : undefined}
      />
    </div>
  )
}

const DocLink = ({ d }: { d: { id: number; type: DocType; code: string } }) =>
  <Link href={`${DOC_INFO[d.type].path}?ver=${d.id}`} className="font-bold text-[hsl(209,79%,30%)] hover:underline">{d.code}</Link>

/** En la factura: de qué cotización, prefactura o remisiones salió. */
export function InvoiceOrigin({ invoiceId }: { invoiceId: string }) {
  const can = useCan()
  const [docs, setDocs] = useState<{ id: number; type: DocType; code: string }[]>([])
  useEffect(() => {
    let current = true
    setDocs([])
    apiJson(`sales-documents/by-invoice/${invoiceId}`).then((r) => current && setDocs(r.data)).catch(() => {})
    return () => { current = false }
  }, [invoiceId])
  if (docs.length === 0) return null
  const linked = can("salesDocument.read", "salesDocument.manage", "deliveryNote.manage")
  return (
    <p className="mt-4 text-sm text-gray-700">
      Viene de {docs.map((d, i) => <span key={d.id}>{i > 0 && ", "}{linked ? <DocLink d={d} /> : <b>{d.code}</b>}</span>)}
    </p>
  )
}
