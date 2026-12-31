import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import { signToken } from '../utils/jwt.js'
import { platformDb, getTenantClient } from '../lib/db.js'
import { findActiveCompanyBySlug } from '../lib/tenantSlug.js'
import { rememberWebAddress } from '../modules/passwordReset/passwordReset.service.js'
import { assertPassword } from '../modules/users/user.service.js'
import { getCompanyModules } from '../lib/subscription.js'
import { sellsOf } from '../modules/company/company.service.js'
import { withLegacyPermissions } from '../lib/platformPermissions.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const AVATAR_DIR = path.resolve(__dirname, '../../uploads/avatars')

// El subdominio desde el que se está intentando entrar. Lo pone el
// middleware del front a partir del Host; en peticiones directas (curl,
// tests) puede venir en el body.
function readTenantSlug(req) {
  return req.headers['x-tenant-slug'] || req.body?.tenantSlug || null
}

/**
 * Resuelve a qué empresa pertenece el intento de login.
 *
 * Con subdominio la respuesta es exacta. Sin subdominio se cae al
 * comportamiento anterior (buscar por email), que solo es concluyente si ese
 * correo existe en una única empresa: desde que la clave del directorio es
 * (email, companyId) puede estar repetido, y ahí hace falta la URL.
 */
async function resolveDirectoryEntry(email, slug) {
  if (slug) {
    const company = await findActiveCompanyBySlug(slug)
    if (!company) return { error: 'Empresa no encontrada' }

    const entry = await platformDb.tenantUserDirectory.findUnique({
      where: { email_companyId: { email, companyId: company.id } }
    })

    return entry ? { entry } : { error: 'Invalid credentials' }
  }

  const entries = await platformDb.tenantUserDirectory.findMany({ where: { email } })

  if (entries.length === 0) return { error: 'Invalid credentials' }
  if (entries.length > 1) {
    return { error: 'Este correo pertenece a varias empresas. Ingresa desde la URL de tu empresa.' }
  }

  return { entry: entries[0] }
}

export async function login(req, res) {
  const { email, password } = req.body
  const tenantSlug = readTenantSlug(req)

  // 1) ¿Es una cuenta de plataforma (SUPER_ADMIN)? Vive en la BD platform,
  //    no pertenece a ninguna empresa. Solo puede entrar por el dominio raíz:
  //    en el subdominio de una empresa no tiene nada que hacer, y dejarlo
  //    pasar convertiría cada login de tenant en una superficie de ataque
  //    contra la cuenta más privilegiada de la plataforma.
  const platformUser = tenantSlug
    ? null
    : await platformDb.platformUser.findUnique({ where: { email }, include: { role: true } })

  if (platformUser) {
    if (!platformUser.active) {
      return res.status(401).json({ message: 'Invalid credentials' })
    }

    const valid = await bcrypt.compare(password, platformUser.password)
    if (!valid) {
      return res.status(401).json({ message: 'Invalid credentials' })
    }

    await rememberWebAddress(req.headers.origin)

    // Sin rol (no debería pasar tras seedPlatformRoles, pero por si acaso)
    // entra sin ningún permiso en vez de con todos.
    const roles = platformUser.role ? [platformUser.role.name] : []
    const permissions = withLegacyPermissions(platformUser.role?.permissions ?? [])

    const token = signToken({ id: platformUser.id, companyId: null, roles, permissions })
    const { password: _, role: __, ...userWithoutPassword } = platformUser

    return res.json({
      token,
      user: { ...userWithoutPassword, companyId: null, roles, permissions }
    })
  }

  // 2) Usuario de una empresa: la BD platform solo dice a qué empresa
  //    pertenece; los datos de login (password, roles) viven en la BD del tenant.
  const { entry: directoryEntry, error } = await resolveDirectoryEntry(email, tenantSlug)

  if (!directoryEntry) {
    return res.status(401).json({ message: error })
  }

  const db = await getTenantClient(directoryEntry.companyId)

  const user = await db.user.findUnique({
    where: { email },
    include: {
      roles: {
        include: {
          role: {
            include: {
              permissions: {
                include: { permission: true }
              }
            }
          }
        }
      }
    }
  })

  if (!user || !user.active) {
    return res.status(401).json({ message: 'Invalid credentials' })
  }

  const valid = await bcrypt.compare(password, user.password)
  if (!valid) {
    return res.status(401).json({ message: 'Invalid credentials' })
  }

  const roles = user.roles.map(r => r.role.name)

  const permissions = user.roles.flatMap(r =>
    r.role.permissions.map(p => p.permission.code)
  )

  // El slug viaja dentro del token para que `auth` pueda rechazar un token de
  // la empresa A presentado desde el subdominio de la empresa B.
  const company = await platformDb.company.findUnique({
    where: { id: directoryEntry.companyId }
  })

  // Módulos contratados: el menú del front se arma con esto. El backend los
  // vuelve a verificar en cada ruta, así que esto es para la interfaz, no
  // es donde se aplica la restricción.
  const modules = await getCompanyModules(directoryEntry.companyId)

  const token = signToken({
    id: user.id,
    companyId: directoryEntry.companyId,
    companySlug: company?.slug ?? null,
    roles,
    permissions
  })

  // Quitamos el password antes de enviar
  const { password: _, ...userWithoutPassword } = user

  res.json({
    token,
    user: {
      ...userWithoutPassword,
      companyId: directoryEntry.companyId,
      companySlug: company?.slug ?? null,
      appName: company?.appName || 'Bi360',
      modules,
      sells: await sellsOf(await getTenantClient(directoryEntry.companyId)),
      roles,
      permissions
    }
  })
}

