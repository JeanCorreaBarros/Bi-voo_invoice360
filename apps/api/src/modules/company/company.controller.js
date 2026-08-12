import {
  createCompanyWithAdmin,
  getCompanies,
  getCompanyById,
  updateCompany,
  deleteCompany,
  activateCompany,
  getCompanyAdmin,
  createCompanyAdmin,
  updateCompanyAdmin
} from "./company.service.js"
import { assertValidSlug, isSlugAvailable, slugifySubdomain } from "../../lib/tenantSlug.js"
import { removeCompanyLogo } from "../../middlewares/upload.js"

function canManageCompany(req) {
  return req.user.permissions?.includes("platform.companies.manage") || req.params.id === req.tenantId
}

// Crear empresa + primer usuario administrador
//
// El alta tarda decenas de segundos (CREATE DATABASE, migraciones, semillas),
// así que con ?stream=1 la respuesta es un flujo SSE que va reportando cada
// paso real. Sin el parámetro responde el JSON de siempre, para no romper a
// ningún cliente existente.
export const create = async (req, res) => {
  const { company, admin, isDemo } = req.body

  if (!company || !admin || !admin.email || !admin.password) {
    return res.status(400).json({
      ok: false,
      message: "Se requiere 'company' y 'admin' (con email y password)"
    })
  }

  if (req.query.stream !== "1") {
    try {
      const result = await createCompanyWithAdmin({ company, admin, isDemo: Boolean(isDemo) })
      return res.status(201).json({ ok: true, data: result })
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message })
    }
  }

  res.setHeader("Content-Type", "text/event-stream")
  res.setHeader("Cache-Control", "no-cache")
  res.setHeader("Connection", "keep-alive")
  // Evita que un proxy intermedio (nginx) acumule el flujo y lo entregue de golpe.
  res.setHeader("X-Accel-Buffering", "no")
  res.flushHeaders?.()

  const send = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`)

  try {
    const result = await createCompanyWithAdmin({
      company,
      admin,
      isDemo: Boolean(isDemo),
      onProgress: (progress) => send({ type: "progress", ...progress })
    })

    send({ type: "done", data: result })
  } catch (error) {
    // El estado ya es 200: el error viaja como evento, no como código HTTP.
    send({ type: "error", message: error.message })
  } finally {
    res.end()
  }
}

// ¿Está libre esta URL de acceso? Lo consulta el formulario de alta mientras
// el SUPER_ADMIN escribe, antes de intentar crear nada.
export const checkSlug = async (req, res) => {
  const raw = req.query.slug ?? ""
  const normalized = slugifySubdomain(raw)

  try {
    assertValidSlug(raw)
  } catch (error) {
    return res.json({ ok: true, data: { slug: normalized, available: false, reason: error.message } })
  }

  const available = await isSlugAvailable(normalized, { excludeCompanyId: req.query.companyId })

  res.json({
    ok: true,
    data: {
      slug: normalized,
      available,
      reason: available ? null : "Esta URL ya está en uso por otra empresa"
    }
  })
}

// Listar
export const list = async (req, res) => {
  if (req.user.permissions?.includes("platform.companies.manage")) {
    const companies = await getCompanies()
    res.json({ ok: true, data: companies })
  } else if (req.tenantId) {
    const company = await getCompanyById(req.tenantId)
    res.json({ ok: true, data: company ? [company] : [] })
  } else {
    res.status(403).json({ ok: false, message: "No tienes permiso para ver empresas" })
  }
}

// Obtener por ID
export const getById = async (req, res) => {
  try {
    if (!req.user.permissions?.includes("platform.companies.manage") && req.params.id !== req.tenantId) {
      return res.status(403).json({ ok: false, message: "No tienes permiso para ver esta empresa" })
    }

    const company = await getCompanyById(req.params.id)

    if (!company)
      return res.status(404).json({ message: "Empresa no encontrada" })

    res.json({
      ok: true,
      data: company
    })
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    })
  }
}

// Actualizar
export const update = async (req, res) => {
  try {
    if (!req.user.permissions?.includes("platform.companies.manage") && req.params.id !== req.tenantId) {
      return res.status(403).json({ ok: false, message: "No tienes permiso para editar esta empresa" })
    }

    const company = await updateCompany(req.params.id, req.body)

    res.json({
      ok: true,
      data: company
    })
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    })
  }
}

// Desactivar
export const remove = async (req, res) => {
  try {
    await deleteCompany(req.params.id)

    res.json({
      ok: true,
      message: "Empresa desactivada"
    })
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    })
  }
}


export const activate = async (req, res) => {
  try {
    await activateCompany(req.params.id)

    res.json({
      ok: true,
      message: "Empresa activada"
    })
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    })
  }
}

// Administrador de la empresa (usado por el panel de SUPER_ADMIN, que no
// tiene su propia BD y necesita cruzar a la BD del tenant vía companyId).
export const getAdmin = async (req, res) => {
  try {
    if (!canManageCompany(req)) {
      return res.status(403).json({ ok: false, message: "No tienes permiso para ver el administrador de esta empresa" })
    }

    const admin = await getCompanyAdmin(req.params.id)
    res.json({ ok: true, data: admin })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}

export const createAdmin = async (req, res) => {
  try {
    if (!canManageCompany(req)) {
      return res.status(403).json({ ok: false, message: "No tienes permiso para crear el administrador de esta empresa" })
    }

    const admin = await createCompanyAdmin(req.params.id, req.body)
    res.status(201).json({ ok: true, data: admin })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}

export const updateAdmin = async (req, res) => {
  try {
    if (!canManageCompany(req)) {
      return res.status(403).json({ ok: false, message: "No tienes permiso para editar el administrador de esta empresa" })
    }

    const current = await getCompanyAdmin(req.params.id)
    if (!current) {
      return res.status(404).json({ ok: false, message: "No hay administrador registrado para esta empresa" })
    }

    const admin = await updateCompanyAdmin(req.params.id, current.id, req.body)
    res.json({ ok: true, data: admin })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}

export const uploadLogo = async (req, res) => {
  try {
    if (!req.user.permissions?.includes("platform.companies.manage") && req.params.id !== req.tenantId) {
      return res.status(403).json({ ok: false, message: "No tienes permiso para editar esta empresa" })
    }

    const file = req.file

    if (!file) {
      return res.status(400).json({
        ok: false,
        message: "No se envió ningún archivo"
      })
    }

    const logoUrl = `/uploads/company/${file.filename}`

    // El anterior se borra después de guardar el nuevo: si el guardado falla,
    // la empresa se queda con el logo que ya tenía en vez de sin ninguno.
    const previous = await getCompanyById(req.params.id)

    const company = await updateCompany(req.params.id, {
      logo: logoUrl
    })

    if (previous?.logo && previous.logo !== logoUrl) {
      removeCompanyLogo(previous.logo)
    }

    // `company` es la fila de platform, donde el campo se llama logoUrl. El
    // formulario espera `logo` (el nombre que tiene en CompanyProfile), y sin
    // él se quedaba en blanco hasta recargar la página.
    res.json({
      ok: true,
      data: { ...company, logo: logoUrl }
    })
  } catch (error) {
    res.status(400).json({
      ok: false,
      message: error.message
    })
  }
}
