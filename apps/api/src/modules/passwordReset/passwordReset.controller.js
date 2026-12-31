import { parseEmail } from '../email/email.service.js'
import * as service from './passwordReset.service.js'

const answer = (res, fn) => fn().then((data) => res.json({ ok: true, data })).catch((error) => {
  const internal = error.name?.startsWith('PrismaClient')
  if (internal) console.error('[contraseña]', error)
  res.status(internal ? 500 : 400).json({ ok: false, message: internal ? 'No se pudo completar. Intenta de nuevo' : error.message })
})

/** Contesta lo mismo exista o no el correo, y sin esperar el envío: así nadie averigua quién tiene cuenta. */
export function request(req, res) {
  let email
  try { email = parseEmail(req.body?.email) } catch (error) { return res.status(400).json({ ok: false, message: error.message }) }
  res.json({ ok: true })
  service.requestReset(email, req.headers['x-tenant-slug'] || req.body?.tenantSlug || null).catch((error) => console.error('[contraseña]', error))
}

export const check = (req, res) => answer(res, () => service.checkToken(req.body?.token))
export const confirm = (req, res) => answer(res, () => service.confirmReset(req.body?.token, req.body?.password, req.ip))
