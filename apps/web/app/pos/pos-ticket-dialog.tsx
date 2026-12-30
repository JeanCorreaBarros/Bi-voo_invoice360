"use client"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { CheckCircle2, Printer, Plus } from "lucide-react"
import { DianStatus } from "@/components/dian-status"
import type { PosCompanyInfo, PosTicket, SaleResult } from "./pos-types"
import { money } from "./pos-types"
import { sumLines, taxLabel, taxRows } from "@/lib/tax"

const PAYMENT_LABELS: Record<string, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
  NEQUI: "Nequi",
  DAVIPLATA: "Daviplata",
  OTHER: "Otro",
}

export function PosTicketDialog({
  open,
  sale,
  company,
  cashierName,
  ticket,
  sending,
  onRetry,
  onClose,
}: {
  open: boolean
  sale: SaleResult | null
  company: PosCompanyInfo | null
  cashierName: string | null
  ticket: PosTicket | null
  sending: boolean
  onRetry: () => void
  onClose: () => void
}) {
  if (!sale) return null
  const { invoice, payments, change } = sale

  // Una línea por tarifa, sacada de lo que quedó en la factura.
  const byRate = new Map<string, { label: string; percent: number; base: number; tax: number }>()
  for (const d of invoice.details) {
    const base = Number(d.orderItemPrice) * Number(d.orderItemQuantity) - Number(d.orderItemDesc || 0)
    const tax = Number(d.orderItemIva || 0)
    const percent = d.taxPercent ?? (base > 0 ? Math.round((tax / base) * 100) : 0)
    const label = percent === 0 ? "Sin IVA" : taxLabel({ taxKind: d.taxKind, taxPercent: percent })
    const row = byRate.get(label) ?? { label, percent, base: 0, tax: 0 }
    row.base += base
    row.tax += tax
    byRate.set(label, row)
  }
  const taxes = [...byRate.values()].sort((a, b) => b.percent - a.percent)

  const electronic = ticket?.kind ? ticket : null
  const isTicket = electronic?.kind === "TICKET"
  // Sin aceptar ni en contingencia, la tirilla todavía no es un documento oficial.
  const unsent = electronic && !electronic.code
  const companyName = company?.tradeName || company?.businessName || "Bi360 by Bi-voo"
  const companyNit = company ? `${company.nit}${company.dv ? "-" + company.dv : ""}` : null
  const companyLocation = [company?.address, company?.city].filter(Boolean).join(", ")

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm p-0 max-h-[calc(100vh-2rem)] overflow-y-auto">
        <div className="bg-green-50 px-6 py-5 flex flex-col items-center text-center border-b border-green-100 print:hidden">
          <CheckCircle2 className="h-10 w-10 text-green-600 mb-2" />
          <DialogTitle className="font-bold text-lg text-gray-900">Venta registrada</DialogTitle>
          <p className="text-sm text-gray-500">
            {isTicket ? "Tiquete" : "Factura"} {invoice.orderPrefix}-{invoice.orderId}
          </p>
          {sending && <p role="status" className="mt-2 text-sm text-gray-600">Revisando con la DIAN...</p>}
          {!sending && electronic && (
            <div className="mt-2 w-full text-left rounded-xl bg-white/70 px-3 py-2">
              {electronic.contingency
                ? <p className="text-sm text-amber-900">La DIAN no contesta. El tiquete vale así: entrégalo, Bi360 lo envía solo cuando vuelva el servicio.</p>
                : <DianStatus doc={{ status: electronic.status ?? "", message: electronic.message ?? null, errors: electronic.errors ?? null }} />}
              {unsent && <button type="button" onClick={onRetry} className="mt-1 text-sm font-semibold text-[hsl(209,79%,35%)] hover:underline">Intentar de nuevo</button>}
            </div>
          )}
        </div>

        <div id="pos-ticket-print" className="px-6 py-4 space-y-2 max-h-[50vh] overflow-y-auto font-mono text-xs bg-white text-black">
          {/* Encabezado: empresa */}
          <div className="text-center space-y-0.5">
            <p className="font-bold text-sm">{companyName}</p>
            {company?.tradeName && company.businessName !== company.tradeName && <p>{company.businessName}</p>}
            {companyNit && <p>NIT: {companyNit}</p>}
            {company?.taxQuality && <p>{company.taxQuality}</p>}
            {companyLocation && <p>{companyLocation}</p>}
            {company?.phone && <p>Tel: {company.phone}</p>}
            {company?.email && <p className="break-words">{company.email}</p>}
          </div>

          {/* Encabezado: venta */}
          <div className="border-t border-dashed border-gray-400 pt-2 space-y-0.5">
            {electronic?.title && <p className="text-center font-bold">{electronic.title}</p>}
            <p>{isTicket ? "Tiquete" : "Factura"} No. {invoice.orderPrefix}-{invoice.orderId}</p>
            <p>Fecha: {electronic?.issued ?? new Date(invoice.orderDate).toLocaleString("es-CO")}</p>
            {cashierName && <p>Cajero: {cashierName}</p>}
            <p>Cliente: {invoice.orderReceiverName}</p>
            <p>Identificación: {invoice.orderReceiverNit}</p>
          </div>

          {/* Productos */}
          <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
            <div className="flex justify-between font-bold">
              <span>Producto</span>
              <span>Total</span>
            </div>
            {invoice.details.map((d, i) => (
              <div key={i} className="flex justify-between gap-2">
                <span className="flex-1 break-words min-w-0">
                  {Number(d.orderItemQuantity).toLocaleString("es-CO")} {d.product?.unit ? `${d.product.unit} ` : ""}x {d.itemName}
                  {Number(d.orderItemQuantity) !== 1 && <span className="block text-[11px]">a {money(d.orderItemPrice)} sin impuesto</span>}
                </span>
                <span className="shrink-0">{money(d.orderItemFinalAmount)}</span>
              </div>
            ))}
          </div>

          {/* Totales */}
          <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{money(invoice.orderTotalBeforeTax)}</span>
            </div>
            <div className="flex justify-between">
              <span>Descuentos</span>
              <span>{money(0)}</span>
            </div>
            {taxRows(sumLines(invoice.details.map((d) => ({ net: 0, tax: Number(d.orderItemIva || 0), taxKind: d.taxKind, taxPercent: d.taxPercent })))).map(([label, value]) => (
              <div key={label} className="flex justify-between">
                <span>{label}</span>
                <span>{money(value)}</span>
              </div>
            ))}
            <div className="flex justify-between font-bold text-sm border-t border-dashed border-gray-400 pt-1">
              <span>Total</span>
              <span>{money(invoice.orderTotalAmountDue)}</span>
            </div>
          </div>

          {/* Información tributaria */}
          <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
            <p className="text-center font-semibold">[ Información Tributaria ]</p>
            <div className="flex justify-between text-[11px]">
              <span>Descripción</span>
              <span>Vlr. Base</span>
              <span>Vlr. Impto</span>
            </div>
            {taxes.map((t) => (
              <div key={t.label} className="flex justify-between text-[11px]">
                <span>{t.label}</span>
                <span>{money(t.base)}</span>
                <span>{money(t.tax)}</span>
              </div>
            ))}
          </div>

          {/* Pagos */}
          <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
            {payments.map((p, i) => (
              <div key={i} className="flex justify-between">
                <span>{PAYMENT_LABELS[p.method] || p.method}</span>
                <span>{money(p.amount)}</span>
              </div>
            ))}
            {change > 0 && (
              <div className="flex justify-between font-semibold">
                <span>Cambio</span>
                <span>{money(change)}</span>
              </div>
            )}
          </div>

          {/* Lo que exige la DIAN: autorización, código, QR y fabricante del programa */}
          {(ticket?.resolutionInfo || electronic) && (
            <div className="border-t border-dashed border-gray-400 pt-2 space-y-1 text-center text-[11px]">
              {ticket?.resolutionInfo && <p>{ticket.resolutionInfo}</p>}
              {electronic?.code && (
                <>
                  {electronic.qr && <img src={electronic.qr} alt="Código QR de la DIAN" className="mx-auto h-32 w-32" />}
                  <p className="break-all">{electronic.codeName}: {electronic.code}</p>
                  {electronic.validated && <p>{isTicket ? "Validado" : "Validada"} por la DIAN el {electronic.validated}</p>}
                  {electronic.contingency && <p>Expedido en contingencia</p>}
                </>
              )}
              {unsent && !sending && <p>Pendiente de validar por la DIAN</p>}
              {electronic?.maker && <p>Software {electronic.maker.software}, desarrollado con el apoyo de {electronic.maker.name}, NIT {electronic.maker.nit}. Cada empresa responde por los documentos que expide.</p>}
            </div>
          )}

          <p className="text-center border-t border-dashed border-gray-400 pt-2">¡Gracias por su compra!</p>
        </div>

        <div className="px-6 pb-6 pt-2 flex gap-2 print:hidden">
          <Button variant="outline" className="flex-1" disabled={sending} onClick={() => window.print()}>
            <Printer className="h-4 w-4 mr-2" />
            Imprimir
          </Button>
          <Button className="flex-1" onClick={onClose}>
            <Plus className="h-4 w-4 mr-2" />
            Nueva venta
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
