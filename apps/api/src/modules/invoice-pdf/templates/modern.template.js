import { dianFooter, formatDate, formatMoney, paymentBlock, percent, taxRows, withheldOf } from "./shared.js"

export function modernTemplate(doc, invoice, logo, qrImage) {

  const pageWidth = doc.page.width

  /* =====================================================
     HEADER
  ===================================================== */

  doc.save()
  doc.rect(0, 0, pageWidth, 70).fill('#0E477B')
  doc.restore()

  doc.fillColor('white')
  doc.fontSize(18)
  doc.text(invoice.dian ? 'FACTURA ELECTRÓNICA DE VENTA' : 'FACTURA DE VENTA', 40, 25)
  doc.fillColor('black')

  /* =====================================================
     LOGO
  ===================================================== */

  if (logo) {
    doc.image(logo, 40, 75, { fit: [100, 70] })
  }

  /* =====================================================
     INFORMACIÓN EMPRESA
     (columna centrada de verdad en la página, no en una
     franja arbitraria — antes x=160/width=220 quedaba
     corrida a la izquierda del centro real)
  ===================================================== */

  let companyY = 85
  const companyBoxWidth = 320
  const companyBoxX = (pageWidth - companyBoxWidth) / 2

  doc.font('Helvetica-Bold')

  if (invoice.company?.tradeName) {
    doc.fontSize(12)
    doc.text(invoice.company.tradeName, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center"
    })
    companyY += 14
  }

  if (invoice.company?.businessName) {
    doc.fontSize(10)
    doc.text(invoice.company.businessName, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center"
    })
    companyY += 12
  }

  doc.font('Helvetica')
  doc.fontSize(9)

  if (invoice.company?.nit) {

    const dv = invoice.company.dv
      ? `-${invoice.company.dv}`
      : ''

    doc.text(`NIT: ${invoice.company.nit}${dv}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center"
    })

    companyY += 10
  }

  if (invoice.company?.email) {
    doc.text(`Email: ${invoice.company.email}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center"
    })
    companyY += 10
  }

  if (invoice.company?.phone) {
    doc.text(`Teléfono: ${invoice.company.phone}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center"
    })
    companyY += 10
  }

  if (invoice.company?.address) {
    doc.text(`Dirección: ${invoice.company.address}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center"
    })
    companyY += 12
  }


  /* =====================================================
     INFO FACTURA
  ===================================================== */

  doc.fontSize(10)

  doc.text(`Prefijo: ${invoice.orderPrefix}`, 480, 90)
  doc.text(`Número: ${invoice.orderId}`, 480, 105)
  doc.text(`Fecha: ${formatDate(invoice.orderDate)}`, 480, 120)

  const vencimientoMostrar =
    invoice.dueDate
      ? formatDate(invoice.dueDate)
      : Number(invoice.vencimiento) ? invoice.vencimiento : 'De contado'

  doc.text(`Vence: ${vencimientoMostrar}`, 480, 135)

  /* =====================================================
     CLIENTE
  ===================================================== */

  doc.roundedRect(40, 170, 535, 90, 6).stroke('#d1d5db')

  doc.fontSize(12)
  doc.text('Datos del Cliente', 50, 180)

  doc.fontSize(10)

  doc.text(`Nombre: ${invoice.orderReceiverName || ''}`, 50, 200)
  doc.text(`NIT: ${invoice.orderReceiverNit || ''}`, 50, 215)
  doc.text(`Dirección: ${invoice.orderReceiverAddress || ''}`, 50, 230)
  doc.text(`Teléfono: ${invoice.orderReceiverPhone || ''}`, 50, 245)

  /* =====================================================
     TABLA
  ===================================================== */

  let y = 270

  const drawTableHeader = () => {

    doc.save()
    doc.rect(40, y, 535, 25).fill('#f3f4f6')
    doc.restore()

    doc.fontSize(10)

    doc.text('Descripción', 50, y + 7)
    doc.text('Cant', 260, y + 7, { width: 40, align: 'right' })
    doc.text('Precio', 310, y + 7, { width: 60, align: 'right' })
    doc.text('Desc', 380, y + 7, { width: 60, align: 'right' })
    doc.text('Impuesto', 440, y + 7, { width: 70, align: 'right' })
    doc.text('Total', 510, y + 7, { width: 60, align: 'right' })

    y += 35
  }

  drawTableHeader()

  let subtotalCalculado = 0
  let totalDescuentosCalculado = 0
  let totalIvaCalculado = 0

  invoice.details.forEach(item => {

    // Una descripción larga no se parte entre dos hojas.
    const height = doc.fontSize(9).heightOfString(item.itemName || '', { width: 200 })
    if (y > 700 || y + height > 760) {

      doc.addPage()
      y = 80
      drawTableHeader()

    }

    const quantity = Number(item.orderItemQuantity || 0)
    const price = Number(item.orderItemPrice || 0)
    const discount = Number(item.orderItemDesc || 0)
    const ivaItem = Number(item.orderItemIva || 0)

    const base = quantity * price
    const subtotalLinea = base - discount
    const totalLinea = subtotalLinea + ivaItem

    subtotalCalculado += base
    totalDescuentosCalculado += discount
    totalIvaCalculado += ivaItem

    const description =
      item.itemName ||
      item.descripcion ||
      item.product?.name ||
      ''

    doc.fontSize(9)

    doc.text(description, 50, y, { width: 200 })
    doc.text(quantity.toFixed(2), 260, y, { width: 40, align: 'right' })
    doc.text(formatMoney(price), 310, y, { width: 60, align: 'right' })
    doc.text(formatMoney(discount), 380, y, { width: 60, align: 'right' })
    doc.text(formatMoney(ivaItem), 450, y, { width: 60, align: 'right' })
    doc.text(formatMoney(totalLinea), 510, y, { width: 60, align: 'right' })

    y += Math.max(22, doc.heightOfString(description, { width: 200 }) + 8)

  })

  doc.moveTo(40, y).lineTo(575, y).stroke('#e5e7eb')

  /* =====================================================
     TOTALES
  ===================================================== */

  if (y > 420) {

    doc.addPage()
    y = 80

  }

  y += 20

  const subtotal = subtotalCalculado
  const descuentos = totalDescuentosCalculado + Number(invoice.orderTotalDesc || 0)
  const iva = totalIvaCalculado
  const totalConIva = subtotal - descuentos + iva

  const taxes = taxRows(invoice.details)
  const { retefuente, reteica, reteiva, autoret } = withheldOf(invoice, subtotal - descuentos, taxes.iva)

  // La autorretención la paga la empresa: no baja lo que paga el cliente.
  const totalRetenciones = retefuente + reteica + reteiva

  const totalPagar =
    totalConIva - totalRetenciones

  

  paymentBlock(doc, invoice, 40, y + 5, 275)

  let ty = y + 15

  doc.fontSize(10)

  const row = (label, value) => {
    doc.text(label, 340, ty)
    doc.text(value, 455, ty, { width: 110, align: 'right' })
    ty += 15
  }

  row('Subtotal:', `$${formatMoney(subtotal)}`)
  row('Descuentos:', `-$${formatMoney(descuentos)}`)
  taxes.rows.forEach(([label, value]) => row(`${label}:`, `$${formatMoney(value)}`))

  doc.moveTo(340, ty).lineTo(565, ty).stroke('#e5e7eb')
  ty += 10

  row(`${taxes.totalLabel}:`, `$${formatMoney(totalConIva)}`)


  if (retefuente > 0) row(`Retefuente (${percent(invoice.retencion)}%):`, `-$${formatMoney(retefuente)}`)
  if (reteica > 0) row(`ReteICA (${percent(invoice.reteica)}%):`, `-$${formatMoney(reteica)}`)
  if (reteiva > 0) row(`ReteIVA (${percent(invoice.reteiva)}%):`, `-$${formatMoney(reteiva)}`)

  ty += 10

  doc.moveTo(340, ty).lineTo(565, ty).stroke('#0E477B')

  ty += 15

  doc.fontSize(13)

  doc.text('TOTAL A PAGAR:', 340, ty)

  doc.text(
    `$${formatMoney(totalPagar)}`,
    450,
    ty,
    { width: 115, align: 'right' }
  )
  if (autoret > 0) {
    ty += 22
    doc.fontSize(8).text(`Autorretención (${percent(invoice.autoretencion)}%) a cargo de la empresa: $${formatMoney(autoret)}`, 340, ty, { width: 230 })
    ty -= 8
  }
  doc.roundedRect(330, y, 245, ty + 28 - y, 6).stroke('#d1d5db')

  /* =====================================================
     QR + FOOTER
  ===================================================== */

  dianFooter(doc, invoice, qrImage, pageWidth)
}
