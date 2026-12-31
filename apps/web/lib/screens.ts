type ScreenUser = { permissions?: string[] | null; companyId?: string | null }

/**
 * Con qué permiso se abre cada pantalla de la empresa (basta con uno). La API
 * es la que protege los datos; esto decide qué se muestra. Gana la ruta más
 * larga: /contabilidad/auditoria antes que /contabilidad.
 */
const SCREENS: Record<string, string[]> = {
  "/": ["invoice.read"],
  "/facturacion": ["invoice.create"],
  "/recurrentes": ["invoice.create"],
  "/cotizaciones": ["salesDocument.read", "salesDocument.manage"],
  "/prefacturas": ["salesDocument.read", "salesDocument.manage"],
  "/remisiones": ["salesDocument.read", "salesDocument.manage", "deliveryNote.manage"],
  "/cartera": ["receivable.read"],
  "/clientes": ["customer.read"],
  "/listas-precios": ["product.read"],
  "/compras": ["purchase.read"],
  "/gastos": ["purchase.read"],
  "/cuentas-por-pagar": ["purchase.read", "accounting.entry.read"],
  "/ordenes-compra": ["purchase.read"],
  "/facturas-recibidas": ["purchase.read"],
  "/proveedores": ["supplier.read"],
  "/retenciones": ["purchase.read", "accounting.entry.read"],
  "/notas-credito": ["document.read"],
  "/notas-debito": ["document.read"],
  "/envios-dian": ["invoice.update", "document.manage"],
  "/documento-soporte": ["document.read"],
  "/comisiones": ["commission.manage"],
  "/reportes": ["report.read", "accounting.entry.read"],
  "/usuarios": ["user.read"],
  "/configuracion": ["company.manage", "resolution.manage", "pos.manage", "accounting.settings.manage"],
  "/pos": ["pos.sell"],
  "/nomina": ["payroll.read"],
  "/contabilidad": ["accounting.entry.read"],
  "/contabilidad/auditoria": ["accounting.audit.read"],
  "/contabilidad/saldos-iniciales": ["openingBalance.manage"],
  "/inventario": ["inventory.read", "product.read"],
  "/inventario/catalogo": ["product.read"],
  "/inventario/kits": ["product.read"],
  "/inventario/existencias": ["inventory.read"],
  "/inventario/movimientos": ["inventory.read"],
  "/inventario/bodegas": ["inventory.read"],
  "/inventario/transferencias": ["inventory.read"],
  "/inventario/lotes": ["inventory.read"],
  "/inventario/saldos-iniciales": ["openingBalance.manage"],
}
const PATHS = Object.keys(SCREENS).sort((a, b) => b.length - a.length)

export function canOpen(pathname: string, user: ScreenUser | null | undefined): boolean {
  if (!user || !user.companyId) return true
  const path = PATHS.find((p) => pathname === p || (p !== "/" && pathname.startsWith(`${p}/`)))
  return !path || SCREENS[path].some((code) => user.permissions?.includes(code))
}
