"use client"

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Button } from "@/components/ui/button"
import { errorText } from "@/components/opening-balances"
import { apiJson } from "@/lib/api-client"

type Resolution = { id: number; kind: string; prefix: string; currentNumber: number; fromNumber: number; toNumber: number }
type Warehouse = { id: string; name: string; isDefault: boolean }

const FIELD = "w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 focus:ring-2 focus:ring-[hsl(209,79%,35%)] outline-none"
// La primera factura usa el número siguiente al último guardado.
const nextNumber = (r: Resolution) => `${r.prefix}-${Math.max(r.currentNumber + 1, r.fromNumber)}`

/** Con qué numeración factura el POS y de qué bodega descuenta. */
export function PosSettings() {
  const [data, setData] = useState<{ resolutions: Resolution[]; warehouses: Warehouse[]; electronicTickets: boolean } | null>(null)
  const [resolutionId, setResolutionId] = useState("")
  const [warehouseId, setWarehouseId] = useState("")
  const [extra, setExtra] = useState({ invoiceResolutionId: "", registerPlate: "", registerLocation: "", registerType: "" })
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    apiJson("pos/settings")
      .then((res) => {
        setData(res)
        setResolutionId(String(res.settings.resolutionId ?? ""))
        setWarehouseId(res.settings.warehouseId ?? "")
        setExtra({
          invoiceResolutionId: String(res.settings.invoiceResolutionId ?? ""), registerPlate: res.settings.registerPlate ?? "",
          registerLocation: res.settings.registerLocation ?? "", registerType: res.settings.registerType ?? "",
        })
      })
      .catch((err) => setError(errorText(err)))
  }, [])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiJson("pos/settings", {
        method: "PUT",
        body: JSON.stringify({ resolutionId: Number(resolutionId) || null, warehouseId: warehouseId || null, ...extra, invoiceResolutionId: Number(extra.invoiceResolutionId) || null }),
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

  const tickets = data.resolutions.find((r) => String(r.id) === resolutionId)?.kind === "POS"
  const text = (key: "registerPlate" | "registerLocation" | "registerType", label: string, max: number, placeholder: string) => (
    <div className="space-y-1.5">
      <label htmlFor={`pos-${key}`} className="block text-sm font-semibold text-gray-800">{label}</label>
      <input id={`pos-${key}`} maxLength={max} value={extra[key]} placeholder={placeholder} onChange={(e) => setExtra({ ...extra, [key]: e.target.value })} className={FIELD} />
    </div>
  )

  return (
    <form onSubmit={save} className="space-y-5 max-w-xl">
      <div className="space-y-1.5">
        <label htmlFor="pos-resolucion" className="block text-sm font-semibold text-gray-800">Numeración de las ventas</label>
        <select id="pos-resolucion" required value={resolutionId} onChange={(e) => setResolutionId(e.target.value)} className={FIELD}>
          <option value="">Elige una resolución</option>
          {data.resolutions.map((r) => (
            <option key={r.id} value={r.id} disabled={r.kind === "POS" && !data.electronicTickets}>{r.prefix}{r.kind === "POS" && " · tiquete electrónico"} (del {r.fromNumber} al {r.toNumber}, sigue {nextNumber(r)})</option>
          ))}
        </select>
        <p className="text-xs text-gray-500">
          {data.resolutions.length === 0
            ? "Primero crea una en la pestaña Resoluciones, por ejemplo con el prefijo POS."
            : "Usa una distinta de FV y NV para separar las ventas de mostrador."}
        </p>
        {data.resolutions.some((r) => r.kind === "POS") && !data.electronicTickets && <p className="text-xs text-amber-800">Para usar la de tiquetes electrónicos termina primero el paso «Tiquete POS» en Factura electrónica.</p>}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pos-facturas" className="block text-sm font-semibold text-gray-800">Numeración cuando el cliente pide factura (opcional)</label>
        <select id="pos-facturas" value={extra.invoiceResolutionId} onChange={(e) => setExtra({ ...extra, invoiceResolutionId: e.target.value })} className={FIELD}>
          <option value="">No se hacen facturas en la caja</option>
          {data.resolutions.filter((r) => r.kind === "INVOICE" && String(r.id) !== resolutionId).map((r) => <option key={r.id} value={r.id}>{r.prefix} (sigue {nextNumber(r)})</option>)}
        </select>
        <p className="text-xs text-gray-500">Al cobrar, el cajero escoge entre tiquete y factura.</p>
      </div>

      {tickets && (
        <fieldset className="rounded-2xl border border-gray-200 p-4 space-y-4">
          <legend className="px-1 text-sm font-semibold text-gray-800">Datos de la caja para la DIAN</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {text("registerPlate", "Placa o número de la caja", 40, "CAJA-1")}
            {text("registerType", "Tipo de caja", 60, "Caja principal")}
          </div>
          {text("registerLocation", "Dónde está", 120, "Si lo dejas vacío va la dirección de la empresa")}
        </fieldset>
      )}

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
