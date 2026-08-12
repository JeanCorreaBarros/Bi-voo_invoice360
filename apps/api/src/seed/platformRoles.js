import { platformDb } from '../lib/db.js'
import { PLATFORM_PERMISSION_CODES } from '../lib/platformPermissions.js'

// Roles de sistema. El de administrador se re-siembra con TODOS los permisos
// en cada arranque a propósito: al añadir un permiso nuevo al catálogo, quien
// administra la plataforma debe tenerlo sin intervención manual.
const SYSTEM_ROLES = [
  {
    code: 'admin',
    name: 'Administrador',
    description: 'Control total de la plataforma.',
    permissions: PLATFORM_PERMISSION_CODES
  },
  {
    code: 'soporte',
    name: 'Soporte',
    description: 'Atiende tickets y consulta el estado de las empresas, sin tocar planes ni cuentas.',
    permissions: ['platform.companies.read', 'platform.support.manage']
  }
]

export async function seedPlatformRoles() {
  for (const role of SYSTEM_ROLES) {
    await platformDb.platformRole.upsert({
      where: { code: role.code },
      // Solo el rol de administrador se mantiene al día; el de soporte se
      // deja como esté por si le ajustaron los permisos desde el panel.
      update: role.code === 'admin' ? { permissions: role.permissions, system: true } : { system: true },
      create: { ...role, system: true }
    })
  }

  // Cuentas creadas antes de que existieran los roles: sin rol no tendrían
  // ningún permiso y se quedarían fuera del panel.
  const admin = await platformDb.platformRole.findUnique({ where: { code: 'admin' } })
  if (admin) {
    await platformDb.platformUser.updateMany({
      where: { roleId: null },
      data: { roleId: admin.id }
    })
  }
}
