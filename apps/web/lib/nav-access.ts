/**
 * Qué entradas del menú ve cada tipo de cuenta.
 *
 * La cuenta master (SUPER_ADMIN) administra la plataforma: no tiene empresa
 * ni datos de negocio, así que Facturas, Inventario, Cartera y compañía no
 * le sirven de nada. Solo ve lo que sí puede operar.
 */

import { canOpen } from "./screens"

export interface NavUser {
  permissions?: string[] | null
  modules?: string[] | null
  companyId?: string | null
}

export interface NavItem {
  label: string
  href?: string
  permission?: string
  /**
   * Permiso que se exige SOLO a la cuenta master, para ítems que también
   * usan usuarios de empresa sin gate (ver "Usuarios" más abajo): `permission`
   * se comparte entre las dos ramas de visibleNavItems y un usuario de
   * empresa nunca tiene un código "platform.*", así que reutilizarlo ahí
   * ocultaría el ítem para todo el mundo que no sea master.
   */
  masterPermission?: string
  /** Código del módulo contratable al que pertenece (ver api/src/lib/modules.js). */
  module?: string
}

/** Espejo del catálogo del backend, para etiquetas en el panel de plataforma. */
export const MODULE_CATALOG: { code: string; name: string; core?: boolean }[] = [
  { code: "core", name: "Acceso y configuración", core: true },
  { code: "invoicing", name: "Facturación" },
  { code: "inventory", name: "Inventario" },
  { code: "pos", name: "Punto de venta (POS)" },
  { code: "purchases", name: "Compras y proveedores" },
  { code: "receivables", name: "Cartera y cobros" },
  { code: "accounting", name: "Contabilidad" },
  { code: "treasury", name: "Tesorería y bancos" },
  { code: "fixedAssets", name: "Activos fijos" },
  { code: "documents", name: "Notas y documento soporte" },
  { code: "reports", name: "Reportes" },
  { code: "ai", name: "Asistente de IA" },
]

export function moduleName(code: string): string {
  return MODULE_CATALOG.find((m) => m.code === code)?.name ?? code
}

// Por etiqueta y no por href porque las dos listas de navegación
// (dashboard-header y mobile-bottom-nav) comparten etiquetas pero han
// divergido en rutas.
const MASTER_LABELS = new Set(["Panel", "Empresas", "Planes", "Soporte", "Configuración", "Usuarios"])

// Una cuenta master no pertenece a ninguna empresa: companyId llega null
// desde el login. No se decide por un permiso puntual porque un rol de
// plataforma con permisos reducidos (soporte, por ejemplo) sigue siendo master.
export function isMasterUser(user: NavUser | null | undefined): boolean {
  if (!user) return false
  return user.companyId === null || user.companyId === undefined
}

/** Entradas visibles para este usuario, ya filtradas por rol y permisos. */
export function visibleNavItems<T extends NavItem>(items: T[], user: NavUser | null | undefined): T[] {
  if (isMasterUser(user)) {
    return items.filter((item) => {
      if (!MASTER_LABELS.has(item.label)) return false
      const required = item.permission ?? item.masterPermission
      if (required && !user?.permissions?.includes(required)) return false
      return true
    })
  }

  return items.filter((item) => {
    if (item.permission && !user?.permissions?.includes(item.permission)) return false
    if (item.href && !canOpen(item.href, user)) return false

    // Sin lista de módulos (sesión abierta antes de que existieran los planes)
    // no se oculta nada: el backend sigue siendo quien bloquea de verdad, y es
    // preferible mostrar de más que dejar a alguien sin menú tras un despliegue.
    if (item.module && user?.modules && !user.modules.includes(item.module)) return false

    return true
  })
}
