import { platformDb } from './db.js'
import { CORE_MODULE_CODES, normalizeModules } from './modules.js'

// Estados que dan derecho a usar los módulos contratados. PAST_DUE sigue
// dentro a propósito: un pago atrasado no debe cortarle la operación a un
// cliente de un día para otro; para eso está SUSPENDED, que es una decisión
// explícita del SUPER_ADMIN.
const ENTITLED_STATUSES = new Set(['TRIAL', 'ACTIVE', 'PAST_DUE'])

// companyId -> { modules, expiresAt }. Se consulta en cada request de tenant,
// así que se cachea unos segundos en vez de pegarle a platform cada vez.
const cache = new Map()
const CACHE_TTL_MS = 30_000

export function invalidateCompanyModules(companyId) {
  if (companyId) cache.delete(companyId)
  else cache.clear()
}

/**
 * Módulos a los que tiene derecho una empresa: los de su plan más los extras
 * sueltos. Si está suspendida o cancelada solo le quedan los core, para que
 * pueda entrar a ver su estado pero no operar.
 */
export async function getCompanyModules(companyId) {
  const cached = cache.get(companyId)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.modules
  }

  const company = await platformDb.company.findUnique({
    where: { id: companyId },
    include: { plan: true }
  })

  if (!company) return []

  const modules = ENTITLED_STATUSES.has(company.subscription)
    ? normalizeModules([...(company.plan?.modules ?? []), ...company.extraModules])
    : [...CORE_MODULE_CODES]

  cache.set(companyId, { modules, expiresAt: Date.now() + CACHE_TTL_MS })
  return modules
}

/**
 * Exige que la empresa tenga contratado `moduleCode`. Va después de `auth`.
 *
 * Las cuentas de plataforma (sin empresa) no pasan por aquí: no operan datos
 * de negocio, sus rutas propias van con hasPermission('company.manage').
 */
export const requireModule = (moduleCode) => requireAnyModule(moduleCode)

/** Basta con uno: el catálogo de servicios lo usa quien factura, aunque no tenga Inventario. */
export function requireAnyModule(...codes) {
  return async (req, res, next) => {
    if (!req.tenantId) {
      return res.status(403).json({ message: 'User is not associated with a company' })
    }

    try {
      const modules = await getCompanyModules(req.tenantId)

      if (!codes.some((code) => modules.includes(code))) {
        return res.status(403).json({
          message: 'Este módulo no está incluido en el plan de tu empresa',
          module: codes[0],
          code: 'MODULE_NOT_IN_PLAN'
        })
      }

      req.companyModules = modules
      next()
    } catch (error) {
      res.status(500).json({ message: error.message })
    }
  }
}
