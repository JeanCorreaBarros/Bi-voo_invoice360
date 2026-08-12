/**
 * Resolución de la empresa a partir del subdominio.
 *
 * `empresademo.dominio.com` -> slug "empresademo". El dominio raíz sale de
 * NEXT_PUBLIC_ROOT_DOMAIN para que el mismo código sirva en local
 * (`empresademo.localhost:3000`) y en producción sin tocar nada.
 */

export interface TenantBranding {
  slug: string
  appName: string
  businessName: string
  logoUrl: string | null
  primaryColor: string | null
}

export const DEFAULT_APP_NAME = "Bi360"

export function getRootDomain(): string {
  return (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000").toLowerCase()
}

/**
 * Slug del subdominio actual, o null si estamos en el dominio raíz (donde
 * vive el panel de SUPER_ADMIN). Devuelve null también en el servidor: los
 * componentes que dependen de esto se hidratan en el cliente.
 */
export function getTenantSlug(): string | null {
  if (typeof window === "undefined") return null
  return parseTenantSlug(window.location.host)
}

export function parseTenantSlug(host: string): string | null {
  const normalizedHost = host.toLowerCase()
  const rootDomain = getRootDomain()

  if (normalizedHost === rootDomain) return null
  if (!normalizedHost.endsWith(`.${rootDomain}`)) return null

  const slug = normalizedHost.slice(0, -(rootDomain.length + 1))

  // Solo un nivel de subdominio: "a.b.dominio.com" no es una empresa.
  // "www" es el dominio raíz por otro nombre, no un tenant.
  if (!slug || slug.includes(".") || slug === "www") return null

  return slug
}

/**
 * Misma normalización que aplica el backend en lib/tenantSlug.js. Se
 * duplica para poder mostrar el slug definitivo mientras se escribe, en vez
 * de esperar a que el servidor lo corrija al guardar.
 */
export function slugifySubdomain(text: string): string {
  return (text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "")
}

// Espejo de NOISE_WORDS / suggestSubdomain en api/src/lib/tenantSlug.js.
// Si cambia una, cambia la otra: el backend es el que manda, esto solo
// adelanta el resultado mientras se escribe.
const NOISE_WORDS = new Set([
  "sas", "sa", "s", "a", "as", "ltda", "ltd", "limitada", "eu", "sca", "scs",
  "cia", "compania", "company", "corp", "inc", "llc", "group", "grupo",
  "y", "e", "de", "del", "la", "las", "el", "los", "and",
])

const SUGGESTED_MAX_LENGTH = 24
const SUGGESTED_MIN_WORDS = 2

/**
 * Sugerencia corta de subdominio a partir de la razón social, sin la forma
 * jurídica ni conectores. "Distribuidora Nacional de Productos SAS" ->
 * "distribuidora-nacional".
 */
export function suggestSubdomain(businessName: string): string {
  const normalized = slugifySubdomain(businessName)
  if (!normalized) return ""

  const words = normalized.split("-").filter(Boolean)
  const meaningful = words.filter((word) => !NOISE_WORDS.has(word))
  const source = meaningful.length > 0 ? meaningful : words

  const picked: string[] = []
  for (const word of source) {
    const candidateLength = [...picked, word].join("-").length
    if (picked.length >= SUGGESTED_MIN_WORDS && candidateLength > SUGGESTED_MAX_LENGTH) break
    picked.push(word)
  }

  return picked.join("-").slice(0, 40).replace(/-+$/g, "")
}

/** URL completa de acceso de una empresa, para mostrarla o enlazarla. */
export function buildTenantUrl(slug: string): string {
  const rootDomain = getRootDomain()
  const protocol = rootDomain.startsWith("localhost") ? "http" : "https"
  return `${protocol}://${slug}.${rootDomain}`
}

/**
 * Branding del login. Endpoint público: se llama antes de autenticar.
 * Devuelve null si el subdominio no corresponde a ninguna empresa activa,
 * para poder distinguir "no existe" de "todavía cargando".
 */
export async function fetchTenantBranding(slug: string): Promise<TenantBranding | null> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL

  try {
    const response = await fetch(`${apiUrl}public/tenants/${encodeURIComponent(slug)}`)
    if (!response.ok) return null

    const body = await response.json()
    const data = body?.data
    if (!data) return null

    return { ...data, logoUrl: resolveAssetUrl(data.logoUrl) }
  } catch {
    return null
  }
}

/**
 * Los logos se guardan como ruta relativa ("/uploads/company/x.png") y los
 * sirve la API, no el front. En subdominio son orígenes distintos, así que
 * hay que anteponer el origen de la API.
 */
export function resolveAssetUrl(url: string | null): string | null {
  if (!url) return null
  if (url.startsWith("http://") || url.startsWith("https://")) return url

  const apiUrl = process.env.NEXT_PUBLIC_API_URL
  if (!apiUrl) return url

  try {
    return new URL(url, new URL(apiUrl).origin).toString()
  } catch {
    return url
  }
}
