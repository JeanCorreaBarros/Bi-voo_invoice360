"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { Toaster } from "react-hot-toast"
import { FileStack, Plus } from "lucide-react"
import { DashboardHeader } from "@/components/dashboard-header"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { FIELD } from "@/components/party-fields"
import { SupportBadge, SupportDocumentDetail } from "@/components/support-document-detail"
import { SupportDocumentForm } from "@/components/support-document-form"
import { Button } from "@/components/ui/button"
import { useCan } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"
import { pesos } from "@/lib/sales-documents"
import { stateOf, type Electronic, type SupportDoc } from "@/lib/support-documents"

const PATH = "/documento-soporte"
const PAGE_SIZE = 20
const FILTERS: [string, string, string[]][] = [
  ["", "Todos", []], ["open", "Sin enviar", ["DRAFT", "PENDING"]], ["ok", "Aceptados", ["ACCEPTED"]], ["bad", "Rechazados", ["REJECTED"]], ["void", "Anulados", ["CANCELLED", "VOIDED"]],
]
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

export default function SupportDocumentsPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Toaster position="top-right" />
      <DashboardHeader />
      <main className="flex-1 p-4 md:p-6 lg:p-8 pb-28 lg:pb-8"><div className="max-w-6xl mx-auto"><Suspense><Content /></Suspense></div></main>
      <MobileBottomNav />
    </div>
  )
}

// ?ver=12 abre un documento, ?nuevo=1 el formulario y ?compra=8 lo llena con esa compra.
function Content() {
  const params = useSearchParams()
  const router = useRouter()
  const can = useCan()
  const [list, setList] = useState<{ documents: SupportDoc[]; electronic: Electronic } | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState<SupportDoc | null>(null)
  const id = params.get("ver")
  const purchase = params.get("compra")
  const isNew = Boolean(params.get("nuevo") || purchase)

  const load = useCallback(() => { apiJson("support-documents").then((r) => setList(r.data)).catch((e) => setError(e.message)) }, [])
  useEffect(() => { load() }, [load, id, isNew])

  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>
  if (!list) return <p className="py-16 text-center text-sm text-gray-600">Cargando...</p>
  if (editing && String(editing.id) === id) return <SupportDocumentForm doc={editing} onCancel={() => setEditing(null)} onSaved={() => setEditing(null)} />
  if (isNew && can("document.manage")) return <SupportDocumentForm purchaseId={purchase} onCancel={() => router.push(purchase ? "/compras" : PATH)} onSaved={(d) => router.replace(`${PATH}?ver=${d.id}`)} />
  const canSend = list.electronic.ownSoftware && list.electronic.production
  if (id) return <SupportDocumentDetail key={id} id={id} canSend={canSend} onBack={() => router.push(PATH)} onEdit={setEditing} />
  return <List {...list} onOpen={(d) => router.push(`${PATH}?ver=${d.id}`)} onNew={() => router.push(`${PATH}?nuevo=1`)} />
}

function List({ documents, electronic, onOpen, onNew }: { documents: SupportDoc[]; electronic: Electronic; onOpen: (d: SupportDoc) => void; onNew: () => void }) {
  const can = useCan()
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState("")
  const [page, setPage] = useState(1)
  const found = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean)
    const states = FILTERS.find(([key]) => key === filter)![2]
    return documents.filter((d) => (!states.length || states.includes(stateOf(d))) && words.every((w) => plain(`${d.code ?? ""} ${d.supplierName} ${d.supplierNit ?? ""} ${d.concept}`).includes(w)))
  }, [documents, search, filter])
  const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE))
  const rows = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Documento soporte</h1>
          <p className="text-sm text-gray-600">Compras a personas o negocios que no están obligados a facturar. Lo haces tú y respalda el gasto ante la DIAN.</p>
        </div>
        {can("document.manage") && <Button onClick={onNew} className="bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white"><Plus className="h-4 w-4" /> Nuevo documento soporte</Button>}
      </div>

      {!(electronic.ownSoftware && electronic.production) && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {electronic.ownSoftware
            ? "Todavía no se envían a la DIAN desde aquí: falta habilitar el documento soporte, que la DIAN aprueba aparte de las facturas."
            : "Tu empresa no envía a la DIAN desde Bi360: estos documentos quedan como registro interno y debes hacerlos también en la página de la DIAN."}
          {can("company.manage") && <Link href="/configuracion#dian" className="ml-1 font-semibold underline">Ir a Configuración</Link>}
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-3">
        <input type="search" aria-label="Buscar" placeholder="Busca por vendedor, documento, número o concepto" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className={`${FIELD} lg:max-w-sm`} />
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filtrar por estado">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(1) }}
              className={`px-4 h-11 rounded-xl text-sm font-semibold whitespace-nowrap border ${filter === key ? "bg-[hsl(209,79%,27%)] text-white border-transparent" : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"}`}>{label}</button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-gray-300">
          <FileStack className="h-10 w-10 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-600">{documents.length ? "Nada coincide con la búsqueda" : "Todavía no hay documentos soporte"}</p>
        </div>
      ) : (
        <>
          <div className="hidden md:block bg-white rounded-2xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-gray-200 text-left text-gray-700">{["Número", "Vendedor", "Concepto", "Fecha", "Estado"].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}<th className="px-5 py-3 font-semibold text-right">Total</th><th className="px-5 py-3 font-semibold">Usuario</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((d) => (
                  <tr key={d.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => onOpen(d)}>
                    <td className="px-5 py-3 whitespace-nowrap"><button type="button" className="font-bold text-[hsl(209,79%,30%)] hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(d) }}>{d.code ?? "Sin número"}</button></td>
                    <td className="px-5 py-3 text-gray-900">{d.supplierName}</td>
                    <td className="px-5 py-3 text-gray-700 max-w-xs truncate">{d.concept}</td>
                    <td className="px-5 py-3 text-gray-700 whitespace-nowrap">{formatDay(d.date)}</td>
                    <td className="px-5 py-3"><SupportBadge doc={d} /></td>
                    <td className="px-5 py-3 text-right font-bold text-gray-900 whitespace-nowrap tabular-nums">{pesos(d.total)}</td>
                    <td className="px-5 py-3 text-gray-700">{d.user?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden space-y-3">
            {rows.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => onOpen(d)} className="w-full text-left bg-white rounded-2xl border border-gray-200 p-4 space-y-1.5">
                  <span className="flex items-center justify-between gap-3"><b className="text-[hsl(209,79%,30%)]">{d.code ?? "Sin número"}</b><SupportBadge doc={d} /></span>
                  <span className="block text-sm font-semibold text-gray-900 break-words">{d.supplierName}</span>
                  <span className="block text-sm text-gray-600 break-words">{d.concept}</span>
                  <span className="flex justify-between text-sm text-gray-600"><span>{formatDay(d.date)}{d.user && ` · ${d.user.name}`}</span><b className="text-gray-900 tabular-nums">{pesos(d.total)}</b></span>
                </button>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm text-gray-700">
              <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</Button>
              Página {page} de {pages}
              <Button variant="outline" size="sm" disabled={page === pages} onClick={() => setPage(page + 1)}>Siguiente</Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
