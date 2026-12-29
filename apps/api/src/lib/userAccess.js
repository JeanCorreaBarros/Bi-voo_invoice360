import { getTenantClient } from './db.js'

// Permisos vigentes de un usuario de empresa. El token los lleva desde el
// login y dura horas: si solo se mirara el token, un usuario desactivado o un
// rol recortado seguirían entrando hasta que venciera.
const TTL_MS = 15_000
const cache = new Map()

export const clearUserAccess = () => cache.clear()

export async function getUserAccess(companyId, userId) {
  const key = `${companyId}:${userId}`
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value

  const db = await getTenantClient(companyId)
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      active: true,
      roles: { select: { role: { select: { name: true, permissions: { select: { permission: { select: { code: true } } } } } } } }
    }
  })
  const value = {
    active: Boolean(user?.active),
    roles: user?.roles.map((r) => r.role.name) ?? [],
    permissions: [...new Set(user?.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)) ?? [])]
  }
  if (cache.size > 5000) cache.clear()
  cache.set(key, { value, expires: Date.now() + TTL_MS })
  return value
}
