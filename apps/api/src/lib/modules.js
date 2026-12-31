/**
 * Catálogo de módulos contratables.
 *
 * Es la fuente de verdad de qué se puede vender por separado. Un plan es un
 * conjunto de estos códigos; el middleware requireModule los exige en las
 * rutas, y el menú del front los usa para decidir qué mostrar.
 *
 * `core: true` marca lo que ninguna empresa puede perder aunque su plan no lo
 * liste (perfil, usuarios, configuración): sin eso no podría ni entrar a
 * arreglar su suscripción.
 */
export const MODULES = [
  { code: 'core', name: 'Acceso y configuración', core: true },
  { code: 'invoicing', name: 'Facturación' },
  { code: 'inventory', name: 'Inventario' },
  { code: 'pos', name: 'Punto de venta (POS)' },
  { code: 'purchases', name: 'Compras y proveedores' },
  { code: 'receivables', name: 'Cartera y cobros' },
  { code: 'accounting', name: 'Contabilidad' },
  { code: 'treasury', name: 'Tesorería y bancos' },
  { code: 'fixedAssets', name: 'Activos fijos' },
  { code: 'payroll', name: 'Nómina' },
  { code: 'documents', name: 'Notas y documento soporte' },
  { code: 'reports', name: 'Reportes' },
  { code: 'ai', name: 'Asistente de IA' }
]

export const MODULE_CODES = MODULES.map((m) => m.code)

export const CORE_MODULE_CODES = MODULES.filter((m) => m.core).map((m) => m.code)

export function isValidModuleCode(code) {
  return MODULE_CODES.includes(code)
}

/** Descarta códigos desconocidos y garantiza los módulos core. */
export function normalizeModules(codes) {
  const valid = (codes ?? []).filter(isValidModuleCode)
  return [...new Set([...CORE_MODULE_CODES, ...valid])]
}
