import pg from 'pg'
import { platformDb, getTenantClient } from '../../lib/db.js'
import { CORE_MODULE_CODES, normalizeModules } from '../../lib/modules.js'

const ENTITLED_STATUSES = new Set(['TRIAL', 'ACTIVE', 'PAST_DUE'])

/**
 * Peso en disco de cada BD de tenant, en una sola consulta al catálogo de
 * Postgres. Mucho más barato que abrir una conexión por empresa.
 */
async function getDatabaseSizes(dbNames) {
  if (dbNames.length === 0) return {}

  const client = new pg.Client({ connectionString: process.env.POSTGRES_ADMIN_URL })
  await client.connect()

  try {
    const { rows } = await client.query(
      `SELECT datname, pg_database_size(datname) AS size
       FROM pg_database
       WHERE datname = ANY($1::text[])`,
      [dbNames]
    )

    return Object.fromEntries(rows.map((r) => [r.datname, Number(r.size)]))
  } finally {
    await client.end()
  }
}

/**
 * Conteos de negocio de una empresa. Si su BD no responde se devuelve el
 * error en vez de tumbar el dashboard entero: una empresa rota no puede
 * dejar al SUPER_ADMIN sin ver las demás.
 */
async function getTenantUsage(companyId) {
  try {
    const db = await getTenantClient(companyId)

    const [users, activeUsers, invoices, customers, products, lastInvoice, logins, mail] = await Promise.all([
      db.user.count(),
      db.user.count({ where: { active: true } }),
      db.invoice.count({ where: { openingBalanceId: null } }),
      db.customer.count(),
      db.product.count({ where: { aiuConcept: null } }),
      db.invoice.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      db.user.findMany({
        select: { email: true, active: true, roles: { select: { role: { select: { name: true } } } } },
        orderBy: [{ active: 'desc' }, { email: 'asc' }]
      }),
      db.emailSettings.findUnique({ where: { id: 1 }, select: { email: true } })
    ])

    return {
      users,
      activeUsers,
      invoices,
      customers,
      products,
      lastActivityAt: lastInvoice?.createdAt ?? null,
      // Con qué correos entra su gente (primero los administradores) y desde
      // cuál le escribe la empresa a sus clientes. Nunca viaja la clave.
      logins: logins
        .map((u) => ({ email: u.email, active: u.active, admin: u.roles.some((r) => r.role.name === 'ADMIN') }))
        .sort((a, b) => Number(b.admin) - Number(a.admin)),
      senderEmail: mail?.email ?? null,
      error: null
    }
  } catch (error) {
    return {
      users: null,
      activeUsers: null,
      invoices: null,
      customers: null,
      products: null,
      lastActivityAt: null,
      logins: [],
      senderEmail: null,
      error: error.message
    }
  }
}

function resolveModules(company) {
  if (!ENTITLED_STATUSES.has(company.subscription)) return [...CORE_MODULE_CODES]
  return normalizeModules([...(company.plan?.modules ?? []), ...company.extraModules])
}

/**
 * Próxima fecha de cobro: el siguiente aniversario —mensual o anual— del día
 * en que la empresa se suscribió. Si nunca se fijó una suscripción se toma su
 * fecha de alta, que es la referencia más razonable.
 *
 * Un alta el 31 en un mes de 30 días cae en el último día real de ese mes; el
 * ancla no se pierde, así que el mes siguiente vuelve al 31.
 */
export function nextBillingDate(anchorDate, cycle, today = new Date()) {
  if (!anchorDate) return null

  const anchor = new Date(anchorDate)
  const day = anchor.getDate()

  const lastDayOf = (year, month) => new Date(year, month + 1, 0).getDate()
  const build = (year, month) => new Date(year, month, Math.min(day, lastDayOf(year, month)))

  // Medianoche de hoy: un cobro que toca hoy todavía cuenta como próximo.
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())

  if (cycle === 'ANNUAL') {
    const thisYear = build(today.getFullYear(), anchor.getMonth())
    return thisYear >= startOfToday ? thisYear : build(today.getFullYear() + 1, anchor.getMonth())
  }

  const thisMonth = build(today.getFullYear(), today.getMonth())
  return thisMonth >= startOfToday ? thisMonth : build(today.getFullYear(), today.getMonth() + 1)
}

/**
 * Panorama de todas las empresas: suscripción, consumo y actividad.
 * Solo lo consume el panel de SUPER_ADMIN.
 */
export async function getPlatformMetrics() {
  const companies = await platformDb.company.findMany({
    include: { plan: true },
    orderBy: { createdAt: 'desc' }
  })

  const sizes = await getDatabaseSizes(companies.map((c) => c.dbName))
  const usages = await Promise.all(companies.map((c) => getTenantUsage(c.id)))

  const rows = companies.map((company, index) => {
    const usage = usages[index]
    const monthlyPrice = company.plan ? Number(company.plan.monthlyPrice) : 0

    return {
      id: company.id,
      businessName: company.businessName,
      slug: company.slug,
      nit: company.nit,
      active: company.active,
      isDemo: company.isDemo,
      createdAt: company.createdAt,

      plan: company.plan
        ? { id: company.plan.id, code: company.plan.code, name: company.plan.name, monthlyPrice, currency: company.plan.currency }
        : null,
      subscription: company.subscription,
      billingCycle: company.billingCycle,
      subscribedAt: company.subscribedAt,
      nextBillingDate: nextBillingDate(company.subscribedAt ?? company.createdAt, company.billingCycle),
      // Lo que se le cobra en esa fecha: en anual son doce mensualidades
      // juntas. El MRR de arriba sigue contando el precio mensual, para
      // poder comparar empresas de distinto ciclo.
      nextChargeAmount: company.billingCycle === 'ANNUAL' ? monthlyPrice * 12 : monthlyPrice,
      modules: resolveModules(company),
      extraModules: company.extraModules,

      dbSizeBytes: sizes[company.dbName] ?? null,
      ...usage
    }
  })

  // El MRR solo cuenta lo que de verdad factura: una empresa desactivada,
  // suspendida, cancelada o de demostración no entra.
  const billable = rows.filter(
    (r) => r.active && !r.isDemo && (r.subscription === 'ACTIVE' || r.subscription === 'PAST_DUE')
  )

  return {
    totals: {
      companies: rows.length,
      activeCompanies: rows.filter((r) => r.active).length,
      demoCompanies: rows.filter((r) => r.isDemo).length,
      pastDue: rows.filter((r) => r.subscription === 'PAST_DUE').length,
      suspended: rows.filter((r) => r.subscription === 'SUSPENDED').length,
      mrr: billable.reduce((sum, r) => sum + (r.plan?.monthlyPrice ?? 0), 0),
      users: rows.reduce((sum, r) => sum + (r.users ?? 0), 0),
      invoices: rows.reduce((sum, r) => sum + (r.invoices ?? 0), 0),
      dbSizeBytes: rows.reduce((sum, r) => sum + (r.dbSizeBytes ?? 0), 0)
    },
    companies: rows
  }
}
