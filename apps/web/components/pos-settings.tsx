"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { errorText } from "@/components/opening-balances"
import { apiJson } from "@/lib/api-client"

type Resolution = { id: number; prefix: string; currentNumber: number; fromNumber: number; toNumber: number }
type Warehouse = { id: string; name: string; isDefault: boolean }

const FIELD = "w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 focus:ring-2 focus:ring-[hsl(209,79%,35%)] outline-none"
// La primera factura usa el número siguiente al último guardado.
const nextNumber = (r: Resolution) => `${r.prefix}-${r.currentNumber + 1}`

/** Con qué numeración factura el POS y de qué bodega descuenta. */
export function PosSettings() {
  const [data, setData] = useState<{ resolutions: Resolution[]; warehouses: Warehouse[] } | null>(null)
  const [resolutionId, setResolutionId] = useState("")
  const [warehouseId, setWarehouseId] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    apiJson("pos/settings")
      .then((res) => {
        setData(res)
        setResolutionId(String(res.settings.resolutionId ?? ""))
        setWarehouseId(res.settings.warehouseId ?? "")
      })
      .catch((err) => setError(errorText(err)))
  }, [])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiJson("pos/settings", {
        method: "PUT",
        body: JSON.stringify({ resolutionId: Number(resolutionId) || null, warehouseId: warehouseId || null }),
      })
      toast.success("Configuración del POS guardada")
    } catch (err) {
      toast.error(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Cargando...</p>

  return (
    <form onSubmit={save} className="space-y-5 max-w-xl">
      <div className="space-y-1.5">
        <label htmlFor="pos-resolucion" className="block text-sm font-semibold text-gray-800">Numeración de las ventas</label>
        <select id="pos-resolucion" required value={resolutionId} onChange={(e) => setResolutionId(e.target.value)} className={FIELD}>
          <option value="">Elige una resolución</option>
          {data.resolutions.map((r) => (
            <option key={r.id} value={r.id}>{r.prefix} (del {r.fromNumber} al {r.toNumber}, sigue {nextNumber(r)})</option>
          ))}
        </select>
        <p className="text-xs text-gray-500">
          {data.resolutions.length === 0
            ? "Primero crea una en la pestaña Resoluciones, por ejemplo con el prefijo POS."
            : "Usa una distinta de FV y NV para separar las ventas de mostrador."}
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pos-bodega" className="block text-sm font-semibold text-gray-800">Bodega de donde sale la mercancía</label>
        <select id="pos-bodega" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={FIELD}>
          <option value="">La principal</option>
          {data.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.isDefault ? " (principal)" : ""}</option>)}
        </select>
      </div>

      <Button type="submit" disabled={saving || !resolutionId} className="bg-blue-600 hover:bg-blue-700 text-white">
        {saving ? "Guardando..." : "Guardar"}
      </Button>
    </form>
  )
}
