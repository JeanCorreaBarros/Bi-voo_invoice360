import { Router } from "express"
import * as controller from "./company.controller.js"
import { upload } from "../../middlewares/upload.js"
import { auth } from "../../middlewares/auth.middleware.js"
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'

const router = Router()

// Quitamos la restricción global de SUPER_ADMIN para que los tenants puedan ver y editar su propia empresa
router.use(auth)

router.post("/", hasPermission("platform.companies.manage"), controller.create)
router.get("/", controller.list)
// Antes de "/:id" para que "slug-check" no se lea como un id de empresa.
router.get("/slug-check", hasPermission("platform.companies.manage"), controller.checkSlug)
router.get("/:id", controller.getById)
router.put("/:id", hasAnyPermission('company.manage', 'platform.companies.manage'), controller.update)
router.delete("/:id", hasPermission("platform.companies.manage"), controller.remove)
router.patch("/:id/activate", hasPermission("platform.companies.manage"), controller.activate)

// El administrador de la empresa se maneja desde la plataforma; dentro de la
// empresa, los usuarios tienen su propia pantalla con sus permisos.
router.get("/:id/admin", hasPermission('platform.companies.manage'), controller.getAdmin)
router.post("/:id/admin", hasPermission('platform.companies.manage'), controller.createAdmin)
router.put("/:id/admin", hasPermission('platform.companies.manage'), controller.updateAdmin)
router.patch(
  "/:id/logo",
  hasAnyPermission('company.manage', 'platform.companies.manage'), upload.single("logo"),
  controller.uploadLogo
)

export default router
