import { dianFooter, formatDate, formatMoney, paymentBlock, percent, taxRows, withheldOf } from "./shared.js"

export function dianTemplate(doc, invoice, logo, qrImage) {

  const pageWidth = doc.page.width;

  /* =====================================
     HEADER
  ===================================== */

  let yStart = 20;

  if (logo) {
    doc.image(logo, 40, yStart, { fit: [110, 80] });
  }

  /* =====================================
     EMPRESA
  ===================================== */

  let companyY = yStart + 10;
  // Columna centrada de verdad en la página (antes x=170/width=200 quedaba
  // corrida a la izquierda del centro real de la página).
  const companyBoxWidth = 300;
  const companyBoxX = (pageWidth - companyBoxWidth) / 2;

  doc.font("Helvetica-Bold").fontSize(11);

  if (invoice.company?.tradeName) {
    doc.text(invoice.company.tradeName, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center",
    });
    companyY += 12;
  }

  if (invoice.company?.businessName) {
    doc.text(invoice.company.businessName, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center",
    });
    companyY += 12;
  }

  doc.font("Helvetica").fontSize(9);

  if (invoice.company?.nit) {

    const dv = invoice.company.dv
      ? `-${invoice.company.dv}`
      : "";

    doc.text(`NIT: ${invoice.company.nit}${dv}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center",
    });

    companyY += 10;
  }

  if (invoice.company?.email) {
    doc.text(`Email: ${invoice.company.email}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center",
    });
    companyY += 10;
  }

  if (invoice.company?.phone) {
    doc.text(`Teléfono: ${invoice.company.phone}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center",
    });
    companyY += 10;
  }

  if (invoice.company?.address) {
    doc.text(`Dirección: ${invoice.company.address}`, companyBoxX, companyY, {
      width: companyBoxWidth,
      align: "center",
    });
    companyY += 12;
  }


  doc
    .fontSize(16)
    .font("Helvetica-Bold")
    .text(invoice.dian ? "FACTURA ELECTRÓNICA DE VENTA" : "FACTURA DE VENTA", 0, 110, { align: "center" });

  /* =====================================
     INFO FACTURA
  ===================================== */

  doc.font("Helvetica").fontSize(10);

  const vencimientoMostrar =
    invoice.dueDate
      ? formatDate(invoice.dueDate)
      : Number(invoice.vencimiento) ? invoice.vencimiento : "De contado";

  doc
    .text(`Prefijo: ${invoice.orderPrefix || ""}`, pageWidth - 150, yStart + 10)
    .text(`Número: ${invoice.orderId || ""}`, pageWidth - 150, yStart + 25)
    .text(`Fecha: ${formatDate(invoice.orderDate)}`, pageWidth - 150, yStart + 40)
    .text(`Vence: ${vencimientoMostrar}`, pageWidth - 150, yStart + 55);

  doc.moveTo(40, 130).lineTo(pageWidth - 40, 130).stroke();

  /* =====================================
     CLIENTE
  ===================================== */

  let y = 140;

  doc.font("Helvetica-Bold").fontSize(11).text("DATOS DEL CLIENTE", 40, y);

  y += 15;

  doc.font("Helvetica").fontSize(10);

  doc.text(`Cliente: ${invoice.orderReceiverName || ""}`, 40, y);
  y += 15;

  doc.text(`NIT: ${invoice.orderReceiverNit || ""}`, 40, y);
  y += 15;

  doc.text(`Dirección: ${invoice.orderReceiverAddress || ""}`, 40, y);
  y += 15;

  doc.text(`Teléfono: ${invoice.orderReceiverPhone || ""}`, 40, y);

  /* =====================================
     TABLA
  ===================================== */

  y += 25;

  const drawHeader = () => {

    doc.moveTo(40, y).lineTo(pageWidth - 40, y).stroke();

    y += 8;

    doc.font("Helvetica-Bold").fontSize(10);

    doc.text("Descripción", 40, y);
    doc.text("Cant", 260, y, { width: 40, align: "right" });
    doc.text("Precio", 310, y, { width: 60, align: "right" });
    doc.text("Desc", 380, y, { width: 60, align: "right" });
    doc.text("Impuesto", 440, y, { width: 70, align: "right" });
    doc.text("Total", 510, y, { width: 60, align: "right" });

    y += 15;

    doc.moveTo(40, y).lineTo(pageWidth - 40, y).stroke();

    y += 10;

    doc.font("Helvetica").fontSize(10);
  };

  drawHeader();

  const items = invoice.details || invoice.items || [];

  let subtotal = 0;
  let totalDescuentos = 0;
  let totalIva = 0;

  items.forEach(item => {

    // Una descripción larga no se parte entre dos hojas.
    const height = doc.fontSize(10).heightOfString(item.itemName || "", { width: 200 });
    if (y > 700 || y + height > 760) {

      doc.addPage();
      y = 60;
      drawHeader();

    }

    const quantity = Number(item.orderItemQuantity || 0);
    const price = Number(item.orderItemPrice || 0);
    const discount = Number(item.orderItemDesc || 0);
    const ivaItem = Number(item.orderItemIva || 0);

    const base = quantity * price;
    const subtotalLinea = base - discount;
    const totalLinea = subtotalLinea + ivaItem;

    subtotal += base;
    totalDescuentos += discount;
    totalIva += ivaItem;

    const description =
      item.itemName ||
      item.descripcion ||
      item.product?.name ||
      "";

    doc.text(description, 40, y, { width: 200 });
    doc.text(quantity.toFixed(2), 260, y, { width: 40, align: "right" });
    doc.text(formatMoney(price), 310, y, { width: 60, align: "right" });
    doc.text(formatMoney(discount), 380, y, { width: 60, align: "right" });
    doc.text(formatMoney(ivaItem), 450, y, { width: 60, align: "right" });
    doc.text(formatMoney(totalLinea), 510, y, { width: 60, align: "right" });

    y += Math.max(18, doc.heightOfString(description, { width: 200 }) + 6);

  });

  doc.moveTo(40, y).lineTo(pageWidth - 40, y).stroke();

  /* =====================================
     TOTALES
  ===================================== */

  if (y > 420) {
    doc.addPage();
    y = 80;
  }

  y += 20;

  totalDescuentos += Number(invoice.orderTotalDesc || 0);

  const totalConIva = subtotal - totalDescuentos + totalIva;

  const taxes = taxRows(items);
  const { retefuente, reteica, reteiva, autoret } = withheldOf(invoice, subtotal - totalDescuentos, taxes.iva);

  // La autorretención la paga la empresa: no baja lo que paga el cliente.
  const totalRetenciones = retefuente + reteica + reteiva;

  const totalPagar =
    totalConIva - totalRetenciones;

  paymentBlock(doc, invoice, 40, y, 330);

  doc.font("Helvetica").fontSize(10);

  doc.text(`Subtotal: $${formatMoney(subtotal)}`, pageWidth - 220, y);
  y += 15;

  doc.text(`Descuentos: -$${formatMoney(totalDescuentos)}`, pageWidth - 220, y);
  y += 15;

  for (const [label, value] of taxes.rows) {
    doc.text(`${label}: $${formatMoney(value)}`, pageWidth - 220, y);
    y += 15;
  }

  doc.text(`${taxes.totalLabel}: $${formatMoney(totalConIva)}`, pageWidth - 220, y);
  y += 15;

  if (retefuente > 0) {
    doc.text(`Retefuente (${percent(invoice.retencion)}%): -$${formatMoney(retefuente)}`, pageWidth - 220, y);
    y += 15;
  }

  if (reteica > 0) {
    doc.text(`ReteICA (${percent(invoice.reteica)}%): -$${formatMoney(reteica)}`, pageWidth - 220, y);
    y += 15;
  }

  if (reteiva > 0) {
    doc.text(`ReteIVA (${percent(invoice.reteiva)}%): -$${formatMoney(reteiva)}`, pageWidth - 220, y);
    y += 15;
  }

  doc.moveTo(pageWidth - 230, y).lineTo(pageWidth - 40, y).stroke();

  y += 15;

  doc.font("Helvetica-Bold").fontSize(13);

  doc.text(
    `TOTAL A PAGAR: $${formatMoney(totalPagar)}`,
    pageWidth - 220,
    y
  );

  if (autoret > 0) {
    doc.font("Helvetica").fontSize(8);
    doc.text(`Autorretención (${percent(invoice.autoretencion)}%) a cargo de la empresa: $${formatMoney(autoret)}`, pageWidth - 220, y + 20, { width: 190 });
  }

  /* =====================================
     QR + CUFE
  ===================================== */

  dianFooter(doc, invoice, qrImage, pageWidth);
}