// Resuelve el "modelo usuario" correcto según si quien llama es una cuenta
// de plataforma (sin empresa) o un usuario de una empresa (su BD de tenant).
async function resolveUserModel(req) {
  if (req.tenantId) {
    const db = await getTenantClient(req.tenantId)
    return db.user
  }
  return platformDb.platformUser
}

// Datos vigentes de la sesión. El front los pide al abrir, para que un cambio
// de rol o de plan se vea sin tener que cerrar sesión.
export async function session(req, res) {
  if (!req.tenantId) return res.json({ roles: req.user.roles, permissions: req.user.permissions })
  res.json({
    roles: req.user.roles,
    permissions: req.user.permissions,
    modules: await getCompanyModules(req.tenantId),
    sells: await sellsOf(await getTenantClient(req.tenantId))
  })
}

export async function updateProfile(req, res) {
  try {
    const { name, email } = req.body
    if (!name?.trim() || !email?.trim()) {
      return res.status(400).json({ message: 'El nombre y el correo son obligatorios' })
    }
    const userId = req.user.id
    const userModel = await resolveUserModel(req)

    const currentUser = await userModel.findUnique({ where: { id: userId } })

    const existingUser = await userModel.findFirst({
      where: { email, id: { not: userId } }
    })

    if (existingUser) {
      return res.status(400).json({ message: 'El correo electrónico ya está en uso' })
    }

    const user = await userModel.update({
      where: { id: userId },
      data: { name, email }
    })

    // Si es un usuario de empresa, el directorio de login debe reflejar el nuevo email.
    if (req.tenantId && currentUser && currentUser.email !== email) {
      await platformDb.tenantUserDirectory.update({
        where: { email_companyId: { email: currentUser.email, companyId: req.tenantId } },
        data: { email, userId }
      }).catch(() => {})
    }

    const { password: _, ...userWithoutPassword } = user
    res.json(userWithoutPassword)
  } catch (error) {
    res.status(400).json({ message: error.message })
  }
}

export async function updateAvatar(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No se envió ningún archivo' })
    }

    const userId = req.user.id
    const userModel = await resolveUserModel(req)

    const currentUser = await userModel.findUnique({ where: { id: userId } })
    if (!currentUser) {
      return res.status(404).json({ message: 'Usuario no encontrado' })
    }

    const avatarUrl = `/uploads/avatars/${req.file.filename}`

    const user = await userModel.update({
      where: { id: userId },
      data: { avatar: avatarUrl }
    })

    // Limpieza best-effort del avatar anterior (nombre único por subida, no se pisan entre sí).
    if (currentUser.avatar && currentUser.avatar.startsWith('/uploads/avatars/')) {
      const oldPath = path.join(AVATAR_DIR, path.basename(currentUser.avatar))
      fs.unlink(oldPath, () => {})
    }

    const { password: _, ...userWithoutPassword } = user
    res.json(userWithoutPassword)
  } catch (error) {
    res.status(400).json({ message: error.message })
  }
}

export async function updatePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body
    if (!currentPassword) return res.status(400).json({ message: 'Escribe tu contraseña actual' })
    assertPassword(newPassword)
    const userId = req.user.id
    const userModel = await resolveUserModel(req)

    const user = await userModel.findUnique({ where: { id: userId } })

    const valid = await bcrypt.compare(currentPassword, user.password)
    if (!valid) {
      return res.status(400).json({ message: 'La contraseña actual es incorrecta' })
    }

    const hashed = await bcrypt.hash(newPassword, 10)
    await userModel.update({
      where: { id: userId },
      data: { password: hashed }
    })

    res.json({ message: 'Contraseña actualizada correctamente' })
  } catch (error) {
    res.status(400).json({ message: error.message })
  }
}
