import dns from 'node:dns/promises'

const APP_PASSWORD = 'pide una «contraseña de aplicación», no la clave normal del correo'

/** `domains`: correos gratuitos. `mx`: cómo se reconoce un correo con dominio propio. */
export const PROVIDERS = {
  GOOGLE: { name: 'Gmail', domains: ['gmail.com', 'googlemail.com'], mx: /\.google(mail)?\.com$/, servers: [['smtp.gmail.com', 465]], appPassword: true, wrongPassword: `Google ${APP_PASSWORD}` },
  MICROSOFT: {
    name: 'Microsoft 365', domains: [], mx: /\.outlook\.com$/, servers: [['smtp.office365.com', 587]],
    wrongPassword: 'Microsoft normalmente tiene apagado el envío con clave: el administrador del correo debe activar «SMTP autenticado» para ese buzón'
  },
  YAHOO: { name: 'Yahoo', domains: ['yahoo.com', 'yahoo.es', 'yahoo.com.co', 'yahoo.com.mx', 'ymail.com'], mx: /\.yahoodns\.net$/, servers: [['smtp.mail.yahoo.com', 465]], appPassword: true, wrongPassword: `Yahoo ${APP_PASSWORD}` },
  ICLOUD: { name: 'iCloud', domains: ['icloud.com', 'me.com', 'mac.com'], mx: /\.icloud\.com$/, servers: [['smtp.mail.me.com', 587]], appPassword: true, wrongPassword: `Apple ${APP_PASSWORD}` },
  ZOHO: { name: 'Zoho', domains: ['zoho.com', 'zohomail.com'], mx: /\.zoho(mail)?\.(com|eu|in)$/, servers: [['smtppro.zoho.com', 465], ['smtp.zoho.com', 465]], wrongPassword: `Si tienes la verificación en dos pasos, Zoho ${APP_PASSWORD}` },
  HOSTINGER: { name: 'Hostinger', domains: [], mx: /\.hostinger\.(com|co)$/, servers: [['smtp.hostinger.com', 465]] },
  TITAN: { name: 'Titan', domains: [], mx: /\.titan\.email$/, servers: [['smtp.titan.email', 465]] },
  GODADDY: { name: 'GoDaddy', domains: [], mx: /\.secureserver\.net$/, servers: [['smtpout.secureserver.net', 465]] },
  OTHER: { name: 'Correo con dominio propio', domains: [], servers: [] }
}

const HOTMAIL = /^(outlook|hotmail|live|msn)\./

/** Con solo el correo se sabe por dónde se envía. */
export async function detectProvider(email) {
  const domain = email.split('@')[1].toLowerCase()
  if (HOTMAIL.test(domain)) {
    throw new Error('Hotmail y Outlook personal ya no dejan enviar desde otros programas con correo y clave. Usa un correo de Gmail o el de tu dominio')
  }
  const known = Object.keys(PROVIDERS).find((id) => PROVIDERS[id].domains.includes(domain))
  if (known) return { id: known, servers: PROVIDERS[known].servers }

  let mx = []
  try {
    mx = (await dns.resolveMx(domain)).sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase().replace(/\.$/, '')).filter(Boolean)
  } catch { /* sin registros de correo: se intenta con los nombres de siempre */ }
  const id = Object.keys(PROVIDERS).find((key) => PROVIDERS[key].mx && mx.some((host) => PROVIDERS[key].mx.test(host)))
  if (id) return { id, servers: PROVIDERS[id].servers }

  const hosts = [...new Set([mx[0], `mail.${domain}`, `smtp.${domain}`].filter(Boolean))]
  return { id: 'OTHER', servers: hosts.flatMap((host) => [[host, 465], [host, 587]]) }
}
