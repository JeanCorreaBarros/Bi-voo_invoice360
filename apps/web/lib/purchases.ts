import type { TaxKind } from "@/lib/tax"

/** Gastos, cuentas por pagar, órdenes de compra y facturas recibidas. */

export type Category = "SERVICES" | "FEES" | "RENT" | "UTILITIES" | "OTHER"
export const CATEGORIES: [Category, string][] = [["SERVICES", "Servicios"], ["FEES", "Honorarios"], ["RENT", "Arriendo"], ["UTILITIES", "Servicios públicos"], ["OTHER", "Otro gasto"]]

export const METHODS: [string, string][] = [["CASH", "Efectivo"], ["TRANSFER", "Transferencia"], ["CARD", "Tarjeta"], ["NEQUI", "Nequi"], ["DAVIPLATA", "Daviplata"], ["OTHER", "Otro"]]
export const methodLabel = (code: string) => METHODS.find(([m]) => m === code)?.[1] ?? code

export type Bank = { id: string; name: string }
export type Money = { method: string; bankAccountId: string; reference: string; date: string }

/** Impuestos de un renglón de gasto: el primero es el más común. */
export const EXPENSE_TAXES = ["NONE", "19%", "5%", "0%", "INC 8%", "INC 4%", "INC 16%"]
export const expenseTax = (t: { taxKind?: TaxKind | null; taxPercent?: number | null }) => (!t.taxKind || t.taxKind === "NONE" ? "NONE" : `${t.taxKind === "INC" ? "INC " : ""}${t.taxPercent ?? 0}%`)

export type ExpenseItem = { description: string; amount: number; taxKind: TaxKind; taxPercent: number | null; accountId: string | null; costCenterId: string | null }
export type Expense = {
  id: number; category: Category; categoryName: string; supplierName: string; supplierNit: string | null; invoiceNumber: string; status: string; note: string | null
  day: string; dueDay: string | null; subtotal: number; tax: number; total: number; withheld: number; credited: number; paid: number; balance: number
  retefuente: number; reteica: number; reteiva: number
  details: (Omit<ExpenseItem, "amount"> & { id: number; total: number })[]
  returns: { id: number; total: number }[]; recurringExpense: { id: number; name: string } | null
}
export type Recurring = {
  id: number; name: string; active: boolean; everyMonths: number; nextDay: string; endDay: string | null; isDue: boolean; isFinished: boolean
  supplier: { id: string; name: string; nit: string | null }
  data: { category: Category; note: string | null; creditDays: number; retefuente: number; reteica: number; reteiva: number; items: ExpenseItem[] }
}
export const EVERY: [string, string][] = [["1", "Cada mes"], ["2", "Cada dos meses"], ["3", "Cada tres meses"], ["6", "Cada seis meses"], ["12", "Cada año"]]

export type Payment = { id: string; kind: "PAYMENT" | "CREDIT" | "REFUND"; amount: number; method: string; reference: string | null; day: string; user: string | null; bankAccount: string | null }
export type Payable = {
  key: string; type: "PURCHASE" | "SUPPORT"; id: number; kind: "GOODS" | "EXPENSE" | "SUPPORT"; code: string; supplierName: string; supplierNit: string | null
  day: string; dueDay: string | null; daysLate: number; total: number; withheld: number; credited: number; paid: number; balance: number; payments: Payment[]
}
export const PAYABLE_KIND = { GOODS: "Compra", EXPENSE: "Gasto", SUPPORT: "Documento soporte" }

export type OrderLine = { id: number; productId: string; name: string; sku: string; quantity: number; cost: number; taxKind: TaxKind; taxPercent: number; tax: number; total: number; received: number; pending: number }
export type PurchaseOrder = {
  id: number; code: string; status: "OPEN" | "CLOSED" | "CANCELLED"; progress: "NONE" | "PARTIAL" | "DONE"; isLate: boolean; day: string; expectedDay: string | null; note: string | null
  supplierId: string | null; supplierName: string; supplierNit: string | null; supplier: { email: string | null } | null
  subtotal: number; tax: number; total: number; emailedAt: string | null; emailedTo: string | null; user: string | null
  lines: OrderLine[]; purchases: { id: number; invoiceNumber: string; date: string; total: number; status: string }[]
}

export type EventCode = "030" | "031" | "032" | "033"
export type ReceivedEvent = {
  id: number; code: EventCode; name: string; claim: string | null; status: "PENDING" | "ACCEPTED" | "REJECTED"; external: boolean; message: string | null; errors: string[]
  issuedAt: string | null; createdAt: string; hasXml: boolean; person: string | null; user: string | null
}
export type Received = {
  id: number; number: string; kind: string; supplierName: string; supplierNit: string; day: string; dueDay: string | null; isCredit: boolean; subtotal: number; tax: number; total: number
  validated: boolean; isTest: boolean; applies: boolean; needsConfirmation: boolean; next: EventCode[]; state: "NONE" | "ACKNOWLEDGED" | "RECEIVED" | "ACCEPTED" | "CLAIMED"
  lines: { line: number; description: string; quantity: number; total: number }[]; purchase: { id: number; kind: "GOODS" | "EXPENSE" } | null; events: ReceivedEvent[]
}
/** Lo que trae una factura recibida para llenar la compra o el gasto. */
export type ReceivedDraft = {
  id: number; supplierId: string; supplierName: string; supplierNit: string; supplierIsNew: boolean; invoiceNumber: string; day: string; dueDay: string | null; isCredit: boolean
  held: { retefuente?: number; reteica?: number; reteiva?: number } | null; total: number; difference: number; note: string | null
  lines: { line: number; description: string; quantity: number; cost: number; total: number; taxKind: TaxKind; taxPercent: number; productId: string | null }[]
}
/** Solo las retenciones que venían escritas en la factura: las demás se sugieren. */
export const writtenHeld = (held: ReceivedDraft["held"]) => Object.fromEntries(Object.entries(held ?? {}).map(([k, v]) => [k, String(v)])) as Partial<Record<"retefuente" | "reteica" | "reteiva", string>>
export const errorMessage = (err: unknown, fallback = "No se pudo completar") => (err instanceof Error ? err.message : fallback)
