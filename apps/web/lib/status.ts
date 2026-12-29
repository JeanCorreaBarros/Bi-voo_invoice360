const LABELS: Record<string, string> = {
  DRAFT: "Borrador", SENT: "Enviada", PENDING: "Pendiente", PARTIAL: "Pago parcial",
  PAID: "Pagada", CANCELLED: "Anulada", OVERDUE: "Vencida",
}
export const invoiceStatusLabel = (status: string) => LABELS[status] ?? status
/** Una compra guardada ya movió el inventario: solo está registrada o anulada. */
export const purchaseStatusLabel = (status: string) => (status === "CANCELLED" ? "Anulada" : "Registrada")
