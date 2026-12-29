"use client"

import { useEffect, useState } from "react"
import { Search } from "lucide-react"
import { FIELD, LABEL } from "@/components/party-fields"
import { apiJson } from "@/lib/api-client"
import { formatDay } from "@/lib/dates"

export type PickedInvoice = { id: number; orderPrefix: string; orderId: number; orderReceiverName: string; orderTotalAmountDue: string; orderDate: string; status: string }

const money = (n: number | string) => `$${Math.round(Number(n)).toLocaleString("es-CO")}`

/** Busca entre todas las facturas de la empresa, no solo en las últimas. */
export function InvoicePicker({ value, onChange }: { value: PickedInvoice | null; onChange: (i: PickedInvoice | null) => void }) {
  const [search, setSearch] = useState("")
  const [found, setFound] = useState<PickedInvoice[] | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    if (value) return
    let current = true
    const timer = setTimeout(() => {
      apiJson(`invoices?limit=20&search=${encodeURIComponent(search.trim())}`)
        .then((r) => { if (current) { setFound(r.data.filter((i: PickedInvoice) => i.status !== "CANCELLED")); setError("") } })
        .catch((e) => current && setError(e.message))
    }, search ? 300 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [search, value])

  if (value) {
    return (
      <div>
        <p className={LABEL}>Factura</p>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm">
          <span className="min-w-0">
            <b className="text-gray-900">{value.orderPrefix}-{value.orderId}</b>
            <span className="block truncate text-gray-600">{value.orderReceiverName} · {money(value.orderTotalAmountDue)}</span>
          </span>
          <button type="button" onClick={() => onChange(null)} className="shrink-0 min-h-10 px-2 font-semibold text-[hsl(209,79%,30%)] hover:underline">Cambiar</button>
        </div>
      </div>
    )
  }
  return (
    <div>
      <label htmlFor="invoice-search" className={LABEL}>Factura</label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden />
        <input id="invoice-search" type="search" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Número, cliente o documento" className={`${FIELD} pl-9`} />
      </div>
      {error && <p role="alert" className="text-sm text-red-700 mt-2">{error}</p>}
      <ul className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100">
        {found === null && !error && <li className="p-3 text-sm text-gray-500">Buscando…</li>}
        {found?.length === 0 && <li className="p-3 text-sm text-gray-500">No hay facturas con esa búsqueda</li>}
        {found?.map((i) => (
          <li key={i.id}>
            <button type="button" onClick={() => onChange(i)} className="w-full text-left px-3 py-2.5 text-sm hover:bg-blue-50 focus-visible:bg-blue-50 outline-none">
              <span className="flex justify-between gap-3"><b className="text-gray-900">{i.orderPrefix}-{i.orderId}</b><span className="tabular-nums text-gray-900">{money(i.orderTotalAmountDue)}</span></span>
              <span className="flex justify-between gap-3 text-gray-600"><span className="truncate">{i.orderReceiverName}</span><span className="shrink-0">{formatDay(i.orderDate)}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
