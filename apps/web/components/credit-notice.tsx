"use client"

import { useEffect, useState } from "react"
import { AlertTriangle } from "lucide-react"
import { apiJson } from "@/lib/api-client"
import { pesos } from "@/lib/sales-documents"

type Credit = { id: string; name: string; days: number | null; limit: number | null; balance: number; available: number | null; overdue: number; overdueCount: number }

/** Avisa si el cliente ya debe facturas vencidas o si esta venta pasa de su cupo. No impide vender. */
export function CreditNotice({ customerId, nit, total, onCredit, already = 0 }: {
  customerId?: string; nit?: string; total: number; onCredit: boolean
  /** Lo que esta misma factura ya suma en lo que debe, al editarla. */
  already?: number
}) {
  const [credit, setCredit] = useState<Credit | null>(null)
  useEffect(() => {
    setCredit(null)
    if (!customerId && !nit?.trim()) return
    let live = true
    const wait = setTimeout(() => {
      apiJson(`customers/credit?${customerId ? `id=${encodeURIComponent(customerId)}` : `nit=${encodeURIComponent(nit!.trim())}`}`)
        .then((r) => live && setCredit(r.data)).catch(() => {})
    }, customerId ? 0 : 400)
    return () => { live = false; clearTimeout(wait) }
  }, [customerId, nit])

  if (!credit) return null
  const owes = Math.max(0, credit.balance - already)
  const over = onCredit && credit.limit !== null ? owes + total - credit.limit : 0
  const messages = [
    over > 0.01 && `Esta venta pasa el cupo de ${credit.name} por ${pesos(over)}: su cupo es ${pesos(credit.limit!)} y ya debe ${pesos(owes)}.`,
    credit.overdueCount > 0 && `${credit.name} tiene ${credit.overdueCount === 1 ? "una factura vencida" : `${credit.overdueCount} facturas vencidas`} por ${pesos(credit.overdue)}.`,
  ].filter(Boolean) as string[]
  if (!messages.length) {
    if (!onCredit || credit.limit === null) return null
    return <p className="text-sm text-gray-600">Cupo disponible después de esta venta: <b className="text-gray-900">{pesos(credit.limit - owes - total)}</b></p>
  }
  return (
    <div role="status" className="flex gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
      <div className="space-y-1">{messages.map((m) => <p key={m}>{m}</p>)}</div>
    </div>
  )
}
