"use client"

// Crear y editar en el catálogo. Un producto lleva existencias; un servicio
// solo se vende: no pide existencia, mínimos, marca ni código de barras.

import { useEffect, useState } from "react"
import toast from "react-hot-toast"
import { Briefcase, Package } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { apiJson } from "@/lib/api-client"
import { readTax, TAX_CODES, taxCode, taxLabel, type TaxKind } from "@/lib/tax"

export interface CatalogItem {
  id: string
  name: string
  sku: string
  barcode?: string | null
  type: string
  category?: string | null
  brand?: string | null
  unit?: string | null
  price: number
  cost?: number | null
  taxKind?: TaxKind
  taxPercent?: number | null
  taxExcluded?: boolean
  stock: number
  minStock?: number
  maxStock?: number | null
  allowsDecimals?: boolean
}

const EMPTY = {
  service: false, name: "", sku: "", price: "", stock: "", cost: "", category: "", brand: "", unit: "UND", barcode: "",
  minStock: "", maxStock: "", allowsDecimals: false, tax: "19%", // «» sin definir, «excluded» excluido de IVA
}
type Form = typeof EMPTY
type TextKey = { [K in keyof Form]: Form[K] extends string ? K : never }[keyof Form]

const FIELD = "w-full h-11 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 transition-all"
const LABEL = "block text-[11px] font-bold text-gray-500 uppercase tracking-widest ml-1"
const SERVICE_UNITS = ["Hora", "Día", "Mes", "Servicio", "Visita", "Proyecto"]
const text = (value: unknown) => (value === null || value === undefined ? "" : String(value))

const formOf = (item: CatalogItem | null, service: boolean): Form => item
  ? {
      service: item.type === "SERVICE", name: item.name, sku: item.sku, price: text(item.price), stock: text(item.stock), cost: text(item.cost),
      category: text(item.category), brand: text(item.brand), unit: text(item.unit), barcode: text(item.barcode), minStock: text(item.minStock),
      maxStock: text(item.maxStock), allowsDecimals: Boolean(item.allowsDecimals), tax: item.taxExcluded ? "excluded" : item.taxPercent == null ? "" : taxCode(item),
    }
  : { ...EMPTY, service, unit: service ? "Hora" : "UND" }

