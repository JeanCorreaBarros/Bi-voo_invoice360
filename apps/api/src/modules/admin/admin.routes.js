import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { platformDb } from '../../lib/db.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasPermission, requirePlatformAccount } from '../../middlewares/permission.middleware.js'
import { splitNit, verificationDigit } from '../../lib/parties.js'
import { MODULES, normalizeModules } from '../../lib/modules.js'
import { invalidateCompanyModules } from '../../lib/subscription.js'
import { getMailbox, saveMailbox } from '../email/email.service.js'
import { rememberWebAddress, webAddress } from '../passwordReset/passwordReset.service.js'
import { getPlatformMetrics } from './metrics.service.js'
import { PLATFORM_PERMISSIONS, normalizePlatformPermissions } from '../../lib/platformPermissions.js'

const router = Router()

// Todo este módulo es de cuentas de plataforma: administra la plataforma, no
// una empresa. El permiso concreto para cada acción lo exige cada ruta.
router.use(auth, requirePlatformAccount)

// Catálogo de módulos vendibles (fuente de verdad del backend).
router.get('/modules', (req, res) => {
  res.json({ ok: true, data: MODULES })
})

router.get('/metrics', hasPermission('platform.companies.read'), async (req, res) => {
  try {
    res.json({ ok: true, data: await getPlatformMetrics() })
  } catch (error) {
    res.status(500).json({ ok: false, message: error.message })
  }
})

/* ── Fabricante del programa: la DIAN lo exige en cada tiquete POS electrónico ── */

router.get('/software-maker', hasPermission('platform.companies.manage'), async (req, res) => {
  res.json({ ok: true, data: await platformDb.softwareMaker.findUnique({ where: { id: 1 } }) })
})

router.put('/software-maker', hasPermission('platform.companies.manage'), async (req, res) => {
  const data = {}
  for (const [key, label, max] of [['personName', 'el nombre y apellido', 120], ['companyName', 'la razón social', 160], ['nit', 'el NIT', 20], ['softwareName', 'el nombre del programa', 80]]) {
    data[key] = String(req.body?.[key] ?? '').trim()
    if (!data[key] || data[key].length > max) return res.status(400).json({ ok: false, message: `Escribe ${label}` })
  }
  const { number, dv } = splitNit(data.nit.replace(/[.\s]/g, ''))
  const expected = verificationDigit(number)
  if (number.length < 6 || !expected || (dv && dv !== expected)) {
    return res.status(400).json({ ok: false, message: dv && expected ? `El dígito de verificación debería ser ${expected}. Revisa el NIT` : 'El NIT no es válido' })
  }
  data.nit = `${number}-${expected}`
  data.updatedBy = req.user.id
  try {
    res.json({ ok: true, data: await platformDb.softwareMaker.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data }) })
  } catch (error) {
    console.error('[admin] software-maker', error)
    res.status(400).json({ ok: false, message: 'No se pudo guardar' })
  }
})

/* ── Correo de la plataforma: lo usan las empresas que no han conectado el suyo ── */

router.use('/email', hasPermission('platform.companies.manage'))
const mailbox = (action) => async (req, res) => {
  try {
    res.json({ ok: true, data: await action(req), webAddress: await webAddress() })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message, needsServer: error.needsServer, server: error.server })
  }
}
router.get('/email', mailbox(() => getMailbox(platformDb.platformEmail)))
router.put('/email', mailbox(async (req) => {
  await rememberWebAddress(req.headers.origin)
  return saveMailbox(platformDb.platformEmail, req.body ?? {}, req.user.id, { name: 'Bi360', about: 'Desde este correo salen los enlaces para recuperar la contraseña.' })
}))
router.delete('/email', mailbox(async () => { await platformDb.platformEmail.deleteMany(); return null }))

/* ── Planes ── */

router.use('/plans', hasPermission('platform.plans.manage'))

router.get('/plans', async (req, res) => {
  const plans = await platformDb.plan.findMany({
    orderBy: { monthlyPrice: 'asc' },
    include: { _count: { select: { companies: true } } }
  })

  res.json({
    ok: true,
    data: plans.map((p) => ({ ...p, monthlyPrice: Number(p.monthlyPrice), companies: p._count.companies }))
  })
})

