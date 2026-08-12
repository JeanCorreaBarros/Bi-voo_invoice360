import { verifyToken } from '../utils/jwt.js'

export function auth(req, res, next) {
  const header = req.headers.authorization

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'No token provided' })
  }

  try {
    const token = header.split(' ')[1]
    const decoded = verifyToken(token)

    // Un token emitido en el subdominio de una empresa no vale en el de otra.
    // Sin esto, una sesión abierta en empresa-a.dominio.com seguiría operando
    // contra la API desde empresa-b.dominio.com.
    // Los tokens emitidos antes de que existiera el subdominio no llevan
    // companySlug: no hay con qué comparar, y se dejan pasar hasta que expiren.
    const requestSlug = req.headers['x-tenant-slug'] || null

    if (requestSlug && decoded.companySlug && decoded.companySlug !== requestSlug) {
      return res.status(401).json({ message: 'La sesión no corresponde a esta empresa' })
    }

    req.user = decoded
    req.tenantId = decoded.companyId ?? null
    req.tenantSlug = decoded.companySlug ?? null
    next()
  } catch (err) {
    return res.status(401).json({ message: 'Invalid token' })
  }
}