export function ProductFormDialog({ open, item, startAsService = false, chooseType: canChoose = true, onClose, onSaved }: {
  open: boolean; item: CatalogItem | null; startAsService?: boolean; chooseType?: boolean; onClose: () => void; onSaved: () => void
}) {
  const [form, setForm] = useState<Form>(EMPTY)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) setForm(formOf(item, startAsService))
  }, [open, item, startAsService])

  const set = (changes: Partial<Form>) => setForm((current) => ({ ...current, ...changes }))
  const { service } = form
  const word = service ? "servicio" : "producto"
  const losesStock = service && item && item.type !== "SERVICE" ? Number(item.stock) : 0

  const chooseType = (next: boolean) => {
    // La unidad que viene puesta cambia con el tipo; la que se escribió, no.
    const untouched = !item && ["UND", "Hora"].includes(form.unit)
    set({ service: next, ...(untouched ? { unit: next ? "Hora" : "UND" } : {}) })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await apiJson(item ? `products/${item.id}` : "products", {
        method: item ? "PUT" : "POST",
        body: JSON.stringify({
          type: service ? "SERVICE" : item && item.type !== "SERVICE" ? item.type : "PRODUCT",
          name: form.name.trim(), sku: form.sku.trim(), price: Number(form.price), cost: Number(form.cost) || 0,
          ...(form.tax === "" ? { taxKind: "IVA", taxPercent: null } : readTax(form.tax === "excluded" ? "0%" : form.tax)), taxExcluded: form.tax === "excluded",
          category: form.category.trim() || null, unit: form.unit.trim() || (service ? "Servicio" : "UND"),
          ...(service ? {} : {
            stock: Number(form.stock) || 0, brand: form.brand.trim() || null, barcode: form.barcode.trim() || null,
            minStock: Number(form.minStock) || 0, maxStock: form.maxStock ? Number(form.maxStock) : null, allowsDecimals: form.allowsDecimals,
          }),
        }),
      })
      toast.success(`${service ? "Servicio" : "Producto"} ${item ? "actualizado" : "creado"}`)
      onSaved()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `No se pudo guardar el ${word}`)
    } finally {
      setSaving(false)
    }
  }

  const field = (key: TextKey, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <label htmlFor={`product-${key}`} className={LABEL}>{label}</label>
      <input id={`product-${key}`} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} className={FIELD} {...props} />
    </div>
  )
  const money = { type: "number", min: "0", step: "0.01", placeholder: "0.00" }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-xl max-h-[calc(100vh-2rem)] overflow-hidden rounded-3xl p-0 border-none shadow-2xl flex flex-col">
        <div className="px-6 py-5 border-b border-gray-100">
          <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">{item ? "Editar" : "Nuevo"} {word}</DialogTitle>
          <DialogDescription className="text-xs text-gray-500 mt-1">
            {service ? "Lo vendes sin manejar existencias: asesorías, mantenimientos, mensualidades." : "Lo vendes y descuenta existencias del inventario."}
          </DialogDescription>
        </div>

        <form onSubmit={submit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6 space-y-5">
            {item?.type !== "KIT" && (canChoose || (item && (item.type === "SERVICE") !== startAsService)) && (
              <div role="radiogroup" aria-label="¿Qué vendes?" className="grid grid-cols-2 gap-2">
                {([[false, "Producto", Package], [true, "Servicio", Briefcase]] as const).map(([value, label, Icon]) => (
                  <button key={label} type="button" role="radio" aria-checked={service === value} onClick={() => chooseType(value)}
                    className={`h-12 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-colors ${service === value ? "border-[hsl(209,79%,27%)] bg-blue-50 text-[hsl(209,79%,27%)]" : "border-gray-200 text-gray-500 hover:bg-gray-50"}`}>
                    <Icon size={17} /> {label}
                  </button>
                ))}
              </div>
            )}
            {losesStock !== 0 && (
              <p role="alert" className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
                Hay {losesStock.toLocaleString("es-CO")} en existencia. Al guardarlo como servicio quedan en 0 y el movimiento se ve en el kardex.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="sm:col-span-2">{field("name", "Nombre", { required: true, placeholder: service ? "Ej: Mantenimiento de aire acondicionado" : "Ej: Camiseta básica negra" })}</div>
              {field("sku", "SKU / Referencia", { required: true, placeholder: service ? "SER-001" : "TSH-001" })}
              {field("price", "Precio de venta (sin impuesto)", { ...money, required: true })}
              {service ? (
                <>
                  {field("unit", "Se cobra por", { list: "service-units", placeholder: "Hora, día, mes…" })}
                  <datalist id="service-units">{SERVICE_UNITS.map((u) => <option key={u} value={u} />)}</datalist>
                </>
              ) : field("stock", item ? "Stock actual" : "Stock inicial", { type: "number", min: "0", step: form.allowsDecimals ? "0.01" : "1", required: true, placeholder: "0" })}

              <div className="space-y-1.5">
                <label htmlFor="product-tax" className={LABEL}>Impuesto</label>
                <select id="product-tax" value={form.tax} className={FIELD} onChange={(e) => set({ tax: e.target.value })}>
                  {form.tax === "" && <option value="">Sin definir (POS y compras usan IVA 19 %)</option>}
                  {[...(["", "excluded", ...TAX_CODES].includes(form.tax) ? [] : [form.tax]), ...TAX_CODES].map((code) => (
                    <option key={code} value={code}>{taxLabel(readTax(code))}{code === "0%" ? " (exento)" : code === "INC 8%" ? " (restaurantes)" : ""}</option>
                  ))}
                  <option value="excluded">Excluido de IVA</option>
                </select>
                {form.tax.startsWith("INC") && <p className="text-xs text-gray-600 ml-1">El impuesto al consumo no se mezcla con el IVA: sale aparte en la factura y va a su propia cuenta.</p>}
              </div>
              {field("cost", service ? "Lo que te cuesta prestarlo" : "Costo unitario", { ...money, placeholder: service ? "Opcional" : "0.00" })}
              {field("category", "Categoría", { placeholder: service ? "Ej: Mantenimiento" : "Ej: Empaques" })}

              {!service && (
                <>
                  {field("unit", "Unidad de medida", { placeholder: "UND, KG, CAJA…" })}
                  {field("brand", "Marca", { placeholder: "Opcional" })}
                  {field("barcode", "Código de barras", { placeholder: "Opcional" })}
                  {field("minStock", "Stock mínimo", { type: "number", min: "0", step: "any", placeholder: "0" })}
                  {field("maxStock", "Stock máximo", { type: "number", min: "0", step: "any", placeholder: "Opcional" })}
                  <label className="sm:col-span-2 flex items-start gap-3 rounded-xl border border-gray-200 p-3 text-sm text-gray-700 cursor-pointer">
                    <input type="checkbox" checked={form.allowsDecimals} onChange={(e) => set({ allowsDecimals: e.target.checked })} className="mt-0.5 h-4 w-4" />
                    <span><b>Permite decimales</b><span className="block text-xs text-gray-500">Actívalo si lo vendes por kilo, metro o litro (hasta 2 decimales). Apagado, solo cantidades enteras.</span></span>
                  </label>
                </>
              )}
            </div>
            {service && <p className="text-xs text-gray-500">La cantidad admite decimales: puedes cobrar 1,5 horas. El detalle de cada trabajo lo escribes en la factura.</p>}
          </div>

          <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex flex-col-reverse sm:flex-row gap-3">
            <button type="button" onClick={onClose} className="sm:flex-1 h-12 shrink-0 rounded-xl font-bold text-gray-500 hover:bg-gray-100 transition-all">Cancelar</button>
            <button type="submit" disabled={saving} className="sm:flex-[2] h-12 shrink-0 bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,32%)] text-white font-black rounded-xl transition-all disabled:opacity-50">
              {saving ? "Guardando…" : item ? "Guardar cambios" : `Crear ${word}`}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
