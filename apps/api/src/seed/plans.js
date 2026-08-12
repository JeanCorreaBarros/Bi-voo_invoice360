import { platformDb } from '../lib/db.js'
import { MODULE_CODES, normalizeModules } from '../lib/modules.js'

// Planes de ejemplo. Los precios son un punto de partida: el SUPER_ADMIN los
// edita desde el panel. Solo se crean si no existen; nunca se pisan, para no
// deshacer cambios hechos desde la app en cada arranque del servidor.
const DEFAULT_PLANS = [
  {
    code: 'basico',
    name: 'Básico',
    description: 'Facturación e inventario para empezar a operar.',
    monthlyPrice: 89000,
    modules: ['invoicing', 'inventory', 'reports']
  },
  {
    code: 'pro',
    name: 'Pro',
    description: 'Operación completa: compras, cartera y punto de venta.',
    monthlyPrice: 189000,
    modules: ['invoicing', 'inventory', 'pos', 'purchases', 'receivables', 'documents', 'reports']
  },
  {
    code: 'premium',
    name: 'Premium',
    description: 'Todo incluido, con contabilidad, tesorería y asistente de IA.',
    monthlyPrice: 349000,
    modules: MODULE_CODES
  }
]

/**
 * Siembra los planes por defecto y asegura que toda empresa tenga uno.
 *
 * Las empresas que ya existían quedan en Premium: nacieron sin restricción de
 * módulos y bajarlas de plan al activar el cobro les quitaría accesos que hoy
 * usan. Cambiarlas de plan es una decisión comercial, no una migración.
 */
export async function seedPlans() {
  for (const plan of DEFAULT_PLANS) {
    await platformDb.plan.upsert({
      where: { code: plan.code },
      update: {},
      create: { ...plan, modules: normalizeModules(plan.modules) }
    })
  }

  const premium = await platformDb.plan.findUnique({ where: { code: 'premium' } })
  if (!premium) return

  // Sin tocar subscribedAt: dejarlo null hace que el cobro se ancle a la
  // fecha de alta de la empresa (ver nextBillingDate). Estampar "ahora" les
  // movería el aniversario al día en que arrancó el servidor.
  await platformDb.company.updateMany({
    where: { planId: null },
    data: { planId: premium.id }
  })
}
