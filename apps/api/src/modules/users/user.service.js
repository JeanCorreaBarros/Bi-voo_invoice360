// src/modules/users/user.service.js
import bcrypt from 'bcryptjs'
import { platformDb } from '../../lib/db.js'
import { clearUserAccess } from '../../lib/userAccess.js'

const MIN_PASSWORD = 8

const withoutPassword = ({ password: _password, ...user }) => user

export function assertPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`La contraseña debe tener mínimo ${MIN_PASSWORD} caracteres`)
  }
}

// Nadie puede dar ni manejar más acceso del que tiene: sin esto, quien puede
// editar usuarios se asignaría ADMIN o le cambiaría la clave al administrador.
async function assertCanGrant(db, actor, roleIds) {
  const roles = await db.role.findMany({
    where: { id: { in: roleIds } },
    include: { permissions: { include: { permission: true } } }
  })
  if (roles.length !== new Set(roleIds).size) throw new Error('El rol seleccionado no existe')
  const beyond = roles.find((r) => r.permissions.some((p) => !actor.permissions.includes(p.permission.code)))
  if (beyond) throw new Error(`No puedes asignar el rol ${beyond.name}: tiene más permisos que el tuyo`)
}

async function assertCanManage(user, actor) {
  if (user.id === actor.id) return
  const beyond = user.roles.some((r) => r.role.permissions.some((p) => !actor.permissions.includes(p.permission.code)))
  if (beyond) throw new Error('No puedes modificar a este usuario: tiene más permisos que tú')
}

async function findUser(db, id) {
  const user = await db.user.findUnique({
    where: { id },
    include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } }
  })
  if (!user) throw new Error('Usuario no encontrado')
  return user
}

async function assertNotLastAdmin(db, user) {
  if (!user.active || !user.roles.some((r) => r.role.name === 'ADMIN')) return
  const others = await db.user.count({
    where: { id: { not: user.id }, active: true, roles: { some: { role: { name: 'ADMIN' } } } }
  })
  if (others === 0) throw new Error('Es el único administrador activo: primero dale el rol ADMIN a otro usuario')
}

/* =========================
   CREATE USER
   `db` es el TenantPrismaClient de la empresa (req.db): la conexión
   misma ya scopea los datos, no hace falta companyId.
========================= */
export async function createUser(db, companyId, data, actor) {
  const { name, email, password, roleIds = [] } = data

  // Antes, sin rol se creaba un ADMIN en silencio.
  if (roleIds.length === 0) throw new Error('Selecciona el rol del usuario')
  assertPassword(password)
  await assertCanGrant(db, actor, roleIds)

  const existing = await db.user.findUnique({ where: { email } })
  if (existing) {
    throw new Error('Ya existe un usuario con ese correo')
  }

  // El email solo tiene que ser único dentro de la empresa: el mismo correo
  // puede ser usuario de varias, y el subdominio decide cuál.
  const existingDirectoryEntry = await platformDb.tenantUserDirectory.findUnique({
    where: { email_companyId: { email, companyId } }
  })
  if (existingDirectoryEntry) {
    throw new Error('Ya existe un usuario con ese correo')
  }

  const hashed = await bcrypt.hash(password, 10)

  const user = await db.user.create({
    data: {
      name,
      email,
      password: hashed,
      active: true,
      roles: {
        create: roleIds.map(roleId => ({
          role: { connect: { id: roleId } }
        }))
      }
    },
    include: {
      roles: {
        include: { role: true }
      }
    }
  })

  await platformDb.tenantUserDirectory.create({
    data: { email, companyId, userId: user.id }
  })

  return withoutPassword(user)
}

/* =========================
   UPDATE USER (la contraseña, solo si viene escrita)
========================= */
export async function updateUser(db, companyId, id, data, actor) {
  const currentUser = await findUser(db, id)
  const { name, email, active, roleIds, password } = data

  await assertCanManage(currentUser, actor)
  if (roleIds) {
    if (roleIds.length === 0) throw new Error('Selecciona el rol del usuario')
    const same = roleIds.length === currentUser.roles.length && currentUser.roles.every((r) => roleIds.includes(r.roleId))
    if (!same) {
      await assertCanGrant(db, actor, roleIds)
      const keepsAdmin = currentUser.roles.some((r) => r.role.name === 'ADMIN' && roleIds.includes(r.roleId))
      if (!keepsAdmin) await assertNotLastAdmin(db, currentUser)
    }
  }
  if (active === false) await assertNotLastAdmin(db, currentUser)
  if (password) {
    if (!actor.permissions.includes('user.change_password')) throw new Error('No tienes permiso para cambiar contraseñas')
    assertPassword(password)
  }
  if (email && email !== currentUser.email && await db.user.findUnique({ where: { email } })) {
    throw new Error('Ya existe un usuario con ese correo')
  }

  const user = await db.user.update({
    where: { id },
    data: {
      name,
      email,
      active,
      password: password ? await bcrypt.hash(password, 10) : undefined,
      roles: roleIds
        ? {
            deleteMany: {},
            create: roleIds.map(roleId => ({
              role: { connect: { id: roleId } }
            }))
          }
        : undefined
    },
    include: {
      roles: {
        include: { role: true }
      }
    }
  })

  if (email && email !== currentUser.email) {
    await platformDb.tenantUserDirectory.update({
      where: { email_companyId: { email: currentUser.email, companyId } },
      data: { email, userId: id }
    })
  }

  clearUserAccess()
  return withoutPassword(user)
}

/* =========================
   CHANGE PASSWORD (ADMIN)
========================= */
export async function changePassword(db, userId, newPassword, actor) {
  await assertCanManage(await findUser(db, userId), actor)
  assertPassword(newPassword)

  const hashed = await bcrypt.hash(newPassword, 10)

  return db.user.update({
    where: { id: userId },
    data: { password: hashed }
  })
}

/* =========================
   TOGGLE ACTIVE
========================= */
export async function toggleUser(db, id, actor) {
  const user = await findUser(db, id)
  await assertCanManage(user, actor)
  await assertNotLastAdmin(db, user)

  const updated = await db.user.update({
    where: { id },
    data: { active: !user.active }
  })
  clearUserAccess()
  return withoutPassword(updated)
}

/* =========================
   LIST USERS (PAGINATED)
========================= */
export async function listUsers(db, page = 1, limit = 10) {
  const skip = (page - 1) * limit

  const [users, total] = await Promise.all([
    db.user.findMany({
      skip,
      take: limit,
      include: {
        roles: {
          include: { role: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    }),
    db.user.count()
  ])

  return {
    data: users.map(withoutPassword),
    meta: {
      total,
      page,
      lastPage: Math.ceil(total / limit)
    }
  }
}
