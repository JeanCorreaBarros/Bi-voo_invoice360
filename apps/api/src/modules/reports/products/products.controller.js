import ExcelJS from 'exceljs'
import { getProfitReport } from './products.service.js'
import { validateParams } from '../sales/sales.controller.js'

export const profitReport = async (req, res) => {
  try {
    validateParams(req.query.from, req.query.to)
    res.json({ ok: true, data: await getProfitReport(req.db, req.query) })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}

export const exportProfitExcel = async (req, res) => {
  try {
    validateParams(req.query.from, req.query.to)
    const { products, totals } = await getProfitReport(req.db, req.query)

    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Utilidad por producto')
    sheet.columns = [
      { header: 'Código', key: 'code', width: 16 },
      { header: 'Producto', key: 'name', width: 40 },
      { header: 'Cantidad vendida', key: 'quantity', width: 18 },
      { header: 'Ventas sin IVA', key: 'sales', width: 18 },
      { header: 'Costo', key: 'cost', width: 18 },
      { header: 'Utilidad', key: 'profit', width: 18 },
      { header: 'Margen %', key: 'margin', width: 12 },
      { header: 'Observación', key: 'remark', width: 34 }
    ]
    products.forEach((p) => sheet.addRow({ ...p, remark: p.withoutCost ? 'Sin costo registrado en el producto' : '' }))
    sheet.addRow({ name: 'TOTAL', ...totals }).font = { bold: true }
    sheet.getRow(1).font = { bold: true }
    for (const key of ['quantity', 'sales', 'cost', 'profit', 'margin']) sheet.getColumn(key).numFmt = '#,##0.00'

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', 'attachment; filename=utilidad_por_producto.xlsx')
    await workbook.xlsx.write(res)
    res.end()
  } catch (error) {
    res.status(400).json({ message: error.message })
  }
}