router.post('/plans', async (req, res) => {
  try {
    const { code, name, description, monthlyPrice, currency, modules } = req.body

    if (!code || !name) {
      return res.status(400).json({ ok: false, message: 'El plan necesita código y nombre' })
    }

    const plan = await platformDb.plan.create({
      data: {
        code,
        name,
        description: description || null,
        monthlyPrice: monthlyPrice ?? 0,
        currency: currency || 'COP',
        modules: normalizeModules(modules)
      }
    })

    res.status(201).json({ ok: true, data: { ...plan, monthlyPrice: Number(plan.monthlyPrice) } })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

router.put('/plans/:id', async (req, res) => {
  try {
    const { name, description, monthlyPrice, currency, modules, active } = req.body

    const plan = await platformDb.plan.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(monthlyPrice !== undefined ? { monthlyPrice } : {}),
        ...(currency !== undefined ? { currency } : {}),
        ...(modules !== undefined ? { modules: normalizeModules(modules) } : {}),
        ...(active !== undefined ? { active } : {})
      }
    })

    // Cambiar los módulos de un plan cambia los accesos de todas sus empresas.
    invalidateCompanyModules()

    res.json({ ok: true, data: { ...plan, monthlyPrice: Number(plan.monthlyPrice) } })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

router.delete('/plans/:id', async (req, res) => {
  try {
    const inUse = await platformDb.company.count({ where: { planId: req.params.id } })
    if (inUse > 0) {
      return res.status(400).json({
        ok: false,
        message: `No se puede eliminar: ${inUse} empresa(s) tienen este plan asignado`
      })
    }

    await platformDb.plan.delete({ where: { id: req.params.id } })
    res.json({ ok: true, message: 'Plan eliminado' })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

/* ── Cuentas de plataforma ──
 *
 * Son las que administran la plataforma (crear empresas, planes, soporte). No
 * pertenecen a ninguna empresa y viven en la BD de control-plane, aparte de
 * los usuarios de cada tenant. Un usuario de empresa nunca aparece aquí, ni
 * al revés.
 */

router.use('/platform-users', hasPermission('platform.users.manage'))
router.use('/platform-roles', hasPermission('platform.users.manage'))

const PLATFORM_USER_FIELDS = {
  id: true,
  name: true,
  email: true,
  active: true,
  avatar: true,
  createdAt: true,
  roleId: true,
  role: { select: { id: true, code: true, name: true } }
}

async function assertRoleExists(roleId) {
  if (roleId === undefined || roleId === null) return null
  const role = await platformDb.platformRole.findUnique({ where: { id: roleId } })
  if (!role) throw new Error('El rol seleccionado no existe')
  return role
}

router.get('/platform-users', async (req, res) => {
  const users = await platformDb.platformUser.findMany({
    select: PLATFORM_USER_FIELDS,
    orderBy: { createdAt: 'asc' }
  })

  res.json({ ok: true, data: users })
})

router.post('/platform-users', async (req, res) => {
  try {
    const { name, email, password, roleId } = req.body

    if (!name || !email || !password) {
      return res.status(400).json({ ok: false, message: 'Nombre, correo y contraseña son obligatorios' })
    }

    if (password.length < 8) {
      return res.status(400).json({ ok: false, message: 'La contraseña debe tener al menos 8 caracteres' })
    }

    const existing = await platformDb.platformUser.findUnique({ where: { email } })
    if (existing) {
      return res.status(400).json({ ok: false, message: 'Ya existe una cuenta de plataforma con ese correo' })
    }

    await assertRoleExists(roleId)

    const user = await platformDb.platformUser.create({
      data: {
        name,
        email,
        password: await bcrypt.hash(password, 10),
        active: true,
        ...(roleId ? { roleId } : {})
      },
      select: PLATFORM_USER_FIELDS
    })

    res.status(201).json({ ok: true, data: user })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

router.put('/platform-users/:id', async (req, res) => {
  try {
    const { name, email, password, active, roleId } = req.body
    const target = await platformDb.platformUser.findUnique({ where: { id: req.params.id } })

    if (!target) {
      return res.status(404).json({ ok: false, message: 'Cuenta no encontrada' })
    }

    if (password !== undefined && password && password.length < 8) {
      return res.status(400).json({ ok: false, message: 'La contraseña debe tener al menos 8 caracteres' })
    }

    if (email && email !== target.email) {
      const existing = await platformDb.platformUser.findUnique({ where: { email } })
      if (existing) {
        return res.status(400).json({ ok: false, message: 'Ya existe una cuenta de plataforma con ese correo' })
      }
    }

    // Nadie puede dejarse a sí mismo fuera: perdería el acceso en el acto y no
    // tendría desde dónde revertirlo.
    if (active === false && target.id === req.user.id) {
      return res.status(400).json({ ok: false, message: 'No puedes desactivar tu propia cuenta' })
    }

    // Ni dejar la plataforma sin ninguna cuenta capaz de entrar.
    if (active === false && target.active) {
      const activos = await platformDb.platformUser.count({ where: { active: true } })
      if (activos <= 1) {
        return res.status(400).json({
          ok: false,
          message: 'Debe quedar al menos una cuenta de plataforma activa'
        })
      }
    }

    const nextRole = roleId !== undefined ? await assertRoleExists(roleId) : null

    // Ni quitarse a sí mismo el permiso que administra cuentas: se quedaría
    // sin forma de revertirlo.
    if (roleId !== undefined && target.id === req.user.id && !nextRole?.permissions?.includes('platform.users.manage')) {
      return res.status(400).json({ ok: false, message: 'No puedes quitarte a ti mismo el permiso de administrar cuentas' })
    }

    const user = await platformDb.platformUser.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(email !== undefined ? { email } : {}),
        ...(active !== undefined ? { active } : {}),
        ...(roleId !== undefined ? { roleId: roleId || null } : {}),
        ...(password ? { password: await bcrypt.hash(password, 10) } : {})
      },
      select: PLATFORM_USER_FIELDS
    })

    res.json({ ok: true, data: user })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

/* ── Roles de plataforma ──
 *
 * Definen qué puede hacer cada cuenta de plataforma. Los de sistema (admin,
 * soporte) no se pueden borrar; el de admin además se re-siembra completo en
 * cada arranque (ver seed/platformRoles.js), así que editar sus permisos
 * aquí no tiene efecto duradero.
 */

router.get('/platform-permissions', (req, res) => {
  res.json({ ok: true, data: PLATFORM_PERMISSIONS })
})

router.get('/platform-roles', async (req, res) => {
  const roles = await platformDb.platformRole.findMany({
    include: { _count: { select: { users: true } } },
    orderBy: { createdAt: 'asc' }
  })

  res.json({ ok: true, data: roles.map((r) => ({ ...r, usersCount: r._count.users })) })
})

router.post('/platform-roles', async (req, res) => {
  try {
    const { code, name, description, permissions } = req.body

    if (!code || !name) {
      return res.status(400).json({ ok: false, message: 'El rol necesita código y nombre' })
    }

    const existing = await platformDb.platformRole.findUnique({ where: { code } })
    if (existing) {
      return res.status(400).json({ ok: false, message: 'Ya existe un rol con ese código' })
    }

    const role = await platformDb.platformRole.create({
      data: {
        code,
        name,
        description: description || null,
        permissions: normalizePlatformPermissions(permissions),
        system: false
      }
    })

    res.status(201).json({ ok: true, data: role })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

router.put('/platform-roles/:id', async (req, res) => {
  try {
    const { name, description, permissions } = req.body
    const target = await platformDb.platformRole.findUnique({ where: { id: req.params.id } })

    if (!target) {
      return res.status(404).json({ ok: false, message: 'Rol no encontrado' })
    }

    // El rol admin se re-siembra completo en cada arranque: editar sus
    // permisos aquí se perdería en el próximo despliegue sin avisar.
    if (target.code === 'admin' && permissions !== undefined) {
      return res.status(400).json({
        ok: false,
        message: 'El rol Administrador siempre tiene todos los permisos y no se puede editar'
      })
    }

    const role = await platformDb.platformRole.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(permissions !== undefined ? { permissions: normalizePlatformPermissions(permissions) } : {})
      }
    })

    res.json({ ok: true, data: role })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

router.delete('/platform-roles/:id', async (req, res) => {
  try {
    const target = await platformDb.platformRole.findUnique({ where: { id: req.params.id } })
    if (!target) {
      return res.status(404).json({ ok: false, message: 'Rol no encontrado' })
    }

    if (target.system) {
      return res.status(400).json({ ok: false, message: 'Los roles de sistema no se pueden eliminar' })
    }

    const inUse = await platformDb.platformUser.count({ where: { roleId: req.params.id } })
    if (inUse > 0) {
      return res.status(400).json({
        ok: false,
        message: `No se puede eliminar: ${inUse} cuenta(s) tienen este rol asignado`
      })
    }

    await platformDb.platformRole.delete({ where: { id: req.params.id } })
    res.json({ ok: true, message: 'Rol eliminado' })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

/* ── Suscripción de una empresa ── */

router.put('/companies/:id/subscription', hasPermission('platform.plans.manage'), async (req, res) => {
  try {
    const { planId, subscription, billingCycle, subscribedAt, extraModules } = req.body

    if (billingCycle !== undefined && !['MONTHLY', 'ANNUAL'].includes(billingCycle)) {
      return res.status(400).json({ ok: false, message: 'El ciclo de cobro debe ser MONTHLY o ANNUAL' })
    }

    const current = await platformDb.company.findUnique({ where: { id: req.params.id } })
    if (!current) {
      return res.status(404).json({ ok: false, message: 'Empresa no encontrada' })
    }

    const company = await platformDb.company.update({
      where: { id: req.params.id },
      data: {
        ...(planId !== undefined ? { planId: planId || null } : {}),
        ...(subscription !== undefined ? { subscription } : {}),
        ...(billingCycle !== undefined ? { billingCycle } : {}),
        ...(extraModules !== undefined ? { extraModules: normalizeModules(extraModules) } : {}),
        // La fecha de anclaje del cobro es editable, pero no se pisa sola al
        // cambiar de plan: mover el aniversario altera cuándo se le cobra al
        // cliente y tiene que ser una decisión explícita.
        ...(subscribedAt !== undefined
          ? { subscribedAt: subscribedAt ? new Date(subscribedAt) : null }
          : current.subscribedAt
            ? {}
            : { subscribedAt: current.createdAt })
      },
      include: { plan: true }
    })

    invalidateCompanyModules(company.id)

    res.json({ ok: true, data: company })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
})

export default router
