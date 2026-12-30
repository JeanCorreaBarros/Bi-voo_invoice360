import type { DianDoc } from "@/components/dian-status"

export type Electronic = { ownSoftware: boolean; production: boolean }
export type LastDian = Pick<DianDoc, "id" | "number" | "status" | "message" | "errors">
export type Vendor = {
  id: string; name: string; nit: string | null; email: string | null; phone: string | null; address: string | null; documentType: string | null; personType: string | null
  taxResponsibility: string | null; city: string | null; department: string | null; municipalityCode: string | null; postalCode: string | null; country: string | null; missing?: string[]
}
export type SupportLine = { id: number; productId: string | null; description: string; quantity: number; price: number; total: number; taxKind: "IVA" | "NONE" | null; taxPercent: number | null; tax: number | null }
export type Adjustment = {
  id: number; reasonCode: string; reason: string; subtotal: number; tax: number; total: number; retefuente: number; reteica: number; reteiva: number
  status: string; createdAt: string; details: { detailId: number; total: number }[]; dianDocuments: LastDian[]
}
export type SupportDoc = {
  id: number; code: string | null; supplierId: string | null; supplierName: string; supplierNit: string | null; supplier: Vendor | null; missing: string[]; isOld: boolean
  purchase: { id: number; invoiceNumber: string; date: string } | null
  date: string; concept: string; note: string | null; isCredit: boolean; paymentMethod: string; dueDate: string | null; expenseAccountId: string | null; resolutionInfo: string | null
  subtotal: number; tax: number; total: number; retefuente: number; reteica: number; reteiva: number; withheld: number
  status: string; dianStatus: string; cuds: string | null; adjusted: number; isVoided: boolean
  details: SupportLine[]; adjustments: Adjustment[]; dianDocuments: LastDian[]; user: { name: string } | null; createdAt: string
}

export const PAYMENT_METHODS: Record<string, string> = { 10: "Efectivo", 47: "Transferencia", 42: "Consignación bancaria", 20: "Cheque", 49: "Tarjeta débito", 48: "Tarjeta crédito" }
export const REASONS: [string, string][] = [["1", "Devolución de una parte"], ["2", "Anulación del documento"], ["3", "Rebaja o descuento"], ["4", "Ajuste de precio"], ["5", "Otro motivo"]]

export type SupportState = "DRAFT" | "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED" | "VOIDED"
export const stateOf = (d: SupportDoc): SupportState =>
  d.status === "CANCELLED" ? "CANCELLED" : d.isVoided ? "VOIDED" : d.dianStatus === "NOT_SENT" ? "DRAFT" : d.dianStatus as SupportState
export const STATES: Record<SupportState, [string, string]> = {
  DRAFT: ["Sin enviar", "bg-gray-100 text-gray-700"], PENDING: ["Sin respuesta", "bg-amber-100 text-amber-800"], ACCEPTED: ["Aceptado", "bg-emerald-100 text-emerald-800"],
  REJECTED: ["Rechazado", "bg-red-100 text-red-700"], CANCELLED: ["Anulado", "bg-red-100 text-red-700"], VOIDED: ["Anulado con nota", "bg-red-100 text-red-700"],
}

/** Lo mismo que calcula la API. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
