import multer from "multer"
import path from "path"
import fs from "fs"
import crypto from "node:crypto"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const uploadDir = path.join(__dirname, "../../uploads/company")

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true })
    }
    cb(null, uploadDir)
  },

  // Un archivo por empresa y por subida. Antes se llamaba siempre "logo.ext"
  // y el destination borraba la carpeta entera, así que la empresa que subía
  // logo se llevaba por delante el de todas las demás. El sufijo aleatorio
  // además evita que el navegador siga mostrando el logo anterior cacheado.
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".png"
    const companyId = (req.params.id || "empresa").replace(/[^a-zA-Z0-9-]/g, "")
    const suffix = crypto.randomBytes(4).toString("hex")
    cb(null, `${companyId}-${suffix}${ext}`)
  }
})

// Solo imágenes: este endpoint sirve para el logo, y lo que se suba aquí
// acaba embebido en el login y en las facturas.
function fileFilter(req, file, cb) {
  if (/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.mimetype)) {
    cb(null, true)
  } else {
    cb(new Error("El logo debe ser una imagen (PNG, JPG, WEBP o SVG)"))
  }
}

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 2 * 1024 * 1024 }
})

/** Borra el logo anterior de una empresa, si vivía en nuestra carpeta. */
export function removeCompanyLogo(logoUrl) {
  if (!logoUrl || !logoUrl.startsWith("/uploads/company/")) return
  fs.unlink(path.join(uploadDir, path.basename(logoUrl)), () => {})
}
