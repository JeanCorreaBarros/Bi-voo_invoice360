import { platformDb } from './db.js'

// Subdominios que no puede tomar ninguna empresa: o los usa la plataforma,
// o son convenciones de infraestructura que romperían el ruteo.
export const RESERVED_SLUGS = new Set([
  'www', 'api', 'app', 'admin', 'auth', 'login', 'static', 'assets',
  'cdn', 'mail', 'smtp', 'ftp', 'public', 'docs', 'status', 'support',
  'help', 'blog', 'demo', 'test', 'dev', 'staging'
])

// Etiqueta DNS válida: minúsculas/dígitos/guiones, sin guion al inicio o
// final, 3-40 caracteres. El límite real de DNS es 63; acortamos para dejar
// margen y que la URL siga siendo legible.
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/

export function slugifySubdomain(text) {
  return (text ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita tildes
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

// Formas jurídicas y conectores: no distinguen a una empresa de otra, así que
// no aportan nada a la URL. "sas" incluye el caso ya normalizado de "S.A.S.",
// que slugifySubdomain deja como "s-a-s" -> tokens sueltos "s","a","s".
const NOISE_WORDS = new Set([
  'sas', 'sa', 's', 'a', 'as', 'ltda', 'ltd', 'limitada', 'eu', 'sca', 'scs',
  'cia', 'compania', 'company', 'corp', 'inc', 'llc', 'group', 'grupo',
  'y', 'e', 'de', 'del', 'la', 'las', 'el', 'los', 'and'
])

// Objetivo de longitud de la sugerencia. No es un límite duro: primero se
// garantizan dos palabras, porque una sola suele ser demasiado genérica
// ("inversiones"); a partir de ahí el largo manda.
const SUGGESTED_MAX_LENGTH = 24
const SUGGESTED_MIN_WORDS = 2

/**
 * Sugerencia de subdominio a partir de la razón social: corta, legible y
 * sin la forma jurídica. "Distribuidora Nacional de Productos SAS" ->
 * "distribuidora-nacional". Es solo el valor por defecto del formulario;
 * el SUPER_ADMIN puede escribir lo que quiera encima.
 */
export function suggestSubdomain(businessName) {
  const normalized = slugifySubdomain(businessName)
  if (!normalized) return ''

  const words = normalized.split('-').filter(Boolean)
  const meaningful = words.filter((word) => !NOISE_WORDS.has(word))

  // Si todo era ruido ("S.A.S."), es preferible el nombre tal cual que nada.
  const source = meaningful.length > 0 ? meaningful : words

  const picked = []
  for (const word of source) {
    const candidateLength = [...picked, word].join('-').length
    if (picked.length >= SUGGESTED_MIN_WORDS && candidateLength > SUGGESTED_MAX_LENGTH) break
    picked.push(word)
  }

  return picked.join('-').slice(0, 40).replace(/-+$/g, '')
}

/**
 * Valida un slug pedido por el usuario. Devuelve el slug normalizado o
 * lanza con un mensaje presentable en el formulario.
 */
export function assertValidSlug(slug) {
  const normalized = slugifySubdomain(slug)

  if (!SLUG_PATTERN.test(normalized)) {
    throw new Error(
      'La URL de acceso debe tener entre 3 y 40 caracteres, solo letras, números y guiones'
    )
  }

  if (RESERVED_SLUGS.has(normalized)) {
    throw new Error(`La URL "${normalized}" está reservada por la plataforma`)
  }

  return normalized
}

export async function isSlugAvailable(slug, { excludeCompanyId } = {}) {
  const existing = await platformDb.company.findUnique({ where: { slug } })
  if (!existing) return true
  return excludeCompanyId ? existing.id === excludeCompanyId : false
}

/**
 * Genera un slug libre a partir de un texto (razón social). Solo se usa como
 * valor por defecto cuando el formulario no manda uno; si ya está tomado
 * agrega -2, -3... hasta encontrar hueco.
 */
export async function generateAvailableSlug(text) {
  const base = suggestSubdomain(text) || 'empresa'
  const candidate = base.length >= 3 ? base : `${base}-empresa`.slice(0, 40)

  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? candidate : `${candidate.slice(0, 37)}-${n}`
    if (!RESERVED_SLUGS.has(slug) && (await isSlugAvailable(slug))) {
      return slug
    }
  }

  throw new Error('No se pudo generar una URL de acceso libre para esta empresa')
}

/**
 * slug -> empresa activa. Devuelve null si no existe o está desactivada:
 * el llamador no debe distinguir entre ambos casos de cara al público.
 */
export async function findActiveCompanyBySlug(slug) {
  if (!slug) return null

  const normalized = slugifySubdomain(slug)
  if (!SLUG_PATTERN.test(normalized)) return null

  const company = await platformDb.company.findUnique({ where: { slug: normalized } })
  return company?.active ? company : null
}
