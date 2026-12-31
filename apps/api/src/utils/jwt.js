import 'dotenv/config' // la clave se lee al cargar este archivo
import jwt from 'jsonwebtoken'

// Con esta clave se firman los ingresos: quien la conozca puede hacerse pasar
// por cualquier usuario. Por eso no hay una de respaldo, y no se aceptan las
// que están escritas en este repositorio.
const DEVELOPMENT_SECRET = 'dev-jwt-secret-cambia-en-produccion'
const PUBLISHED_SECRETS = ['super-secret-key', 'cambia-este-valor-en-produccion', DEVELOPMENT_SECRET]

export function secretProblem(secret, environment) {
  if (!secret) return 'Falta la variable JWT_SECRET'
  if (secret === DEVELOPMENT_SECRET && environment === 'development') return null
  if (PUBLISHED_SECRETS.includes(secret)) return 'JWT_SECRET tiene un valor de ejemplo que cualquiera puede conocer'
  return null
}

const JWT_SECRET = process.env.JWT_SECRET?.trim()
const problem = secretProblem(JWT_SECRET, process.env.NODE_ENV)
if (problem) {
  console.error(`❌ ${problem}. La API no arranca sin una clave propia: genera una y ponla en las variables del servicio (los pasos están en el README).`)
  process.exit(1)
}
if (JWT_SECRET.length < 32) console.warn('⚠️ JWT_SECRET es muy corta: cámbiala por una de 32 caracteres o más. Todos tendrán que ingresar de nuevo.')

const JWT_EXPIRES = '8h'

export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES })
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET)
}
