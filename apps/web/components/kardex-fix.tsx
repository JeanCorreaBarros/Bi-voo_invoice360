"use client"

// Aviso en Existencias cuando el kardex no explica las existencias (productos
// creados o editados con versiones anteriores). Muestra qué va a registrar y
// solo lo hace si la persona acepta. No cambia las existencias.

import { useCallback, useEffect, useState } from "react"
import toast from "react-hot-toast"
import { AlertTriangle } from "lucide-react"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api/"

type Difference = { productId: string; name: string; sku: string; unit: string | null; stock: number; kardex: number; difference: number; withoutWarehouse: number }

async function call(path: string, body?: unknown) {
  const token = sessionStorage.getItem("token")
  const res = await fetch(`${apiBase}inventory/kardex-differences${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: token ? `Bearer ${token}` : "", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await res.json().catch(() => null)
  if (!res.ok || !result?.ok) throw new Error(result?.message || "No se pudo consultar el kardex")
  return result.data
}

export function KardexFix() {
  const { user } = useAuth()
  const [items, setItems] = useState<Difference[]>([])
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try { setItems(await call("")) } catch { setItems([]) }
  }, [])
  useEffect(() => { load() }, [load])

  if (items.length === 0 || !user?.permissions?.includes("inventory.adjust")) return null

  const fix = async () => {
    setSaving(true)
    try {
      await call("/fix", { products: items.map(({ productId, difference, withoutWarehouse }) => ({ productId, difference, withoutWarehouse })) })
      toast.success("Kardex cuadrado con las existencias")
      setOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cuadrar el kardex")
    } finally {
      setSaving(false)
      load()
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <AlertTriangle className="h-5 w-5 shrink-0" />
        <p className="flex-1 min-w-[240px]">{items.length} producto(s) tienen existencias que el kardex no explica, porque se crearon con una versión anterior.</p>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} className="bg-white">Revisar</Button>
      </div>
      <Dialog open={open} onOpenChange={(o) => { if (!saving) setOpen(o) }}>
        <DialogContent className="bg-white sm:max-w-2xl rounded-2xl">
          <DialogTitle>Cuadrar el kardex</DialogTitle>
          <DialogDescription>
            Se registra un movimiento por la diferencia, en la bodega principal. Tus existencias y tu contabilidad no cambian.
          </DialogDescription>
          <div className="max-h-80 overflow-auto border border-gray-100 rounded-xl">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-50 text-xs text-gray-500">
                <tr>{["Producto", "Existencia", "Kardex", "Movimiento a registrar"].map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-gray-100 tabular-nums">
                {items.map((p) => (
                  <tr key={p.productId}>
                    <td className="px-3 py-2">{p.name}<span className="block text-xs text-gray-400">{p.sku}{p.withoutWarehouse > 0 && ` · ${p.withoutWarehouse} movimiento(s) sin bodega`}</span></td>
                    <td className="px-3 py-2 text-right">{p.stock.toLocaleString("es-CO")}</td>
                    <td className="px-3 py-2 text-right">{p.kardex.toLocaleString("es-CO")}</td>
                    <td className="px-3 py-2 text-right font-semibold">{p.difference === 0 ? "Solo asignar bodega" : `${p.difference > 0 ? "Entrada" : "Salida"} de ${Math.abs(p.difference).toLocaleString("es-CO")}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>Cancelar</Button>
            <Button disabled={saving} onClick={fix} className="bg-[hsl(209,79%,35%)] hover:bg-[hsl(209,79%,30%)] text-white">{saving ? "Registrando..." : "Aceptar y cuadrar"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
