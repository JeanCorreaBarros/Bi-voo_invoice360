import { formatDay } from '../../lib/dates.js'
import { withholdingAmounts } from '../../lib/withholdings.js'
import ExcelJS from 'exceljs'

export async function generatePurchasesExcel(res, purchases) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Compras')

  sheet.columns = [
    { header: 'ID', key: 'id', width: 8 },
    { header: 'Proveedor', key: 'supplierName', width: 32 },
    { header: 'NIT', key: 'supplierNit', width: 16 },
    { header: 'Factura Proveedor', key: 'invoiceNumber', width: 18 },
    { header: 'Fecha', key: 'date', width: 14 },
    { header: 'Subtotal', key: 'subtotal', width: 15 },
    { header: 'IVA', key: 'tax', width: 12 },
    { header: 'Total', key: 'total', width: 15 },
    { header: 'Retención en la fuente', key: 'retefuente', width: 22 },
    { header: 'ReteICA', key: 'reteica', width: 13 },
    { header: 'ReteIVA', key: 'reteiva', width: 13 },
    { header: 'Por pagar al proveedor', key: 'payable', width: 22 },
    { header: 'Estado', key: 'status', width: 12 }
  ]

  for (const p of purchases) {
    const { total: withheld, ...held } = withholdingAmounts(p, { base: Number(p.subtotal), tax: Number(p.tax) - Number(p.consumptionTax) })
    sheet.addRow({
      ...held,
      payable: Math.round((Number(p.total) - withheld) * 100) / 100,
      id: p.id,
      supplierName: p.supplierName,
      supplierNit: p.supplierNit || '',
      invoiceNumber: p.invoiceNumber || '',
      date: formatDay(p.date),
      subtotal: Number(p.subtotal),
      tax: Number(p.tax),
      total: Number(p.total),
      status: p.status === 'CANCELLED' ? 'Anulada' : 'Registrada'
    })
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename=reporte_compras.xlsx')

  await workbook.xlsx.write(res)
  res.end()
}
