import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { platformDb, getTenantClient } from '../../lib/db.js'
import { findActiveCompanyBySlug } from '../../lib/tenantSlug.js'
import { clearUserAccess } from '../../lib/userAccess.js'
import { escape, parseEmail, sendFrom } from '../email/email.service.js'
import { assertPassword } from '../users/user.service.js'

// Recuperar la contraseña con un enlace que vence y sirve una sola vez. En la
// base solo queda la huella del enlace: quien la lea no puede entrar con ella.

const MINUTES = 60
const MAX_PER_HOUR = 3 // por persona, para que nadie le llene el correo a otro
const HOUR = 60 * 60 * 1000
const EXPIRED = 'Este enlace ya se usó o venció. Pide uno nuevo desde el ingreso'

const fingerprint = (token) => crypto.createHash('sha256').update(token).digest('hex')

/* ───────────── Dirección del programa ───────────── */

export const webAddress = async () => (await platformDb.platformWeb.findUnique({ where: { id: 1 } }))?.rootUrl ?? null

/**
 * Guarda la dirección desde la que entró un administrador de la plataforma.
 * Nunca se toma de quien pide el enlace: podría mandar a otra persona a una
 * página falsa.
 */
export async function rememberWebAddress(origin) {
  let url
  try { url = new URL(origin) } catch { return }
  const local = url.hostname === 'localhost'
  if (url.protocol !== 'https:' && !local) return
  const rootUrl = `${url.protocol}//${url.host.replace(/^www\./, '')}`
  const current = await webAddress()
  // Un computador de desarrollo no reemplaza la dirección de verdad.
  if (current === rootUrl || (local && current)) return
  await platformDb.platformWeb.upsert({ where: { id: 1 }, create: { id: 1, rootUrl }, update: { rootUrl } })
}

/* ───────────── Pedir el enlace ───────────── */

/** Las cuentas activas de ese correo. En la dirección de una empresa, solo la de esa empresa. */
async function accountsOf(email, slug) {
  if (!slug) {
    const user = await platformDb.platformUser.findUnique({ where: { email } })
    if (user) return user.active ? [{ company: null, user, appName: 'Bi360' }] : []
  }
  const only = slug ? await findActiveCompanyBySlug(slug) : null
  if (slug && !only) return []
  const entries = await platformDb.tenantUserDirectory.findMany({ where: { email, ...(only ? { companyId: only.id } : {}) }, take: 5 })
  const accounts = []
  for (const { companyId } of entries) {
    const company = only ?? await platformDb.company.findUnique({ where: { id: companyId } })
    if (!company?.active || !company.slug) continue
    const db = await getTenantClient(companyId)
    const user = await db.user.findUnique({ where: { email } })
    if (user?.active) accounts.push({ company, user, db, appName: company.appName || 'Bi360' })
  }
  return accounts
}

function message({ user, company, appName }, link) {
  const place = company ? `${appName} (${company.businessName})` : appName
  const intro = `Hola, ${user.name}.`
  const about = `Pidieron cambiar la contraseña de tu cuenta en ${place}.`
  const rules = `El enlace sirve una sola vez y vence en ${MINUTES} minutos.`
  const warning = 'Si no fuiste tú, no hagas nada: tu contraseña sigue igual.'
  return {
    subject: `Cambia tu contraseña de ${appName}`,
    text: [intro, about, `Ábrelo aquí: ${link}`, rules, warning].join('\n\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;max-width:560px">',
      `<p>${escape(intro)}</p><p>${escape(about)}</p>`,
      `<p><a href="${escape(link)}" style="display:inline-block;background:#0f4a7a;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Cambiar mi contraseña</a></p>`,
      `<p>${escape(rules)}</p><p>${escape(warning)}</p>`,
      `<p style="font-size:12px;color:#6b7280">Si el botón no abre, copia esta dirección en tu navegador:<br>${escape(link)}</p></div>`
    ].join('')
  }
}

