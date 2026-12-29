import nodemailer from 'nodemailer'
import { accountLines, formatDate, formatMoney } from './templates/shared.js'

// Un solo correo de salida para toda la plataforma (variables SMTP_*). Al
// cliente le aparece el nombre de la empresa y, si responde, le llega a ella.
function createTransport() {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env
  const port = Number(process.env.SMTP_PORT) || 587
  if (!SMTP_HOST) {
    throw new Error('El envío de correos todavía no está configurado en el servidor. Mientras tanto, descarga el PDF y envíalo desde tu correo')
  }
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000
  })
}

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function reason(error) {
  if (error.code === 'EAUTH') return 'El servidor de correo rechazó el usuario o la contraseña configurados'
  if (['ESOCKET', 'ECONNECTION', 'ETIMEDOUT', 'EDNS'].includes(error.code)) return 'No hubo conexión con el servidor de correo. Intenta de nuevo en unos minutos'
  if (error.code === 'EENVELOPE') return 'El servidor de correo no aceptó esa dirección'
  return 'No se pudo enviar el correo'
}

/** Arma y envía un documento en PDF. `lines` es el mensaje, un párrafo por texto. */
export async function sendDocumentEmail({ to, company, subject, lines, accounts = [], footer, filename, pdf }) {
  const transport = createTransport()
  const name = company?.tradeName || company?.businessName || 'Facturación'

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

  try {
    await transport.sendMail({
      from: { name, address: process.env.SMTP_FROM || process.env.SMTP_USER },
      replyTo: company?.email || undefined,
      to,
      subject: `${subject} de ${name}`,
      text,
      html,
      attachments: [{ filename, content: pdf }]
    })
  } catch (error) {
    console.error('[correo] No se pudo enviar', filename, error.code, error.message)
    throw new Error(reason(error))
  }
}

export async function sendInvoiceEmail({ to, invoice, pdf }) {
  const number = `${invoice.orderPrefix}-${invoice.orderId}`
  const balance = Number(invoice.orderTotalAmountDue ?? invoice.orderTotalAfterTax) - Number(invoice.orderAmountPaid)
  await sendDocumentEmail({
    to,
    company: invoice.company,
    subject: `Factura ${number}`,
    lines: [
      `Hola, ${invoice.orderReceiverName}.`,
      `Te enviamos la factura ${number} del ${formatDate(invoice.orderDate)}.`,
      balance > 0.01 && `Valor por pagar: $${formatMoney(balance)}${invoice.dueDate ? `, con vencimiento el ${formatDate(invoice.dueDate)}` : ''}.`
    ].filter(Boolean),
    accounts: balance > 0.01 ? invoice.paymentAccounts : [],
    footer: invoice.company?.invoiceFooter,
    filename: `factura-${number}.pdf`,
    pdf
  })
}

export function parseEmail(value) {
  const email = String(value ?? '').trim()
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) throw new Error('Escribe un correo válido')
  return email
}
