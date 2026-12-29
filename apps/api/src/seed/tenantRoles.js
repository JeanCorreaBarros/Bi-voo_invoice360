// Siembra los permisos base y el rol ADMIN dentro de la BD de UNA empresa.
// Se usa tanto al provisionar una empresa nueva (company.service.js) como
// desde el script standalone `npm run seed:tenant` en desarrollo.

// Hasta ahora estas pantallas no pedían permiso: cualquier usuario entraba. Al
// aparecer el permiso, los roles que ya existían lo reciben para que nadie
// pierda acceso de un día para otro; desde Roles y Permisos se les puede quitar.
// Los datos de la empresa y la numeración quedan solo para ADMIN.
const OPEN_UNTIL_NOW = [
  'customer.read', 'customer.manage',
  'supplier.read', 'supplier.manage',
  'purchase.read', 'purchase.manage',
  'receivable.read',
  'document.read', 'document.manage',
  'report.read'
]

export async function seedTenantRolesAndPermissions(tenantDb) {
  const permissionsList = [
    'user.create',
    'user.read',
    'user.update',
    'user.toggle',
    'user.change_password',

    'role.create',
    'role.read',
    'role.update',
    'role.delete',

    'invoice.create',
    'invoice.read',
    'invoice.update',
    'invoice.cancel',
    'payment.create',

    'product.create',
    'product.read',
    'product.update',
    'product.delete',
    'inventory.read',
    'inventory.adjust',
    'warehouse.manage',
    'batch.manage',

    'accounting.account.manage',
    'accounting.costcenter.manage',
    'accounting.entry.read',
    'accounting.entry.manage',
    'accounting.settings.manage',
    'accounting.audit.read',
    'openingBalance.manage',

    'pos.sell',
    'pos.shift.manage',
    'pos.manage',

    ...OPEN_UNTIL_NOW,
    'company.manage',
    'resolution.manage'
  ]

  // En una sola transacción: si se corta a la mitad, el siguiente arranque
  // vuelve a ver los permisos como nuevos y termina de repartirlos.
  await tenantDb.$transaction(async (tx) => {
    const known = new Set((await tx.permission.findMany({ select: { code: true } })).map((p) => p.code))
    const created = []
    for (const code of permissionsList.filter((c) => !known.has(c))) {
      created.push(await tx.permission.create({ data: { code } }))
    }

    const inherited = created.filter((p) => OPEN_UNTIL_NOW.includes(p.code))
    if (known.size === 0 || inherited.length === 0) return
    const roles = await tx.role.findMany({ where: { name: { not: 'ADMIN' } }, select: { id: true } })
    await tx.rolePermission.createMany({
      data: roles.flatMap((role) => inherited.map((p) => ({ roleId: role.id, permissionId: p.id }))),
      skipDuplicates: true
    })
  })

  const adminRole = await tenantDb.role.upsert({
    where: { name: 'ADMIN' },
    update: {},
    create: {
      name: 'ADMIN',
      description: 'Administrador de la empresa'
    }
  })

  const allPermissions = await tenantDb.permission.findMany()

  for (const permission of allPermissions) {
    await tenantDb.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRole.id,
          permissionId: permission.id
        }
      },
      update: {},
      create: {
        roleId: adminRole.id,
        permissionId: permission.id
      }
    })
  }

  return adminRole
}
