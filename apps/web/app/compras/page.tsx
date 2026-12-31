"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { errorMessage, writtenHeld, type PurchaseOrder, type ReceivedDraft } from "@/lib/purchases"
import { formatDay, toDay, today } from "@/lib/dates"
import { NO_SETTINGS, heldBody, heldPercents, suggestWithholdings, type HeldForm, type SupplierRates, type WithholdingSettings } from "@/lib/purchase-withholdings"
import { useCan, useHasModule } from "@/lib/access"
import { apiJson } from "@/lib/api-client"
import { DEFAULT_TAX_CODE, readTax, sumLines, taxCode, taxLabel, taxRows, type TaxKind } from "@/lib/tax"
import { TaxSelect } from "@/components/tax-fields"
import { PurchaseWithholdings } from "@/components/purchase-withholdings"
import { ErrorBox } from "@/components/purchase-parts"
import { PurchaseReturnDialog } from "@/components/purchase-return-dialog"
import { DashboardHeader } from "@/components/dashboard-header"
import { useState, useEffect, useRef } from "react"
import { Ban, Plus, Trash2, X, Edit2, Search, ChevronLeft, ChevronRight, User, Hash, Phone, Mail, MapPin, Box, DollarSign, FileText, Percent, Sparkles, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import toast from "react-hot-toast"
import { MobileBottomNav } from "@/components/mobile-bottom-nav"
import { motion, AnimatePresence } from "framer-motion"
import { useAiEvent } from "@/hooks/use-ai-event"
import { AiSuggestButton } from "@/components/ai-suggest-button"
import { AiResultPanel } from "@/components/ai-result-panel"

const DEFAULT_PROMPT_PREDICCION_COMPRAS =
  "Según el consumo/ventas recientes y el stock actual, estima qué productos habrá que comprar en las próximas semanas y en qué cantidad aproximada."
const DEFAULT_PROMPT_ANALISIS_PRECIOS =
  "Analiza el histórico de precios de compra de este producto y explica la tendencia (subiendo, bajando, estable) y si el precio actual es razonable."
const DEFAULT_PROMPT_RECOMENDACION_PROVEEDOR =
  "Con base en el historial de compras (precio, frecuencia, cumplimiento), recomienda el mejor proveedor para esta compra."

interface Product {
  id: string
  name: string
  sku: string
  price: number
  cost?: number | null
  taxKind?: TaxKind
  taxPercent?: number | null
  type?: string
  stock: number
}

// Lo que se vende con impuesto al consumo se compra casi siempre con IVA.
const purchaseTax = (product?: Product) => (!product || product.taxKind === "INC" ? DEFAULT_TAX_CODE : taxCode(product))
const savedTax = (d: PurchaseDetail) => readTax(taxCode(d))

interface Supplier extends SupplierRates {
  id: string
  name: string
  nit: string
  email: string
  phone: string
  address: string
  active: boolean
}

interface PurchaseItem {
  productId: string
  productName: string
  quantity: number | string
  cost: number | string
  taxKind?: TaxKind
  taxPercent: number
  /** Renglón de la factura electrónica del proveedor y cómo lo llama él. */
  receivedLine?: number
  description?: string
}

interface PurchaseDetail {
  id: number
  purchaseId: number
  productId: string
  quantity: string | number
  cost: string | number
  total: string | number
  taxKind?: TaxKind
  taxPercent?: number | null
  product?: {
    id: string
    name: string
    sku: string
    price: number
  }
}

interface Purchase {
  id: string | number
  supplierName: string
  supplierNit: string
  invoiceNumber: string
  items?: PurchaseItem[]
  details?: PurchaseDetail[]
  subtotal: string | number
  tax: string | number
  total: string | number
  retefuente: number
  reteica: number
  reteiva: number
  withheld: string | number
  status: string
  openingBalanceId?: number | null
  dueDate?: string | null
  credited?: string | number
  order?: { id: number; number: number } | null
  returns?: { id: number }[]
  supportDocuments?: { id: number; prefix: string | null; number: number | null }[]
  createdAt: string
  date?: string
}

/** Compra que llega llena desde una orden o desde la factura electrónica del proveedor. */
type Start = Pick<CreateModalState, "supplierId" | "supplierName" | "supplierNit" | "invoiceNumber" | "date" | "dueDate" | "held" | "items"> & { orderId?: number; receivedInvoiceId?: number; notes: string[]; total?: number }

const fromOrder = (o: PurchaseOrder): Start => ({
  orderId: o.id, supplierId: o.supplierId ?? "", supplierName: o.supplierName, supplierNit: o.supplierNit ?? "", invoiceNumber: "", date: today(), dueDate: "", held: {},
  items: o.lines.filter((l) => l.pending > 0).map((l) => ({ productId: l.productId, productName: l.name, quantity: l.pending, cost: l.cost, taxKind: l.taxKind, taxPercent: l.taxPercent })),
  notes: [`Es lo que falta de la orden ${o.code}. Deja solo lo que llegó: lo demás sigue pendiente.`],
})
const fromReceived = (d: ReceivedDraft): Start => ({
  receivedInvoiceId: d.id, supplierId: d.supplierId, supplierName: d.supplierName, supplierNit: d.supplierNit, invoiceNumber: d.invoiceNumber, date: d.day, dueDate: d.dueDay ?? "", total: d.total,
  held: writtenHeld(d.held),
  items: d.lines.map((l) => ({ productId: l.productId ?? "", productName: "", description: l.description, receivedLine: l.line, quantity: l.quantity, cost: l.cost, taxKind: l.taxKind, taxPercent: l.taxPercent })),
  notes: [...(d.supplierIsNew ? [`Agregamos a ${d.supplierName} en Proveedores con los datos de su factura.`] : []), ...(d.lines.some((l) => !l.productId) ? ["Elige qué producto tuyo es cada renglón. La próxima vez Bi360 lo recuerda. Si no lo tienes, créalo primero en Inventario."] : [])],
})

interface CreateModalState {
  supplierId: string
  supplierName: string
  supplierNit: string
  invoiceNumber: string
  date: string
  dueDate: string
  held: HeldForm
  items: PurchaseItem[]
  selectedProduct: string
  selectedProductCost: number
  selectedTax: string
  quantity: number
}

const itemTotals = (items: PurchaseItem[]) => sumLines(items.map((i) => ({ net: Math.round(Number(i.quantity) * Number(i.cost) * 100) / 100, taxKind: i.taxKind, taxPercent: i.taxPercent })))

/** Los porcentajes de retención con los que se guarda: lo escrito o lo sugerido. */
function heldFor(form: CreateModalState, settings: WithholdingSettings, supplier: Supplier | null) {
  const totals = itemTotals(form.items)
  return heldBody(heldPercents(form.held, suggestWithholdings(settings, supplier, totals.subtotal, totals.iva).percents))
}

function WithholdingSection({ form, setForm, settings, supplier }: { form: CreateModalState; setForm: (f: CreateModalState) => void; settings: WithholdingSettings; supplier: Supplier | null }) {
  const totals = itemTotals(form.items)
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2 mb-1">
        <div className="h-6 w-1 bg-[hsl(209,79%,27%)] rounded-full" />
        <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest">Retenciones que le haces</h4>
      </div>
      <PurchaseWithholdings value={form.held} onChange={(held) => setForm({ ...form, held })} settings={settings} supplier={supplier} subtotal={totals.subtotal} iva={totals.iva} total={totals.total} />
    </section>
  )
}

