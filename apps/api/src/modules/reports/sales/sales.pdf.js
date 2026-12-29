import { formatDay } from '../../../lib/dates.js'
import PDFDocument from "pdfkit"

const STATUS = { DRAFT: "Borrador", SENT: "Enviada", PENDING: "Pendiente", PARTIAL: "Pago parcial", PAID: "Pagada", OVERDUE: "Vencida" }
const DIAN_STATUS = { PENDING: "Sin respuesta", ACCEPTED: "Aceptada", APPROVED: "Aceptada", REGISTERED: "Registrada", REJECTED: "Rechazada" }

const ITEMS_PER_PAGE = 15
const PAGE_HEIGHT = 792 // puntos
const MARGIN = 30
const CONTENT_HEIGHT = PAGE_HEIGHT - (MARGIN * 2) - 40

export const generateSalesPDF = (res, data) => {
  const doc = new PDFDocument({ margin: MARGIN })

  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", "attachment; filename=reporte_ventas.pdf")

  doc.pipe(res)
  addPDFContent(doc, data)
  doc.end()
}

export const generateSalesPDFBuffer = (data) => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: MARGIN })
    const chunks = []

    doc.on("data", chunk => chunks.push(chunk))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    addPDFContent(doc, data)
    doc.end()
  })
}

const addPDFContent = (doc, data) => {
  // Página de portada
  doc.fontSize(24).text("Reporte de Ventas", { align: "center" })
  doc.moveDown(0.5)
  doc.fontSize(12).text(`Fecha: ${formatDay(new Date())}`, { align: "center" })
  doc.fontSize(12).text(`Total de registros: ${data.length}`, { align: "center" })
  doc.moveDown(2)

  let itemsInPage = 0

  data.forEach((inv, index) => {
    // Verificar si necesitamos una nueva página
    if (itemsInPage > 0 && itemsInPage % ITEMS_PER_PAGE === 0) {
      doc.addPage()
      doc.fontSize(10).text(`Página ${Math.floor(index / ITEMS_PER_PAGE) + 1}`, { align: "right" })
      doc.moveDown()
      itemsInPage = 0
    }

    // Dibujar item
    doc.fontSize(10)
    doc.text(
      `${index + 1}. Factura: ${inv.orderPrefix}-${inv.orderId}`,
      { width: CONTENT_HEIGHT }
    )
    doc.fontSize(9).text(
      `   Cliente: ${inv.orderReceiverName} | NIT: ${inv.orderReceiverNit}`,
      { width: CONTENT_HEIGHT }
    )
    doc.fontSize(9).text(
      `   Total: $${Number(inv.orderTotalAfterTax).toLocaleString("es-CO")} | Estado: ${STATUS[inv.status] ?? inv.status} | DIAN: ${DIAN_STATUS[inv.dianStatus] ?? 'Sin enviar'}`,
      { width: CONTENT_HEIGHT }
    )
    doc.fontSize(9).text(
      `   Fecha: ${formatDay(inv.orderDate)}`,
      { width: CONTENT_HEIGHT }
    )
    doc.moveDown(0.5)

    itemsInPage++
  })

  // Página final
  doc.addPage()
  doc.fontSize(10).text("--- Fin del Reporte ---", { align: "center" })
  doc.moveDown()
  doc.fontSize(8).text(`Generado: ${new Date().toLocaleString("es-CO", { timeZone: "America/Bogota" })}`, { align: "center" })
}
