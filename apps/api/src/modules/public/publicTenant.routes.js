import { Router } from 'express'
import { findActiveCompanyBySlug } from '../../lib/tenantSlug.js'

const router = Router()

/**
 * Branding del login de una empresa. SIN autenticación: lo consume la
 * pantalla de login antes de que exista sesión.
 *
 * Solo devuelve lo que ya es visible en la propia pantalla de login
 * (nombre de la app, logo, color). Nada de NIT, correos ni conteos:
 * cualquiera puede tantear subdominios y esto es la respuesta pública.
 */
router.get('/tenants/:slug', async (req, res) => {
  const company = await findActiveCompanyBySlug(req.params.slug)

  if (!company) {
    return res.status(404).json({ ok: false, message: 'Empresa no encontrada' })
  }

  res.json({
    ok: true,
    data: {
      slug: company.slug,
      appName: company.appName || 'Bi360',
      // La razón social ya es visible en cualquier factura que emita la
      // empresa; no añade exposición y sirve de título de pestaña.
      businessName: company.businessName,
      logoUrl: company.logoUrl || null,
      primaryColor: company.primaryColor || null
    }
  })
})

export default router
