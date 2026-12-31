import nodemailer from 'nodemailer'
import { decrypt, encrypt } from '../../lib/crypto.js'
import { publicAddress } from '../../lib/publicHost.js'
import { PROVIDERS, detectProvider } from './providers.js'
import { accountLines, formatDate, formatMoney } from '../invoice-pdf/templates/shared.js'

// Los únicos puertos de envío de correo.
const PORTS = [25, 465, 587, 2525]

export function parseEmail(value) {
  const email = String(value ?? '').trim()
  if (email.length > 250 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) throw new Error('Escribe un correo válido')
  return email
}

async function createTransport({ host, port, username, password, fast }) {
  return nodemailer.createTransport({
    host: await publicAddress(host),
    port,
    secure: port === 465,
    requireTLS: port !== 465, // la clave nunca viaja sin cifrar
    tls: { servername: host, rejectUnauthorized: process.env.EMAIL_ALLOW_PRIVATE_HOSTS !== '1' },
    auth: { user: username, pass: password },
    connectionTimeout: fast ? 8000 : 15000,
    greetingTimeout: fast ? 8000 : 15000,
    socketTimeout: 30000
  })
}

function reason(error, provider) {
  if (error.code === 'EAUTH') {
    const hint = PROVIDERS[provider]?.wrongPassword
    return `El correo no aceptó el usuario o la clave${hint ? `. ${hint}` : ''}`
  }
  if (['ESOCKET', 'ECONNECTION', 'ETIMEDOUT', 'EDNS', 'ETLS'].includes(error.code)) return 'No hubo conexión con el servidor de correo. Intenta de nuevo en unos minutos'
  if (error.code === 'EENVELOPE') return 'El servidor de correo no aceptó esa dirección'
  return 'No se pudo enviar el correo'
}

export const getEmailSettings = async (db) => getMailbox(db.emailSettings)
export async function getMailbox(store) {
  const s = await store.findUnique({ where: { id: 1 } })
  return s && present(s)
}

// La clave nunca sale de aquí.
function present(s) {
  return {
    email: s.email, fromName: s.fromName, provider: s.provider, providerName: PROVIDERS[s.provider]?.name ?? s.provider,
    host: s.host, port: s.port, username: s.username, verifiedAt: s.verifiedAt
  }
}

/** Guarda solo si de verdad se pudo enviar: se manda un correo de prueba a la misma dirección. */
export const saveEmailSettings = async (db, body, userId) => saveMailbox(db.emailSettings, body, userId, {
  name: companyName(await db.companyProfile.findFirst()),
  about: 'Desde ahora Bi360 envía desde este correo tus facturas, cotizaciones y demás documentos.'
})

/** Lo mismo para el correo de una empresa y el de la plataforma: `store` es la tabla de una sola fila donde queda. */
export async function saveMailbox(store, body, userId, { name, about }) {
  const email = parseEmail(body.email).toLowerCase()
  const current = await store.findUnique({ where: { id: 1 } })
  const fromName = String(body.fromName ?? '').replace(/[\r\n"<>]/g, ' ').trim().slice(0, 120) || null

  let provider = 'OTHER'
  let servers
  const manual = String(body.host ?? '').trim().toLowerCase()
  if (manual) {
    const port = Number(body.port)
    if (!/^[a-z0-9.-]{3,250}$/.test(manual)) throw new Error('El servidor de salida no es válido')
    if (!PORTS.includes(port)) throw new Error(`El puerto debe ser ${PORTS.join(', ')}`)
    servers = [[manual, port]]
  } else {
    const found = await detectProvider(email)
    provider = found.id
    servers = found.servers
  }

  const username = (manual && String(body.username ?? '').trim().slice(0, 250)) || email
  let password = String(body.password ?? '').trim()
  // Google y Apple muestran la contraseña de aplicación separada por espacios.
  if (PROVIDERS[provider].appPassword) password = password.replace(/\s/g, '')
  if (!password) {
    // La clave guardada solo sirve para el mismo buzón y el mismo servidor.
    const same = current && current.email === email && current.username === username && servers.some(([host]) => host === current.host)
    if (!same) throw new Error('Escribe la clave del correo')
    password = decrypt({ ciphertext: current.passCiphertext, iv: current.passIv, authTag: current.passAuthTag })
  }

  // Con dominio propio hay varios nombres posibles: gana el primero de la lista que conteste.
  const attempts = await Promise.all(servers.map(async ([host, port]) => {
    try {
      const transport = await createTransport({ host, port, username, password, fast: true })
      await transport.verify()
      return { host, port, transport }
    } catch (error) { return { error, port } }
  }))
  const winner = attempts.find((a) => a.transport)
  if (!winner) {
    const errors = attempts.map((a) => a.error)
    const rejected = errors.find((e) => e.code === 'EAUTH')
    if (rejected) throw new Error(reason(rejected, provider))
    console.error('[correo] Sin conexión para', servers.map((s) => s.join(':')).join(', '), errors.map((e) => e.code ?? e.message).join(', '))
    // El servidor contestó, pero su certificado es de otro nombre: pasa en los hosting compartidos.
    // No se usa solo, porque la clave viajaría a un servidor que la persona no eligió.
    const renamed = attempts.find((a) => /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(a.error.cert?.subject?.CN ?? ''))
    if (renamed) {
      const server = renamed.error.cert.subject.CN.toLowerCase()
      throw Object.assign(new Error(`Tu proveedor de correo usa el servidor ${server}. Ya quedó escrito en «Servidor de salida»: si lo reconoces, oprime de nuevo «Guardar y probar»`), { server: { host: server, port: renamed.port } })
    }
    const missing = manual && errors[0].code === 'ENOTFOUND'
    const error = new Error(manual
      ? missing
        ? `El servidor ${manual} no existe en internet, aunque tu proveedor lo muestre. Oprime «Buscar el servidor automáticamente» y prueba de nuevo`
        : 'No hubo conexión con ese servidor. Revisa el nombre y el puerto con quien administra tu correo'
      : 'No encontramos el servidor de ese correo. Escríbelo en «Mi correo usa otro servidor»; te lo da quien administra tu dominio')
    error.needsServer = true
    throw error
  }

  try {
    await winner.transport.sendMail({
      from: { name: fromName || name, address: email },
      to: email,
      subject: 'Tu correo quedó listo en Bi360',
      text: `Este es un mensaje de prueba. ${about}`
    })
  } catch (error) {
    console.error('[correo] Falló la prueba', winner.host, error.code, error.message)
    throw new Error(reason(error, provider))
  }

  const secret = encrypt(password)
  const data = {
    email, fromName, provider, host: winner.host, port: winner.port, username, verifiedAt: new Date(), updatedBy: userId,
    passCiphertext: secret.ciphertext, passIv: secret.iv, passAuthTag: secret.authTag
  }
  await store.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })
  return present(data)
}

