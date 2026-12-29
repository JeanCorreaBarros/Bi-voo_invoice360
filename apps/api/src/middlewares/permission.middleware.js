const NO_PERMISSION = 'No tienes permiso para hacer esto. Pídelo al administrador de tu empresa'

export function hasPermission(permission) {
  return (req, res, next) => {
    if (!req.user?.permissions?.includes(permission)) {
      return res.status(403).json({ ok: false, message: NO_PERMISSION })
    }
    next()
  }
}

export function hasAnyPermission(...permissions) {
  return (req, res, next) => {
    const granted = req.user?.permissions ?? []
    if (!permissions.some((p) => granted.includes(p))) {
      return res.status(403).json({ ok: false, message: NO_PERMISSION })
    }
    next()
  }
}

// Cualquier cuenta de plataforma (sin empresa), sin exigir un permiso en
// particular. Es el gate general del panel de administración: qué puede
// hacer dentro de él ya lo decide cada ruta con hasPermission/hasAnyPermission.
export function requirePlatformAccount(req, res, next) {
  if (req.tenantId) {
    return res.status(403).json({ ok: false, message: NO_PERMISSION })
  }
  next()
}