/** Sale del correo de la empresa; si no tiene o falla, del de la plataforma. */
async function send(account, content) {
  const mailboxes = [
    account.db ? await account.db.emailSettings.findUnique({ where: { id: 1 } }) : null,
    await platformDb.platformEmail.findUnique({ where: { id: 1 } })
  ].filter(Boolean)
  for (const settings of mailboxes) {
    try {
      await sendFrom(settings, { from: { name: settings.fromName || account.appName, address: settings.email }, to: account.user.email, ...content })
      return true
    } catch { /* sendFrom ya dejó el motivo en el registro */ }
  }
  if (!mailboxes.length) console.error('[contraseña] No hay correo configurado, ni en la empresa ni en la plataforma')
  return false
}

export async function requestReset(rawEmail, slug) {
  const typed = parseEmail(rawEmail)
  const root = await webAddress()
  if (!root) {
    console.error('[contraseña] Falta la dirección del programa: se guarda cuando entra un administrador de la plataforma')
    return
  }
  // El ingreso distingue mayúsculas; quien escribió «Ana@» también debe poder recuperarla.
  let accounts = await accountsOf(typed, slug)
  if (!accounts.length && typed !== typed.toLowerCase()) accounts = await accountsOf(typed.toLowerCase(), slug)

  for (const account of accounts) {
    const owner = { companyId: account.company?.id ?? null, userId: account.user.id }
    if (await platformDb.passwordReset.count({ where: { ...owner, createdAt: { gte: new Date(Date.now() - HOUR) } } }) >= MAX_PER_HOUR) continue
    const token = crypto.randomBytes(32).toString('hex')
    const { id } = await platformDb.passwordReset.create({
      data: { ...owner, email: account.user.email.slice(0, 250), tokenHash: fingerprint(token), expiresAt: new Date(Date.now() + MINUTES * 60000) }
    })
    const url = new URL(root)
    if (account.company) url.host = `${account.company.slug}.${url.host}`
    // Va después de «#» para que no quede en los registros de ningún servidor.
    const sent = await send(account, message(account, `${url.origin}/recuperar#${token}`))
    // Solo vale el último enlace que llegó.
    await platformDb.passwordReset.updateMany({ where: { ...owner, usedAt: null, id: sent ? { not: id } : id }, data: { usedAt: new Date() } })
  }
}

/* ───────────── Usar el enlace ───────────── */

async function findValid(token) {
  const row = /^[0-9a-f]{64}$/.test(String(token ?? '')) && await platformDb.passwordReset.findUnique({ where: { tokenHash: fingerprint(token) } })
  if (!row || row.usedAt || row.expiresAt <= new Date()) throw new Error(EXPIRED)
  const company = row.companyId ? await platformDb.company.findUnique({ where: { id: row.companyId } }) : null
  if (row.companyId && !company?.active) throw new Error(EXPIRED)
  const db = company ? await getTenantClient(company.id) : null
  const users = db ? db.user : platformDb.platformUser
  const user = await users.findUnique({ where: { id: row.userId }, select: { id: true, email: true, active: true } })
  if (!user?.active) throw new Error(EXPIRED)
  return { row, db, users, user }
}

export async function checkToken(token) {
  const { user } = await findValid(token)
  return { email: user.email }
}

export async function confirmReset(token, password, ip) {
  assertPassword(password)
  const { row, db, users, user } = await findValid(token)
  const hashed = await bcrypt.hash(password, 10)
  // Se gasta antes de usarlo: dos ventanas a la vez no lo usan dos veces.
  const { count } = await platformDb.passwordReset.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } })
  if (!count) throw new Error(EXPIRED)
  try {
    await users.update({ where: { id: user.id }, data: { password: hashed } })
  } catch (error) {
    await platformDb.passwordReset.update({ where: { id: row.id }, data: { usedAt: null } })
    throw error
  }
  await platformDb.passwordReset.updateMany({ where: { companyId: row.companyId, userId: row.userId, usedAt: null }, data: { usedAt: new Date() } })
  clearUserAccess()
  await db?.auditLog.create({ data: { userId: user.id, action: 'UPDATE', module: 'PASSWORD_RESET', entityId: user.id, after: { correo: user.email }, ip } })
    .catch((error) => console.error('Audit error:', error))
  return { email: user.email }
}
