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

// Permisos nuevos que reciben los roles que ya podían facturar: quien factura
// también cotiza y despacha. No les abre nada que no pudieran hacer con una factura.
const WITH_INVOICING = ['salesDocument.read', 'salesDocument.manage', 'deliveryNote.manage']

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

    // Los sueldos son privados: solo nacen en ADMIN y él decide a quién dárselos.
    'payroll.read',
    'payroll.manage',
    'payroll.approve',
    'commission.manage',

    'pos.sell',
    'pos.shift.manage',
    'pos.manage',

    ...OPEN_UNTIL_NOW,
    ...WITH_INVOICING,
    'company.manage',
    'resolution.manage'
  ]

  // En una sola transacción: si se corta a la mitad, el siguiente arranque
  // vuelve a ver los permisos como nuevos y termina de repartirlos.
  await tenantDb.$transaction(async (tx) => {
    const known = new Set((await tx.permission.findMany({ select: { code: true } })).map((p) => p.code))
    const missing = permissionsList.filter((c) => !known.has(c))
    // skipDuplicates: si dos copias del servidor arrancan a la vez, ninguna se cae.
    await tx.permission.createMany({ data: missing.map((code) => ({ code })), skipDuplicates: true })
    const created = await tx.permission.findMany({ where: { code: { in: missing } } })

    if (known.size === 0) return
    const inherit = async (codes, where) => {
      const permissions = created.filter((p) => codes.includes(p.code))
      if (permissions.length === 0) return
      const roles = await tx.role.findMany({ where: { name: { not: 'ADMIN' }, ...where }, select: { id: true } })
      await tx.rolePermission.createMany({
        data: roles.flatMap((role) => permissions.map((p) => ({ roleId: role.id, permissionId: p.id }))),
        skipDuplicates: true
      })
    }
    await inherit(OPEN_UNTIL_NOW)
    await inherit(WITH_INVOICING, { permissions: { some: { permission: { code: 'invoice.create' } } } })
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

  await tenantDb.rolePermission.createMany({
    data: allPermissions.map((p) => ({ roleId: adminRole.id, permissionId: p.id })),
    skipDuplicates: true
  })

  return adminRole
}
