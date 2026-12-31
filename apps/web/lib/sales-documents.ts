import type { SavedAiu, TaxKind } from "@/lib/tax"

export type DocType = "QUOTE" | "PROFORMA" | "DELIVERY_NOTE"
export type DocState = "OPEN" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "PARTIAL" | "DONE" | "CANCELLED"

export type DocRef = { id: number; type: DocType; code: string; status: string }
export type DocLine = {
  id: number; productId: string; name: string; description: string | null
  quantity: number; pending: number; price: string; discount: string; taxKind: TaxKind; taxPercent: number; tax: string; total: string
  product: { sku: string; type: string; allowsDecimals: boolean; stock: number; taxKind: TaxKind; taxPercent: number | null }
}
export type SalesDoc = {
  id: number; type: DocType; code: string; state: DocState; status: string; progress: "NONE" | "PARTIAL" | "DONE"
  date: string; validUntil: string | null
  customerId: string | null; customerName: string; customerNit: string; customerAddress: string; customerPhone: string; customerEmail: string
  paymentTermDays: number; note: string | null; sellerId: string | null; seller: string | null
  warehouseId: string | null; warehouse: string | null; deliveryAddress: string | null; carrier: string | null
  subtotal: string; discount: string; tax: string; total: string; aiu: SavedAiu | null
  cancelReason: string | null; emailedAt: string | null; emailedTo: string | null
  user: { name: string } | null; source: DocRef | null; children: DocRef[]; lines: DocLine[]
  invoices: { id: number; code: string; status: string }[]
}
export type DocOptions = {
  warehouses: { id: string; name: string; isDefault: boolean }[]
  sellers: { id: string; name: string }[]
  prefixes: string[]
}

export const DOC_INFO: Record<DocType, {
  path: string; name: string; plural: string; create: string; about: string; permission: string; empty: string
}> = {
  QUOTE: {
    path: "/cotizaciones", name: "Cotización", plural: "Cotizaciones", create: "Nueva cotización", permission: "salesDocument.manage",
    about: "Lo que le ofreces al cliente. No mueve inventario ni cartera.", empty: "Todavía no hay cotizaciones",
  },
  PROFORMA: {
    path: "/prefacturas", name: "Prefactura", plural: "Prefacturas", create: "Nueva prefactura", permission: "salesDocument.manage",
    about: "El cobro para que el cliente lo revise antes de facturar. No mueve inventario ni cartera.", empty: "Todavía no hay prefacturas",
  },
  DELIVERY_NOTE: {
    path: "/remisiones", name: "Remisión", plural: "Remisiones", create: "Nueva remisión", permission: "deliveryNote.manage",
    about: "La entrega de la mercancía. Sale del inventario al guardarla; la factura después no la vuelve a descontar.", empty: "Todavía no hay remisiones",
  },
}

export function stateLabel(type: DocType, state: DocState): string {
  if (state === "CANCELLED") return "Anulada"
  if (state === "REJECTED") return "Rechazada"
  if (state === "EXPIRED") return "Vencida"
  if (state === "ACCEPTED") return "Aceptada"
  if (state === "PARTIAL") return "Convertida en parte"
  if (type === "DELIVERY_NOTE") return state === "DONE" ? "Facturada" : "Por facturar"
  if (state === "DONE") return "Convertida"
  return type === "QUOTE" ? "Vigente" : "Pendiente"
}
export const STATE_STYLE: Record<DocState, string> = {
  OPEN: "bg-blue-50 text-blue-800", ACCEPTED: "bg-emerald-50 text-emerald-800", PARTIAL: "bg-amber-50 text-amber-800",
  DONE: "bg-emerald-50 text-emerald-800", EXPIRED: "bg-orange-50 text-orange-800", REJECTED: "bg-red-50 text-red-700", CANCELLED: "bg-gray-100 text-gray-600",
}

/** Los mismos plazos de la factura. */
export const PAYMENT_TERMS: [string, string][] = [
  ["0", "Contado"], ["5", "Crédito 5 días"], ["10", "Crédito 10 días"], ["15", "Crédito 15 días"],
  ["30", "Crédito 30 días"], ["60", "Crédito 60 días"], ["90", "Crédito 90 días"],
]
export const termLabel = (days: number) => PAYMENT_TERMS.find(([d]) => Number(d) === days)?.[1] ?? `${days} días`

export const pesos = (n: number | string) =>
  `${Number(n) < 0 ? "-" : ""}$${Math.abs(Number(n)).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const units = (n: number) => Number(n).toLocaleString("es-CO", { maximumFractionDigits: 2 })
