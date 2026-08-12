/**
 * Permisos de la plataforma.
 *
 * Son de las cuentas que administran Bi360 (PlatformUser), no de los usuarios
 * de una empresa —esos tienen su propio catálogo sembrado en cada BD de
 * tenant, ver seed/tenantRoles.js—. Los dos no se mezclan nunca.
 */
export const PLATFORM_PERMISSIONS = [
  {
    code: 'platform.companies.read',
    name: 'Ver empresas y métricas',
    description: 'Acceso al panel: consumo, suscripciones y estado de cada empresa.',
    group: 'Empresas'
  },
  {
    code: 'platform.companies.manage',
    name: 'Administrar empresas',
    description: 'Crear, editar, activar y desactivar empresas.',
    group: 'Empresas'
  },
  {
    code: 'platform.plans.manage',
    name: 'Administrar planes y cobros',
    description: 'Crear y editar planes, y asignar plan, ciclo y estado de cobro.',
    group: 'Comercial'
  },
  {
    code: 'platform.support.manage',
    name: 'Atender soporte',
    description: 'Ver y responder los tickets de todas las empresas.',
    group: 'Soporte'
  },
  {
    code: 'platform.branding.manage',
    name: 'Diseño del login',
    description: 'Acceso al laboratorio de diseño de la pantalla de acceso.',
    group: 'Plataforma'
  },
  {
    code: 'platform.users.manage',
    name: 'Administrar cuentas y roles',
    description: 'Crear cuentas de plataforma y definir qué puede hacer cada una.',
    group: 'Plataforma'
  }
]

export const PLATFORM_PERMISSION_CODES = PLATFORM_PERMISSIONS.map((p) => p.code)

/** Descarta códigos que no existan en el catálogo. */
export function normalizePlatformPermissions(codes) {
  return [...new Set((codes ?? []).filter((c) => PLATFORM_PERMISSION_CODES.includes(c)))]
}

/**
 * Permiso heredado que sigue usando el resto de la API para distinguir "esta
 * cuenta puede tocar cualquier empresa" de "este es un usuario de empresa".
 * Se emite solo a quien de verdad administra empresas.
 */
export const LEGACY_COMPANY_MANAGE = 'company.manage'

export function withLegacyPermissions(codes) {
  const permissions = [...codes]
  if (codes.includes('platform.companies.manage') && !permissions.includes(LEGACY_COMPANY_MANAGE)) {
    permissions.push(LEGACY_COMPANY_MANAGE)
  }
  return permissions
}