export async function removeEmailSettings(db) {
  await db.emailSettings.deleteMany()
  return null
}

const companyName = (company) => company?.tradeName || company?.businessName || 'Facturación'
export const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * Arma y envía un documento desde el correo de la empresa. `lines` es el
 * mensaje, un párrafo por texto. `exactSubject` no agrega el nombre de la empresa.
 */
export async function sendDocumentEmail(db, { to, company, subject, exactSubject, lines, accounts = [], footer, attachments }) {
  const settings = await db.emailSettings.findUnique({ where: { id: 1 } })
  if (!settings) throw new Error('La empresa todavía no tiene un correo para enviar. Agrégalo en Configuración → Correo; mientras tanto, descarga el PDF')
  const name = settings.fromName || companyName(company)

  const html = [
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;max-width:560px">',
    ...lines.map((l) => `<p>${escape(l)}</p>`),
    accounts.length ? '<p><b>Puedes pagar en:</b></p>' : '',
    ...accounts.map((a) => `<p style="margin:0 0 12px">${accountLines(a).map(escape).join('<br>')}</p>`),
    footer ? `<p>${escape(footer)}</p>` : '',
    `<p>${escape(name)}</p></div>`
  ].join('')
  const text = [
    ...lines,
    accounts.length ? `Puedes pagar en:\n${accounts.map((a) => accountLines(a).join('\n')).join('\n\n')}` : '',
    footer, name
  ].filter(Boolean).join('\n\n')

  await sendFrom(settings, {
    from: { name, address: settings.email },
    // Si responden y la empresa tiene otro correo de contacto, le llega ahí.
    replyTo: company?.email && company.email.toLowerCase() !== settings.email ? company.email : undefined,
    to, subject: exactSubject ? subject : `${subject} de ${name}`, text, html, attachments
  })
}

/** Envía un mensaje ya armado por un buzón guardado. */
export async function sendFrom(settings, message) {
  try {
    const transport = await createTransport({
      host: settings.host, port: settings.port, username: settings.username,
      password: decrypt({ ciphertext: settings.passCiphertext, iv: settings.passIv, authTag: settings.passAuthTag })
    })
    await transport.sendMail(message)
  } catch (error) {
    console.error('[correo] No se pudo enviar', message.attachments?.[0]?.filename ?? message.subject, error.code, error.message)
    // El código dice si fue por la dirección o si no va a salir ninguno.
    throw Object.assign(new Error(reason(error, settings.provider)), { code: error.code })
  }
}

export async function sendInvoiceEmail(db, { to, invoice, attachments, subject }) {
  const number = invoice.dian?.number ?? `${invoice.orderPrefix}-${invoice.orderId}`
  const balance = Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax) - Number(invoice.orderAmountPaid)
  await sendDocumentEmail(db, {
    to,
    company: invoice.company,
    subject: subject ?? `Factura ${number}`,
    exactSubject: Boolean(subject),
    lines: [
      `Hola, ${invoice.orderReceiverName}.`,
      `Te enviamos la factura ${number} del ${formatDate(invoice.orderDate)}.`,
      balance > 0.01 && `Valor por pagar: $${formatMoney(balance)}${invoice.dueDate ? `, con vencimiento el ${formatDate(invoice.dueDate)}` : ''}.`
    ].filter(Boolean),
    accounts: balance > 0.01 ? invoice.paymentAccounts : [],
    footer: invoice.company?.invoiceFooter,
    attachments
  })
}