/** Vence, orden de la que salió y lo devuelto. */
function PurchaseNotes({ purchase }: { purchase: Purchase }) {
  const notes = [purchase.dueDate && `Vence ${formatDay(purchase.dueDate)}`, purchase.order && `Orden OC-${purchase.order.number}`, Number(purchase.credited) > 0 && `Devuelto o rebajado $${Number(purchase.credited).toFixed(2)}`].filter(Boolean)
  return notes.length ? <span className="block text-xs font-normal text-gray-600">{notes.join(" · ")}</span> : null
}

/** Lo que de verdad se le paga, si se le retuvo algo. */
const Payable = ({ purchase }: { purchase: Purchase }) => Number(purchase.withheld) > 0
  ? <span className="block text-xs font-normal text-gray-600">Le pagas ${(Number(purchase.total) - Number(purchase.withheld)).toFixed(2)}</span> : null

const CancelledBadge = () => <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded-full text-xs font-semibold">Anulada</span>

const canCancel = (p: Purchase) => p.status !== "CANCELLED" && !p.openingBalanceId
/** Compra a quien no factura: enlaza su documento soporte, o deja hacerlo. */
function SupportLink({ purchase, className = "" }: { purchase: Purchase; className?: string }) {
  const can = useCan()
  const hasDocuments = useHasModule("documents")
  if (!can("document.read") || !hasDocuments || purchase.status === "CANCELLED" || purchase.openingBalanceId) return null
  const doc = purchase.supportDocuments?.[0]
  if (!doc && !can("document.manage")) return null
  return (
    <Link href={doc ? `/documento-soporte?ver=${doc.id}` : `/documento-soporte?compra=${purchase.id}`} title={doc ? undefined : "Si el proveedor no está obligado a facturar"}
      className={`flex items-center gap-1 text-sm font-medium text-gray-700 hover:text-gray-900 ${className}`}>
      <FileText className="h-4 w-4 shrink-0" /> {doc ? `Soporte ${doc.number ? `${doc.prefix}-${doc.number}` : "en borrador"}` : "Documento soporte"}
    </Link>
  )
}
const isEditable = (p: Purchase) => p.status === "DRAFT" && !p.openingBalanceId && !p.returns?.length

