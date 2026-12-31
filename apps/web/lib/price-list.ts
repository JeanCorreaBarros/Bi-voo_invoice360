"use client"

import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { apiJson } from "@/lib/api-client"

export type PriceList = {
  id: string; name: string; description: string | null; percent: number; rounding: number; active: boolean
  itemCount: number; customerCount: number; updatedAt: string
}
type Priced = { id: string; price: number }
type Prices = Record<string, number>

export const percentLabel = (percent: number) =>
  percent === 0 ? "Precio general" : `${Math.abs(percent).toLocaleString("es-CO", { maximumFractionDigits: 2 })} % ${percent < 0 ? "menos" : "más"}`

/**
 * Con qué lista se está vendiendo. `onReprice` recibe el precio de antes y el
 * nuevo de cada producto: así solo cambian los que nadie escribió a mano.
 */
export function usePricing(onReprice?: (before: (p: Priced) => number, after: (p: Priced) => number) => void) {
  const [lists, setLists] = useState<PriceList[]>([])
  const [state, setState] = useState<{ id: string; prices: Prices | null }>({ id: "", prices: null })
  const current = useRef(state)
  const turn = useRef(0)
  const callback = useRef(onReprice)
  callback.current = onReprice

  useEffect(() => {
    apiJson("price-lists").then((r) => setLists(r.data.filter((l: PriceList) => l.active))).catch(() => {})
  }, [])

  const load = async (id: string | null | undefined, reprice: boolean) => {
    const mine = ++turn.current
    let next: { id: string; prices: Prices | null } = { id: "", prices: null }
    if (id) {
      if (id === current.current.id) return
      try { const r = await apiJson(`price-lists/${id}/prices`); next = { id, prices: r.data.prices } }
      catch (err) {
        // Una lista desactivada no impide vender: se cobra el precio general.
        if (reprice) toast(err instanceof Error ? `${err.message}. Se usa el precio general` : "Se usa el precio general")
      }
    }
    // Eligieron otra mientras cargaba esta.
    if (mine !== turn.current) return
    const before = current.current
    current.current = next
    setState(next)
    if (reprice && before.id !== next.id) callback.current?.((p) => before.prices?.[p.id] ?? p.price, (p) => next.prices?.[p.id] ?? p.price)
  }

  return {
    lists, listId: state.id,
    priceOf: (p: Priced) => state.prices?.[p.id] ?? p.price,
    /** Cambia de lista y vuelve a poner los precios. */
    choose: (id: string | null | undefined) => load(id, true),
    /** La usa sin tocar lo que ya está escrito, al abrir un documento guardado. */
    use: (id: string | null | undefined) => load(id, false),
  }
}