// Componente de tarjeta para mobile
function PurchaseCard({ purchase, onEdit, onCancel, onReturn }: { purchase: Purchase; onEdit: (purchase: Purchase) => void; onCancel: (purchase: Purchase) => void; onReturn: (purchase: Purchase) => void }) {
  const can = useCan()
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">{purchase.supplierName}</h3>
          <p className="text-sm text-gray-500 mt-1">NIT: {purchase.supplierNit}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="max-w-[45vw] break-all text-right px-2 py-1 bg-blue-100 text-blue-800 rounded-xl text-xs font-medium">
            {purchase.invoiceNumber}
          </span>
          {purchase.status === "CANCELLED" && <CancelledBadge />}
        </div>
      </div>

      <div className="space-y-2">
        <div>
          <p className="text-xs text-gray-500">Productos</p>
          <div className="space-y-1 mt-1">
            {(purchase.items || purchase.details || []).slice(0, 3).map((item: any, idx: number) => (
              <p key={idx} className="text-sm text-gray-900">
                {item.productName || item.product?.name} x{item.quantity}
              </p>
            ))}
            {(purchase.items || purchase.details || []).length > 3 && (
              <p className="text-xs text-gray-500">
                +{(purchase.items || purchase.details || []).length - 3} más
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs text-gray-500">Total</p>
            <p className="font-semibold text-gray-900">${Number(purchase.total).toFixed(2)}<Payable purchase={purchase} /></p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Fecha</p>
            <p className="text-sm text-gray-900">
              {formatDay(purchase.date || purchase.createdAt)}
              <PurchaseNotes purchase={purchase} />
            </p>
          </div>
        </div>
      </div>

      <SupportLink purchase={purchase} className="py-1" />
      {canCancel(purchase) && <button onClick={() => onReturn(purchase)} className="flex items-center gap-1 text-sm font-medium text-gray-700"><Undo2 className="h-4 w-4" /> Devolución o rebaja</button>}
      {can("purchase.manage") && canCancel(purchase) && <div className="pt-2 border-t flex gap-2">
        {isEditable(purchase) && <button
          onClick={() => onEdit(purchase)}
          className="w-full flex items-center justify-center gap-2 p-2 hover:bg-gray-100 rounded-lg transition-colors text-blue-600 border border-blue-200"
        >
          <Edit2 className="h-4 w-4" />
          <span className="text-sm font-medium">Editar</span>
        </button>}
        <button
          onClick={() => onCancel(purchase)}
          className="w-full flex items-center justify-center gap-2 p-2 hover:bg-red-50 rounded-lg transition-colors text-red-600 border border-red-200"
        >
          <Ban className="h-4 w-4" />
          <span className="text-sm font-medium">Anular</span>
        </button>
      </div>}
    </div>
  )
}

// ─── Formulario de proveedor compartido ───────────────────────────────────────
function SupplierSearch({
  searchTerm,
  setSearchTerm,
  selectedSupplier,
  filteredSuppliers,
  showDropdown,
  setShowDropdown,
  dropdownRef,
  onSelect,
  onClear,
}: {
  searchTerm: string
  setSearchTerm: (v: string) => void
  selectedSupplier: Supplier | null
  filteredSuppliers: Supplier[]
  showDropdown: boolean
  setShowDropdown: (v: boolean) => void
  dropdownRef: React.RefObject<HTMLDivElement>
  onSelect: (s: Supplier) => void
  onClear: () => void
}) {
  return (
    <div className="relative space-y-2" ref={dropdownRef}>
      <label className="block text-sm font-semibold text-[hsl(228,5%,25%)]">Proveedor</label>
      <div className="relative">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
          <User className="h-4 w-4" />
        </div>
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onFocus={() => searchTerm && setShowDropdown(filteredSuppliers.length > 0)}
          className="w-full bg-white border border-gray-200 rounded-xl pl-10 pr-10 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] focus:border-transparent transition-all outline-none"
          placeholder="Buscar proveedor por nombre o NIT..."
          required
        />
        {selectedSupplier && (
          <button
            type="button"
            onClick={onClear}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500 transition-colors p-1"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {showDropdown && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="absolute z-50 w-full mt-1 bg-white border border-gray-100 rounded-xl shadow-2xl max-h-60 overflow-y-auto"
        >
          {filteredSuppliers.map((supplier) => (
            <button
              key={supplier.id}
              type="button"
              onClick={() => onSelect(supplier)}
              className="w-full px-4 py-3 text-left hover:bg-[hsl(209,79%,27%,0.05)] transition-colors border-b border-gray-50 last:border-b-0"
            >
              <div className="font-semibold text-[hsl(228,5%,15%)] text-sm">{supplier.name}</div>
              <div className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                <Hash className="h-3 w-3" /> {supplier.nit}
              </div>
            </button>
          ))}
        </motion.div>
      )}

      {selectedSupplier && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="p-4 bg-[hsl(209,79%,27%,0.03)] border border-[hsl(209,79%,27%,0.1)] rounded-xl space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="flex items-center gap-2 text-gray-600">
              <Hash className="h-3.5 w-3.5 text-[hsl(209,79%,27%)]" />
              <span><span className="font-semibold text-gray-900">NIT:</span> {selectedSupplier.nit}</span>
            </div>
            <div className="flex items-center gap-2 text-gray-600">
              <Phone className="h-3.5 w-3.5 text-[hsl(209,79%,27%)]" />
              <span><span className="font-semibold text-gray-900">Tel:</span> {selectedSupplier.phone}</span>
            </div>
            <div className="flex items-center gap-2 text-gray-600">
              <Mail className="h-3.5 w-3.5 text-[hsl(209,79%,27%)]" />
              <span><span className="font-semibold text-gray-900">Email:</span> {selectedSupplier.email}</span>
            </div>
            <div className="flex items-start gap-2 text-gray-600 sm:col-span-2">
              <MapPin className="h-3.5 w-3.5 text-[hsl(209,79%,27%)] mt-0.5 shink-0" />
              <span><span className="font-semibold text-gray-900">Dirección:</span> {selectedSupplier.address}</span>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  )
}

// ─── Sección de productos compartida ─────────────────────────────────────────
function ProductsSection({
  products,
  form,
  setForm,
  onAddItem,
  onRemoveItem,
  onProductSelect,
}: {
  products: Product[]
  form: CreateModalState
  setForm: (f: CreateModalState) => void
  onAddItem: () => void
  onRemoveItem: (i: number) => void
  onProductSelect: (id: string) => void
}) {
  const totals = itemTotals(form.items)
  const change = (i: number, patch: Partial<PurchaseItem>) => setForm({ ...form, items: form.items.map((item, idx) => (idx === i ? { ...item, ...patch } : item)) })
  const nameCell = (item: PurchaseItem, i: number) => item.receivedLine === undefined ? item.productName : (
    <>
      <span className="block text-xs font-normal text-gray-600 mb-1">{item.description}</span>
      <select aria-label={`Producto para ${item.description}`} value={item.productId} onChange={(e) => change(i, { productId: e.target.value })} className={`w-full min-w-0 bg-white border rounded-lg px-2 py-2 text-sm ${item.productId ? "border-gray-200" : "border-amber-400 bg-amber-50"}`}>
        <option value="">Elige el producto</option>
        {products.filter((p) => p.type !== "SERVICE").map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
      </select>
    </>
  )
  const numberCell = (item: PurchaseItem, i: number, key: "quantity" | "cost", width: string) => (
    <input type="number" inputMode="decimal" min="0" step="any" aria-label={`${key === "cost" ? "Costo" : "Cantidad"} de ${item.productName || item.description}`} value={item[key]} onChange={(e) => change(i, { [key]: e.target.value })}
      className={`${width} bg-white border border-gray-200 rounded-lg px-2 py-2 text-sm text-gray-900 text-right`} />
  )
  return (
    <div className="space-y-4">
      <div className="border border-gray-100 rounded-2xl p-4 sm:p-5 bg-gray-50/50 space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <Box className="h-4 w-4 text-[hsl(209,79%,27%)]" />
          <h3 className="font-bold text-sm text-[hsl(228,5%,20%)] uppercase tracking-wider">Productos de la Compra</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-gray-500 mb-1.5 ml-1">Seleccionar Producto</label>
            <div className="relative">
              <select
                value={form.selectedProduct}
                onChange={(e) => onProductSelect(e.target.value)}
                className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none appearance-none transition-all"
              >
                <option value="">Buscar producto...</option>
                {products.filter((p) => p.type !== "SERVICE").map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                <ChevronRight className="h-4 w-4 rotate-90" />
              </div>
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-gray-500 mb-1.5 ml-1">Cantidad</label>
            <input
              type="number"
              min="0" step="any"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
              className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-gray-500 mb-1.5 ml-1">Costo Unit. (sin impuesto)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.selectedProductCost}
                onChange={(e) => setForm({ ...form, selectedProductCost: Number(e.target.value) })}
                className="w-full bg-white border border-gray-200 rounded-xl pl-8 pr-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="purchase-tax" className="block text-xs font-semibold text-gray-500 mb-1.5 ml-1">Impuesto</label>
            <TaxSelect
              id="purchase-tax"
              value={form.selectedTax}
              onChange={(selectedTax) => setForm({ ...form, selectedTax })}
              className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all"
            />
          </div>
        </div>

        <Button
          type="button"
          onClick={onAddItem}
          className="w-full h-12 bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,35%)] text-white font-semibold rounded-xl transition-all shadow-md active:scale-[0.98]"
        >
          <Plus className="h-5 w-5 mr-2" />
          Agregar a la lista
        </Button>
      </div>

      {/* Lista de Items */}
      <AnimatePresence mode="popLayout">
        {form.items.length > 0 && (
          <div className="space-y-3 mt-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Items Agregados ({form.items.length})</span>
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block border border-gray-100 rounded-2xl overflow-hidden shadow-sm bg-white">
              <table className="w-full text-sm">
                <thead className="bg-gray-50/50">
                  <tr className="text-gray-500 border-b border-gray-100">
                    <th className="px-5 py-4 text-left font-bold text-[11px] uppercase tracking-wider">Producto</th>
                    <th className="px-5 py-4 text-center font-bold text-[11px] uppercase tracking-wider">Cant.</th>
                    <th className="px-5 py-4 text-center font-bold text-[11px] uppercase tracking-wider">Costo</th>
                    <th className="px-5 py-4 text-center font-bold text-[11px] uppercase tracking-wider">Impuesto</th>
                    <th className="px-5 py-4 text-end font-bold text-[11px] uppercase tracking-wider">Subtotal</th>
                    <th className="px-5 py-4 text-center w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {form.items.map((item, idx) => (
                    <motion.tr
                      key={idx}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 10 }}
                      className="group transition-colors hover:bg-[hsl(209,79%,27%,0.02)]"
                    >
                      <td className="px-5 py-4 font-medium text-gray-800">{nameCell(item, idx)}</td>
                      <td className="px-2 py-4 text-center text-gray-600">{numberCell(item, idx, "quantity", "w-20")}</td>
                      <td className="px-2 py-4 text-center text-gray-600">{numberCell(item, idx, "cost", "w-28")}</td>
                      <td className="px-5 py-4 text-center text-gray-600">{taxLabel(item)}</td>
                      <td className="px-5 py-4 text-end font-bold text-[hsl(209,79%,20%)]">
                        ${(Number(item.quantity) * Number(item.cost)).toFixed(2)}
                      </td>
                      <td className="px-5 py-4 text-center">
                        <button
                          type="button"
                          onClick={() => onRemoveItem(idx)}
                          className="bg-red-50 text-red-500 hover:bg-red-500 hover:text-white h-8 w-8 rounded-lg flex items-center justify-center transition-all opacity-0 group-hover:opacity-100 focus:opacity-100"
                          aria-label={`Quitar ${item.productName || item.description}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden space-y-3">
              {form.items.map((item, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm relative overflow-hidden group"
                >
                  <div className="flex justify-between items-start pr-8">
                    <div className="space-y-1">
                      <div className="font-bold text-gray-900 leading-tight">{nameCell(item, idx)}</div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <span>Cant: {numberCell(item, idx, "quantity", "w-16")}</span>
                        <span>Costo: {numberCell(item, idx, "cost", "w-24")}</span>
                        <span className="font-semibold text-gray-700">{taxLabel(item)}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-gray-400 font-bold uppercase tracking-tighter">Subtotal</p>
                      <p className="font-black text-[hsl(209,79%,27%)] text-base">${(Number(item.quantity) * Number(item.cost)).toFixed(2)}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveItem(idx)}
                    className="absolute right-3 top-3 bg-red-50 text-red-500 h-8 w-8 rounded-xl flex items-center justify-center active:scale-95"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </motion.div>
              ))}
            </div>

            {/* Total Footer */}
            <div className="pt-2 flex justify-end">
              <div className="w-full sm:w-72 space-y-1 bg-[hsl(209,79%,27%,0.05)] px-5 py-3 rounded-2xl border border-[hsl(209,79%,27%,0.1)] text-sm text-gray-600">
                <div className="flex justify-between"><span>Subtotal</span><span>${totals.subtotal.toFixed(2)}</span></div>
                {taxRows(totals).map(([label, value]) => <div key={label} className="flex justify-between"><span>{label}</span><span>${value.toFixed(2)}</span></div>)}
                <div className="flex justify-between items-baseline font-black text-[hsl(209,79%,27%)]"><span>Total compra</span><span className="text-xl">${totals.total.toFixed(2)}</span></div>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Modal Crear ──────────────────────────────────────────────────────────────
function CreatePurchaseModal({ isOpen, start, onClose, onPurchaseCreated }: {
  isOpen: boolean
  start: Start | null
  onClose: () => void
  onPurchaseCreated: () => void
}) {
  const [products, setProducts] = useState<Product[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [filteredSuppliers, setFilteredSuppliers] = useState<Supplier[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  const [settings, setSettings] = useState<WithholdingSettings>(NO_SETTINGS)
  const [form, setForm] = useState<CreateModalState>({
    supplierId: "",
    supplierName: "",
    supplierNit: "",
    invoiceNumber: "",
    date: today(),
    dueDate: "",
    held: {},
    items: [],
    selectedProduct: "",
    selectedProductCost: 0,
    selectedTax: DEFAULT_TAX_CODE,
    quantity: 1,
  })
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api"

  useEffect(() => {
    if (!isOpen) return
    const token = sessionStorage.getItem("token")
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    apiJson("withholdings/settings").then((r) => setSettings(r.data)).catch(() => toast.error("No se pudieron cargar las retenciones sugeridas"))
    fetch(`${apiBase}products`, { headers }).then(r => r.ok && r.json()).then(d => d && setProducts(d)).catch(console.error)
    fetch(`${apiBase}suppliers`, { headers }).then(r => r.ok && r.json()).then(d => d && setSuppliers(d.filter((s: Supplier) => s.active))).catch(console.error)
  }, [isOpen, apiBase])

  useEffect(() => {
    // Ya elegido: no se vuelve a abrir la lista encima del formulario.
    if (!searchTerm.trim() || searchTerm === (selectedSupplier?.name ?? form.supplierName)) { setFilteredSuppliers([]); setShowDropdown(false); return }
    const filtered = suppliers.filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()) || s.nit.includes(searchTerm))
    setFilteredSuppliers(filtered)
    setShowDropdown(filtered.length > 0)
  }, [searchTerm, suppliers, selectedSupplier, form.supplierName])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setShowDropdown(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Desde una orden o una factura recibida: todo llega lleno.
  useEffect(() => {
    if (!isOpen || !start) return
    const { orderId, receivedInvoiceId, notes, total, ...values } = start
    setForm((f) => ({ ...f, ...values }))
    setSearchTerm(start.supplierName)
  }, [isOpen, start])
  useEffect(() => {
    const found = start && suppliers.find((s) => s.id === start.supplierId)
    if (found) setSelectedSupplier(found)
  }, [start, suppliers])

  // Al editar, el proveedor llega escrito: se busca por su documento.
  const supplier = selectedSupplier ?? suppliers.find((s) => Boolean(form.supplierNit) && s.nit === form.supplierNit) ?? null

  const handleSelectSupplier = (supplier: Supplier) => {
    setSelectedSupplier(supplier)
    setSearchTerm(supplier.name)
    setShowDropdown(false)
    setForm({ ...form, supplierId: supplier.id, supplierName: supplier.name, supplierNit: supplier.nit })
  }

  const handleClearSelection = () => {
    setSelectedSupplier(null)
    setSearchTerm('')
    setForm({ ...form, supplierId: '', supplierName: '', supplierNit: '' })
  }

  const handleAddItem = () => {
    if (!form.selectedProduct) { toast.error("Selecciona un producto"); return }
    if (form.quantity <= 0) { toast.error("La cantidad debe ser mayor a 0"); return }
    const product = products.find(p => p.id === form.selectedProduct)
    if (!product) return
    setForm({ ...form, items: [...form.items, { productId: form.selectedProduct, productName: product.name, quantity: form.quantity, cost: form.selectedProductCost, ...readTax(form.selectedTax) }], selectedProduct: "", selectedProductCost: 0, selectedTax: DEFAULT_TAX_CODE, quantity: 1 })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.supplierId || !form.supplierName || !form.supplierNit || !form.invoiceNumber) { toast.error("Completa todos los campos del proveedor"); return }
    if (form.items.length === 0) { toast.error("Agrega al menos un producto"); return }
    if (form.items.some((i) => !i.productId)) { toast.error("Elige el producto de cada renglón, o quita los que no compraste"); return }
    setLoading(true)
    try {
      const token = sessionStorage.getItem("token")
      const res = await fetch(`${apiBase}purchases`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ supplierId: form.supplierId, supplierName: form.supplierName, supplierNit: form.supplierNit, invoiceNumber: form.invoiceNumber, items: form.items, date: form.date, dueDate: form.dueDate || null, orderId: start?.orderId, receivedInvoiceId: start?.receivedInvoiceId, ...heldFor(form, settings, supplier) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "Error al crear compra")
      toast.success("Compra creada exitosamente")
      onPurchaseCreated()
      onClose()
      setForm({ supplierId: "", supplierName: "", supplierNit: "", invoiceNumber: "", date: today(), dueDate: "", held: {}, items: [], selectedProduct: "", selectedProductCost: 0, selectedTax: DEFAULT_TAX_CODE, quantity: 1 })
      setSelectedSupplier(null)
      setSearchTerm('')
    } catch (err: any) {
      toast.error(err.message || "Error al crear compra")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-3xl max-h-[94dvh] overflow-hidden rounded-3xl p-0 border-none shadow-2xl flex flex-col">
        {/* Header con gradiente sutil */}
        <div className="px-6 py-5 bg-[hsl(209,79%,27%,0.02)] border-b border-gray-100 flex items-center justify-between">
          <div>
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,27%)]">Nueva Compra</DialogTitle>
            <p className="text-[11px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">Registro de inventario</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-8 scrollbar-hide">
          <form id="create-purchase-form" onSubmit={handleSubmit} className="space-y-8">
            {start?.notes.map((note) => <p key={note} className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">{note}</p>)}
            {/* Sección 1: Datos del Proveedor y Factura */}
            <section className="space-y-6">
              <div className="flex items-center gap-2 mb-1">
                <div className="h-6 w-1 bg-[hsl(209,79%,27%)] rounded-full" />
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest">Información General</h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <SupplierSearch
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  selectedSupplier={selectedSupplier}
                  filteredSuppliers={filteredSuppliers}
                  showDropdown={showDropdown}
                  setShowDropdown={setShowDropdown}
                  dropdownRef={dropdownRef}
                  onSelect={handleSelectSupplier}
                  onClear={handleClearSelection}
                />

                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-[hsl(228,5%,25%)]">Número de Factura</label>
                  <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                      <FileText className="h-4 w-4" />
                    </div>
                    <input
                      type="text"
                      value={form.invoiceNumber}
                      onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                      className="w-full bg-white border border-gray-200 rounded-xl pl-10 pr-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all"
                      placeholder="Ej: F-10234"
                      required
                    />
                  </div>
                  <label htmlFor="purchase-date" className="block pt-2 text-sm font-semibold text-[hsl(228,5%,25%)]">Fecha de la factura</label>
                  <input id="purchase-date" type="date" required max={today()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all" />
                  <label htmlFor="purchase-due" className="block pt-2 text-sm font-semibold text-[hsl(228,5%,25%)]">Se vence el (opcional)</label>
                  <input id="purchase-due" type="date" min={form.date} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all" />
                </div>
              </div>
            </section>

            {/* Sección 2: Productos */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 mb-1">
                <div className="h-6 w-1 bg-[hsl(209,79%,27%)] rounded-full" />
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest">Detalle de Productos</h4>
              </div>

              <ProductsSection
                products={products}
                form={form}
                setForm={setForm}
                onAddItem={handleAddItem}
                onRemoveItem={(i) => setForm({ ...form, items: form.items.filter((_, idx) => idx !== i) })}
                onProductSelect={(id) => {
                  const product = products.find(p => p.id === id)
                  setForm({ ...form, selectedProduct: id, selectedProductCost: product?.cost ?? 0, selectedTax: purchaseTax(product) })
                }}
              />
            </section>

            {start?.total !== undefined && Math.abs(start.total - itemTotals(form.items).total) >= 0.01 && (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">La factura que subiste dice ${start.total.toFixed(2)} y aquí suma ${itemTotals(form.items).total.toFixed(2)}. Revisa si trae un descuento general u otro impuesto.</p>
            )}

            <WithholdingSection form={form} setForm={setForm} settings={settings} supplier={supplier} />
          </form>
        </div>

        {/* Footer sticky con botones premium */}
        <div className="px-6 py-4 bg-gray-50/80 backdrop-blur-md border-t border-gray-100 flex flex-col-reverse sm:flex-row justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="w-full sm:w-auto h-12 text-gray-500 hover:text-gray-700 hover:bg-gray-100 font-semibold rounded-2xl"
          >
            Cancelar
          </Button>
          <Button
            form="create-purchase-form"
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto h-12 bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,15%)] text-white font-bold rounded-2xl px-8 shadow-lg shadow-[hsl(209,79%,27%,0.2)] transition-all active:scale-95"
          >
            {loading ? (
              <div className="flex items-center gap-2">
                <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Procesando...</span>
              </div>
            ) : "Guardar Compra"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Modal Editar ─────────────────────────────────────────────────────────────
function EditPurchaseModal({ isOpen, purchase, onClose, onPurchaseUpdated }: {
  isOpen: boolean
  purchase: Purchase | null
  onClose: () => void
  onPurchaseUpdated: () => void
}) {
  const [products, setProducts] = useState<Product[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [filteredSuppliers, setFilteredSuppliers] = useState<Supplier[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)
  const [settings, setSettings] = useState<WithholdingSettings>(NO_SETTINGS)
  const [form, setForm] = useState<CreateModalState>({
    supplierId: "", supplierName: "", supplierNit: "", invoiceNumber: "", date: "", dueDate: "", held: {},
    items: [], selectedProduct: "", selectedProductCost: 0, selectedTax: DEFAULT_TAX_CODE, quantity: 1,
  })
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api"

  useEffect(() => {
    if (isOpen && purchase) {
      setForm({
        supplierId: "",
        supplierName: purchase.supplierName,
        supplierNit: purchase.supplierNit,
        invoiceNumber: purchase.invoiceNumber,
        date: toDay(purchase.date || purchase.createdAt),
        dueDate: purchase.dueDate ? toDay(purchase.dueDate) : "",
        held: { retefuente: String(purchase.retefuente ?? 0), reteica: String(purchase.reteica ?? 0), reteiva: String(purchase.reteiva ?? 0) },
        items: purchase.items || purchase.details?.map((d: PurchaseDetail) => ({
          productId: d.productId,
          productName: d.product?.name || '',
          quantity: Number(d.quantity),
          cost: Number(d.cost),
          ...savedTax(d),
        })) || [],
        selectedProduct: "", selectedProductCost: 0, selectedTax: DEFAULT_TAX_CODE, quantity: 1,
      })
      setSearchTerm(purchase.supplierName)
    }
  }, [isOpen, purchase])

  useEffect(() => {
    if (!isOpen) return
    const token = sessionStorage.getItem("token")
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    apiJson("withholdings/settings").then((r) => setSettings(r.data)).catch(() => toast.error("No se pudieron cargar las retenciones sugeridas"))
    fetch(`${apiBase}products`, { headers }).then(r => r.ok && r.json()).then(d => d && setProducts(d)).catch(console.error)
    fetch(`${apiBase}suppliers`, { headers }).then(r => r.ok && r.json()).then(d => d && setSuppliers(d.filter((s: Supplier) => s.active))).catch(console.error)
  }, [isOpen, apiBase])

  useEffect(() => {
    // Ya elegido: no se vuelve a abrir la lista encima del formulario.
    if (!searchTerm.trim() || searchTerm === (selectedSupplier?.name ?? form.supplierName)) { setFilteredSuppliers([]); setShowDropdown(false); return }
    const filtered = suppliers.filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()) || s.nit.includes(searchTerm))
    setFilteredSuppliers(filtered)
    setShowDropdown(filtered.length > 0)
  }, [searchTerm, suppliers, selectedSupplier, form.supplierName])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setShowDropdown(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Al editar, el proveedor llega escrito: se busca por su documento.
  const supplier = selectedSupplier ?? suppliers.find((s) => Boolean(form.supplierNit) && s.nit === form.supplierNit) ?? null

  const handleSelectSupplier = (supplier: Supplier) => {
    setSelectedSupplier(supplier)
    setSearchTerm(supplier.name)
    setShowDropdown(false)
    setForm({ ...form, supplierId: supplier.id, supplierName: supplier.name, supplierNit: supplier.nit })
  }

  const handleClearSelection = () => {
    setSelectedSupplier(null)
    setSearchTerm('')
    setForm({ ...form, supplierId: '', supplierName: '', supplierNit: '' })
  }

  const handleAddItem = () => {
    if (!form.selectedProduct) { toast.error("Selecciona un producto"); return }
    if (form.quantity <= 0) { toast.error("La cantidad debe ser mayor a 0"); return }
    const product = products.find(p => p.id === form.selectedProduct)
    if (!product) return
    setForm({ ...form, items: [...form.items, { productId: form.selectedProduct, productName: product.name, quantity: form.quantity, cost: form.selectedProductCost, ...readTax(form.selectedTax) }], selectedProduct: "", selectedProductCost: 0, selectedTax: DEFAULT_TAX_CODE, quantity: 1 })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!purchase) return
    if (!form.supplierName || !form.supplierNit || !form.invoiceNumber) { toast.error("Completa todos los campos del proveedor"); return }
    if (form.items.length === 0) { toast.error("Agrega al menos un producto"); return }
    if (form.items.some((i) => !i.productId)) { toast.error("Elige el producto de cada renglón, o quita los que no compraste"); return }
    setLoading(true)
    try {
      const token = sessionStorage.getItem("token")
      const res = await fetch(`${apiBase}purchases/${purchase.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ supplierId: form.supplierId || undefined, supplierName: form.supplierName, supplierNit: form.supplierNit, invoiceNumber: form.invoiceNumber, items: form.items, date: form.date, dueDate: form.dueDate || null, ...heldFor(form, settings, supplier) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || "Error al actualizar compra")
      toast.success("Compra actualizada con éxito")
      onPurchaseUpdated()
      onClose()
    } catch (err: any) {
      toast.error(err.message || "Error al actualizar compra")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-white w-[calc(100%-1.5rem)] sm:max-w-3xl max-h-[94dvh] overflow-hidden rounded-3xl p-0 border-none shadow-2xl flex flex-col">
        {/* Header con estilo diferenciado para Edición */}
        <div className="px-6 py-5 bg-[hsl(209,79%,27%,0.05)] border-b border-gray-100 flex items-center justify-between">
          <div>
            <DialogTitle className="text-xl font-black text-[hsl(209,79%,20%)]">Editar Compra</DialogTitle>
            <p className="text-[11px] text-[hsl(209,79%,40%)] font-bold uppercase tracking-widest mt-0.5">ID: {purchase?.id}</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-8 scrollbar-hide">
          <form id="edit-purchase-form" onSubmit={handleSubmit} className="space-y-8">
            <section className="space-y-6">
              <div className="flex items-center gap-2 mb-1">
                <div className="h-6 w-1 bg-[hsl(209,79%,27%)] rounded-full" />
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest">Información General</h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <SupplierSearch
                  searchTerm={searchTerm}
                  setSearchTerm={setSearchTerm}
                  selectedSupplier={selectedSupplier}
                  filteredSuppliers={filteredSuppliers}
                  showDropdown={showDropdown}
                  setShowDropdown={setShowDropdown}
                  dropdownRef={dropdownRef}
                  onSelect={handleSelectSupplier}
                  onClear={handleClearSelection}
                />

                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-[hsl(228,5%,25%)]">Número de Factura</label>
                  <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                      <FileText className="h-4 w-4" />
                    </div>
                    <input
                      type="text"
                      value={form.invoiceNumber}
                      onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                      className="w-full bg-white border border-gray-200 rounded-xl pl-10 pr-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all"
                      required
                    />
                  </div>
                  <label htmlFor="purchase-date-edit" className="block pt-2 text-sm font-semibold text-[hsl(228,5%,25%)]">Fecha de la factura</label>
                  <input id="purchase-date-edit" type="date" required max={today()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all" />
                  <label htmlFor="purchase-due-edit" className="block pt-2 text-sm font-semibold text-[hsl(228,5%,25%)]">Se vence el (opcional)</label>
                  <input id="purchase-due-edit" type="date" min={form.date} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[hsl(209,79%,27%)] outline-none transition-all" />
                </div>
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center gap-2 mb-1">
                <div className="h-6 w-1 bg-[hsl(209,79%,27%)] rounded-full" />
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest">Detalle de Productos</h4>
              </div>

              <ProductsSection
                products={products}
                form={form}
                setForm={setForm}
                onAddItem={handleAddItem}
                onRemoveItem={(i) => setForm({ ...form, items: form.items.filter((_, idx) => idx !== i) })}
                onProductSelect={(id) => {
                  const product = products.find(p => p.id === id)
                  setForm({ ...form, selectedProduct: id, selectedProductCost: product?.cost ?? 0, selectedTax: purchaseTax(product) })
                }}
              />
            </section>

            <WithholdingSection form={form} setForm={setForm} settings={settings} supplier={supplier} />
          </form>
        </div>

        <div className="px-6 py-4 bg-gray-50/80 backdrop-blur-md border-t border-gray-100 flex flex-col-reverse sm:flex-row justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose} className="h-12 text-gray-500 hover:bg-gray-100 font-semibold rounded-2xl px-6">
            Cancelar
          </Button>
          <Button
            form="edit-purchase-form"
            type="submit"
            disabled={loading}
            className="h-12 bg-[hsl(209,79%,27%)] hover:bg-[hsl(209,79%,15%)] text-white font-bold rounded-2xl px-8 shadow-lg transition-all active:scale-95"
          >
            {loading ? "Actualizando..." : "Guardar Cambios"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function ComprasPage() {
  const can = useCan()
  const router = useRouter()
  const [start, setStart] = useState<Start | null>(null)
  const [startError, setStartError] = useState("")
  const [returning, setReturning] = useState<number | null>(null)
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://plasticoslc.com/api"

  const aiPrediccion = useAiEvent("compras_prediccion_compras", DEFAULT_PROMPT_PREDICCION_COMPRAS)
  const aiPrecios = useAiEvent("compras_analisis_precios", DEFAULT_PROMPT_ANALISIS_PRECIOS)
  const aiProveedor = useAiEvent("compras_recomendacion_proveedor", DEFAULT_PROMPT_RECOMENDACION_PROVEEDOR)
  const [comprasAiResult, setComprasAiResult] = useState<string | null>(null)

  const normalizeText = (text: string) =>
    text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

  const fetchPurchases = async () => {
    setLoading(true)
    try {
      const token = sessionStorage.getItem("token")
      const res = await fetch(`${apiBase}purchases?limit=1000`, {
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      })
      if (res.ok) {
        const data = await res.json()
        const purchasesData = Array.isArray(data) ? data : data.data || []
        setPurchases(purchasesData.map((purchase: any) => ({
          ...purchase,
          items: (purchase.details || []).map((detail: PurchaseDetail) => ({
            productId: detail.productId,
            productName: detail.product?.name || '',
            quantity: Number(detail.quantity),
            cost: Number(detail.cost),
            ...savedTax(detail),
          })),
        })))
      }
    } catch (err) {
      toast.error("Error al cargar compras")
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = async (purchase: Purchase) => {
    if (!confirm(`¿Anular la compra ${purchase.invoiceNumber} de ${purchase.supplierName}? La mercancía sale del inventario y se anula su comprobante contable. Esta acción no se puede deshacer.`)) return
    try {
      await apiJson(`purchases/${purchase.id}/cancel`, { method: "PATCH" })
      toast.success("Compra anulada")
      fetchPurchases()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo anular la compra")
    }
  }

  // ?orden=3 llena la compra con lo que falta de esa orden; ?recibida=8, con esa factura electrónica.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const order = params.get("orden")
    const received = params.get("recibida")
    if (!order && !received) return
    let alive = true
    const load = order
      ? apiJson(`purchase-orders/${order}`).then((r) => { if (r.data.status !== "OPEN") throw new Error("Esa orden ya no está abierta"); return fromOrder(r.data) })
      : apiJson(`received-invoices/${received}/draft`, { method: "POST" }).then((r) => fromReceived(r.data))
    load.then((s) => { if (alive) { setStart(s); setIsModalOpen(true) } }).catch((e) => alive && setStartError(errorMessage(e)))
    return () => { alive = false }
  }, [])
  const closeCreate = () => {
    setIsModalOpen(false)
    if (start) { setStart(null); router.replace("/compras") }
  }

  useEffect(() => { fetchPurchases() }, [])
  useEffect(() => { setCurrentPage(1) }, [searchTerm])

  const filteredPurchases = purchases.filter((purchase) => {
    const s = normalizeText(searchTerm)
    return (
      normalizeText(purchase.supplierName).includes(s) ||
      normalizeText(purchase.supplierNit).includes(s) ||
      normalizeText(purchase.invoiceNumber).includes(s) ||
      (purchase.items || purchase.details || []).some((item: any) =>
        normalizeText(item.productName || item.product?.name || '').includes(s)
      )
    )
  })

  const buildPurchasesContext = () => {
    const bySupplier = new Map<string, { count: number; total: number }>()
    for (const p of purchases) {
      const cur = bySupplier.get(p.supplierName) || { count: 0, total: 0 }
      cur.count += 1
      cur.total += Number(p.total || 0)
      bySupplier.set(p.supplierName, cur)
    }
    const suppliersSummary = [...bySupplier.entries()]
      .map(([name, s]) => `${name}: ${s.count} compra(s), total ${s.total.toLocaleString("es-CO")}`)
      .join("; ")
    const recent = purchases
      .slice(0, 15)
      .map((p) => `${p.supplierName} - ${formatDay(p.date || p.createdAt)} - $${Number(p.total).toLocaleString("es-CO")}`)
      .join("; ")
    return `Proveedores (${bySupplier.size}): ${suppliersSummary}\nCompras recientes: ${recent}`
  }

  const totalPages = Math.ceil(filteredPurchases.length / itemsPerPage)
  const paginatedPurchases = filteredPurchases.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const getPageNumbers = () => {
    const pages: Array<number | string> = []
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else if (currentPage <= 3) {
      for (let i = 1; i <= 4; i++) pages.push(i)
      pages.push("ellipsis-end"); pages.push(totalPages)
    } else if (currentPage >= totalPages - 2) {
      pages.push(1); pages.push("ellipsis-start")
      for (let i = totalPages - 3; i <= totalPages; i++) pages.push(i)
    } else {
      pages.push(1); pages.push("ellipsis-start")
      pages.push(currentPage - 1); pages.push(currentPage); pages.push(currentPage + 1)
      pages.push("ellipsis-end"); pages.push(totalPages)
    }
    return pages
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <DashboardHeader />
      <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
            <h1 className="text-2xl sm:text-3xl font-bold">Compras</h1>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <Link href="/retenciones" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-gray-200 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50"><Percent className="h-4 w-4" /> Retenciones</Link>
            {can("purchase.manage") && <Button onClick={() => setIsModalOpen(true)} className="bg-blue-700 hover:bg-blue-800 text-white flex items-center gap-2 w-full sm:w-auto">
              <Plus className="h-5 w-5" />
              <span className="hidden sm:inline">Nueva Compra</span>
              <span className="sm:hidden">Nueva</span>
            </Button>}
            </div>
          </div>

          {startError && <div className="mb-6"><ErrorBox>{startError}</ErrorBox></div>}
          {(aiPrediccion.enabled || aiPrecios.enabled || aiProveedor.enabled) && (
            <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5 mb-6 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[hsl(209,79%,35%)]" />
                <p className="text-sm font-bold text-gray-900">Compras Inteligentes</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {aiPrediccion.enabled && (
                  <AiSuggestButton prompt={aiPrediccion.prompt} context={buildPurchasesContext()} onResult={setComprasAiResult} label="Predecir compras futuras" />
                )}
                {aiPrecios.enabled && (
                  <AiSuggestButton prompt={aiPrecios.prompt} context={buildPurchasesContext()} onResult={setComprasAiResult} label="Analizar precios históricos" />
                )}
                {aiProveedor.enabled && (
                  <AiSuggestButton prompt={aiProveedor.prompt} context={buildPurchasesContext()} onResult={setComprasAiResult} label="Recomendar mejor proveedor" />
                )}
              </div>
              {comprasAiResult && <AiResultPanel text={comprasAiResult} onClose={() => setComprasAiResult(null)} color="blue" />}
            </div>
          )}

          <div className="bg-white p-4 rounded-lg mb-6">
            <div className="relative rounded-lg w-full">
              <Search className="absolute left-3 top-3 h-5 w-5 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar por proveedor, NIT, factura o producto..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full shadow-lg bg-white pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none text-sm sm:text-base"
              />
            </div>
          </div>

          {loading ? (
            <div className="text-center py-12"><p className="text-gray-500">Cargando compras...</p></div>
          ) : purchases.length === 0 ? (
            <div className="text-center py-12"><p className="text-gray-500">No hay compras registradas</p></div>
          ) : filteredPurchases.length === 0 ? (
            <div className="text-center py-12"><p className="text-gray-500">No se encontraron compras que coincidan con la búsqueda</p></div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block bg-white rounded-lg shadow-xl overflow-hidden mb-6">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50 border-b">
                      <tr>
                        <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">Proveedor</th>
                        <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">Factura</th>
                        <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">Productos</th>
                        <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">Total</th>
                        <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">Fecha</th>
                        <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {paginatedPurchases.map((purchase) => (
                        <tr key={purchase.id} className="hover:bg-gray-50">
                          <td className="px-6 py-4">
                            <p className="font-medium text-gray-900">{purchase.supplierName}</p>
                            <p className="text-sm text-gray-500">{purchase.supplierNit}</p>
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-700">{purchase.invoiceNumber}</td>
                          <td className="px-6 py-4 text-sm text-gray-700">
                            <div className="space-y-1">
                              {(purchase.items || purchase.details || []).map((item: any, idx: number) => (
                                <p key={idx}>{item.productName || item.product?.name} x{item.quantity}</p>
                              ))}
                            </div>
                          </td>
                          <td className="px-6 py-4 font-medium text-gray-900">${Number(purchase.total).toFixed(2)}<Payable purchase={purchase} /></td>
                          <td className="px-6 py-4 text-sm text-gray-500">
                            {formatDay(purchase.date || purchase.createdAt)}
                            <PurchaseNotes purchase={purchase} />
                          </td>
                          <td className="px-6 py-4">
                            {purchase.status === "CANCELLED" && <CancelledBadge />}
                            <SupportLink purchase={purchase} className="mb-2 whitespace-nowrap" />
                            {canCancel(purchase) && <button onClick={() => setReturning(Number(purchase.id))} className="mb-2 flex items-center gap-1 text-sm font-medium text-gray-700 hover:text-gray-900 whitespace-nowrap"><Undo2 className="h-4 w-4" /> Devolución o rebaja</button>}
                            {can("purchase.manage") && canCancel(purchase) && <div className="flex items-center gap-4">
                              {isEditable(purchase) && <button onClick={() => { setSelectedPurchase(purchase); setIsEditModalOpen(true) }} className="text-blue-600 hover:text-blue-800 flex items-center gap-1 font-medium">
                                <Edit2 className="h-4 w-4" />Editar
                              </button>}
                              <button onClick={() => handleCancel(purchase)} className="text-red-600 hover:text-red-800 flex items-center gap-1 font-medium">
                                <Ban className="h-4 w-4" />Anular
                              </button>
                            </div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3 mb-6">
                {paginatedPurchases.map((purchase) => (
                  <PurchaseCard key={purchase.id} purchase={purchase} onCancel={handleCancel} onReturn={(p) => setReturning(Number(p.id))} onEdit={(p) => { setSelectedPurchase(p); setIsEditModalOpen(true) }} />
                ))}
              </div>

              {/* Paginación */}
              {filteredPurchases.length > 0 && (
                <div className="bg-white rounded-lg shadow-lg p-4">
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="text-sm text-gray-600 text-center sm:text-left">
                      Mostrando {(currentPage - 1) * itemsPerPage + 1} a {Math.min(currentPage * itemsPerPage, filteredPurchases.length)} de {filteredPurchases.length} compras
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setCurrentPage(currentPage - 1)} disabled={currentPage === 1} className="p-2 border rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <div className="flex items-center gap-1">
                        {getPageNumbers().map((pageNum) =>
                          typeof pageNum === "string" ? (
                            <span key={pageNum} className="px-2 py-2 text-gray-500">...</span>
                          ) : (
                            <button key={pageNum} onClick={() => setCurrentPage(pageNum)} className={`min-w-[40px] px-3 py-2 rounded-lg font-medium transition-colors ${currentPage === pageNum ? "bg-blue-600 text-white" : "hover:bg-gray-100 text-gray-700"}`}>
                              {pageNum}
                            </button>
                          )
                        )}
                      </div>
                      <button onClick={() => setCurrentPage(currentPage + 1)} disabled={currentPage === totalPages} className="p-2 border rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>
      <MobileBottomNav />
      <CreatePurchaseModal key={start ? "lleno" : "nuevo"} isOpen={isModalOpen} start={start} onClose={closeCreate} onPurchaseCreated={fetchPurchases} />
      <PurchaseReturnDialog purchaseId={returning} onClose={() => setReturning(null)} onChanged={fetchPurchases} />
      <EditPurchaseModal
        isOpen={isEditModalOpen}
        purchase={selectedPurchase}
        onClose={() => { setIsEditModalOpen(false); setSelectedPurchase(null) }}
        onPurchaseUpdated={fetchPurchases}
      />
    </div>
  )
}