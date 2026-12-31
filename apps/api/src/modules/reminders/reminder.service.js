import { toBusinessDay } from '../../lib/dates.js'
import { isFinalConsumer, splitNit } from '../../lib/parties.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { parseEmail, sendDocumentEmail } from '../email/email.service.js'
import { formatDate, formatMoney } from '../invoice-pdf/templates/shared.js'
import { openInvoices } from '../invoices/accountsReceivable.service.js'
import { holidaysOf } from '../payroll/calendar.js'
import { listInvoiceAccounts } from '../treasury/bankAccount.service.js'

// Recordatorios de cobro por correo. La Ley 2300 de 2023 fija cuándo se puede
// cobrar: lunes a viernes de 7 a. m. a 7 p. m., sábados de 8 a. m. a 3 p. m.,
// nunca domingos ni festivos, y una sola vez al día por persona.

const DEFAULTS = { enabled: false, daysBefore: [3], onDueDate: true, daysAfter: [1, 8, 15, 30], sendHour: 8, message: null }
const CATCH_UP = 4 // el aviso que caía en domingo o puente sale hasta 4 días después
const MAX_PER_RUN = 40 // los correos gratuitos bloquean los envíos masivos
const MAX_ATTEMPTS = 3
const HOUR = 60 * 60 * 1000

const dayOf = (date) => toBusinessDay(date instanceof Date ? date.toISOString() : date)
const between = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)
const people = (n, one, many) => `${n} ${n === 1 ? one : many}`

/* ───────────── Configuración ───────────── */

export async function getSettings(db) {
  const [saved, email] = await Promise.all([db.reminderSettings.findUnique({ where: { id: 1 } }), db.emailSettings.findUnique({ where: { id: 1 }, select: { email: true } })])
  return { ...DEFAULTS, ...(saved ?? {}), email: email?.email ?? null }
}

function readDays(value, max, label) {
  if (!Array.isArray(value)) throw new Error(`Los días de ${label} no son válidos`)
  const days = [...new Set(value.map(Number))].sort((a, b) => a - b)
  if (days.length > 6) throw new Error(`Son demasiados avisos ${label}: máximo 6`)
  if (days.some((d) => !Number.isInteger(d) || d < 1 || d > max)) throw new Error(`Los días de ${label} van de 1 a ${max}`)
  return days
}

export async function saveSettings(db, body, userId) {
  const data = {
    enabled: body.enabled === true,
    daysBefore: readDays(body.daysBefore ?? [], 60, 'antes del vencimiento'),
    onDueDate: body.onDueDate === true,
    daysAfter: readDays(body.daysAfter ?? [], 365, 'después del vencimiento'),
    sendHour: Number(body.sendHour ?? 8),
    message: String(body.message ?? '').trim().slice(0, 600) || null,
    updatedBy: userId
  }
  if (!Number.isInteger(data.sendHour) || data.sendHour < 7 || data.sendHour > 17) throw new Error('La hora de envío va de 7 a. m. a 5 p. m.')
  if (data.enabled) {
    if (!data.daysBefore.length && !data.onDueDate && !data.daysAfter.length) throw new Error('Elige por lo menos un aviso')
    if (!await db.emailSettings.findUnique({ where: { id: 1 } })) throw new Error('Primero conecta el correo de tu empresa en Configuración → Correo')
  }
  await db.reminderSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })
  return getSettings(db)
}

/* ───────────── Qué se debe avisar ───────────── */

/** ¿Se puede cobrar en este momento? La hora es la de Colombia. */
export function canContact(now, sendHour) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now).map((p) => [p.type, p.value]))
  const day = `${parts.year}-${parts.month}-${parts.day}`
  const hour = Number(parts.hour)
  if (parts.weekday === 'Sun' || holidaysOf(Number(parts.year)).has(day)) return false
  const [open, close] = parts.weekday === 'Sat' ? [8, 15] : [7, 19]
  return hour >= Math.max(open, sendHour) && hour < close
}

/** El aviso que toca hoy según los días que van del vencimiento (-3 = faltan 3), o null. */
export function stageFor(settings, days, term) {
  const stages = [...settings.daysBefore.map((d) => -d), ...(settings.onDueDate ? [0] : []), ...settings.daysAfter]
    // «Vence pronto» no se dice cuando ya venció, ni el mismo día que se hizo la factura.
    .filter((s) => s <= days && days - s <= CATCH_UP && !(s < 0 && days > 0) && !(s < 0 && days <= -term))
  return stages.length ? Math.max(...stages) : null
}

/** Cada factura con saldo, con el correo de su cliente y si se le puede escribir. */
async function pending(db, where = {}) {
  const invoices = (await openInvoices(db, where)).filter((i) => i.status !== 'DRAFT')
  const customers = await db.customer.findMany({ select: { nit: true, name: true, email: true, noReminders: true } })
  const byNit = new Map(customers.filter((c) => c.nit).map((c) => [splitNit(c.nit).number, c]))
  return invoices.map((i) => {
    if (isFinalConsumer(i.orderReceiverNit)) return { ...i, to: '', excluded: false }
    const customer = byNit.get(splitNit(i.orderReceiverNit).number)
    // El correo de la ficha puede haberse corregido después de hacer la factura.
    return { ...i, to: (customer?.email || i.orderReceiverEmail || '').trim(), excluded: Boolean(customer?.noReminders) }
  })
}

const SENT_TODAY = (now) => ({ status: { in: ['SENT', 'PENDING'] }, createdAt: { gte: new Date(`${dayOf(now)}T05:00:00.000Z`) } })

/** Lo que toca avisar en este momento, junto por cliente. */
async function dueToday(db, settings, now) {
  const today = dayOf(now)
  const groups = new Map()
  for (const invoice of await pending(db, { dueDate: { not: null } })) {
    if (invoice.excluded || !invoice.to) continue
    const due = dayOf(invoice.dueDate)
    const days = between(due, today)
    const stage = stageFor(settings, days, between(dayOf(invoice.orderDate), due))
    if (stage === null) continue
    const id = `${invoice.to.toLowerCase()}|${splitNit(invoice.orderReceiverNit).number}`
    groups.set(id, [...(groups.get(id) ?? []), { ...invoice, days, key: `${invoice.id}|${due}|${stage}` }])
  }
  return groups
}

/* ───────────── Envío ───────────── */

const whenDue = (days) => (days === 0 ? 'vence hoy' : days < 0 ? `vence en ${people(-days, 'día', 'días')}` : `venció hace ${people(days, 'día', 'días')}`)
const codeOf = (i) => `${i.orderPrefix}-${i.orderId}`

function writeMessage(invoices, settings) {
  const total = round2(invoices.reduce((sum, i) => sum + i.balance, 0))
  const late = invoices.some((i) => i.days > 0)
  const line = (i) => `Factura ${codeOf(i)} del ${formatDate(i.orderDate)}: saldo de $${formatMoney(i.balance)}${i.dueDate ? `, ${whenDue(i.days)} (${formatDate(i.dueDate)})` : ''}.`
  return {
    subject: invoices.length > 1 ? `Tienes ${invoices.length} facturas por pagar` : late ? `La factura ${codeOf(invoices[0])} está vencida` : `Recordatorio de pago de la factura ${codeOf(invoices[0])}`,
    lines: [
      `Hola, ${invoices[0].orderReceiverName}.`,
      settings.message ?? (late ? 'Te escribimos porque tienes un pago pendiente con nosotros:' : 'Te recordamos el pago que tienes pendiente con nosotros:'),
      ...invoices.map(line),
      invoices.length > 1 && `Total pendiente: $${formatMoney(total)}.`,
      'Si ya pagaste, responde este correo con el comprobante y no tengas en cuenta este mensaje.'
    ].filter(Boolean)
  }
}

async function deliver(db, invoices, settings) {
  const [company, accounts] = await Promise.all([db.companyProfile.findFirst(), listInvoiceAccounts(db)])
  await sendDocumentEmail(db, { to: parseEmail(invoices[0].to), company, accounts, ...writeMessage(invoices, settings) })
}

const rowOf = (i, extra) => ({ invoiceId: i.id, days: i.days, sentTo: i.to.slice(0, 250), balance: i.balance, ...extra })
const finish = (db, ids, error) => db.paymentReminder.updateMany({
  where: { id: { in: ids } }, data: error ? { status: 'FAILED', error: String(error.message).slice(0, 400) } : { status: 'SENT', error: null }
})

/** Aparta el aviso antes de enviarlo: dos servidores a la vez no lo mandan dos veces. */
async function claim(db, invoice, now) {
  try {
    return (await db.paymentReminder.create({ data: rowOf(invoice, { key: invoice.key, createdAt: now }) })).id
  } catch (error) {
    if (error.code !== 'P2002') throw error
  }
  const row = await db.paymentReminder.findUnique({ where: { key: invoice.key } })
  if (row?.status !== 'FAILED' || row.attempts >= MAX_ATTEMPTS || now - row.updatedAt < HOUR) return null
  const { count } = await db.paymentReminder.updateMany({
    where: { id: row.id, status: 'FAILED', attempts: row.attempts },
    data: rowOf(invoice, { status: 'PENDING', attempts: row.attempts + 1, createdAt: now })
  })
  return count ? row.id : null
}

/** Lo llama el servidor cada 15 minutos. Devuelve cuántas facturas avisó. */
export async function sendDueReminders(db, now = new Date()) {
  const settings = await db.reminderSettings.findUnique({ where: { id: 1 } })
  if (!settings?.enabled || !canContact(now, settings.sendHour)) return 0
  if (!await db.emailSettings.findUnique({ where: { id: 1 } })) return 0

  let mails = 0
  let sent = 0
  for (const group of (await dueToday(db, settings, now)).values()) {
    if (mails >= MAX_PER_RUN) break
    // Un correo al día por cliente, aunque hoy le venzan facturas a distinta hora.
    const already = await db.paymentReminder.count({ where: { sentTo: { equals: group[0].to, mode: 'insensitive' }, ...SENT_TODAY(now) } })
    if (already) continue
    // Pudo pagar mientras salían los demás correos.
    const still = new Map((await openInvoices(db, { id: { in: group.map((i) => i.id) } })).map((i) => [i.id, i.balance]))
    const claimed = []
    for (const invoice of group) {
      if (!still.has(invoice.id)) continue
      const current = { ...invoice, balance: still.get(invoice.id) }
      const id = await claim(db, current, now)
      if (id) claimed.push({ id, invoice: current })
    }
    if (!claimed.length) continue
    mails++
    const ids = claimed.map((c) => c.id)
    try {
      await deliver(db, claimed.map((c) => c.invoice), settings)
      await finish(db, ids)
      sent += ids.length
    } catch (error) {
      await finish(db, ids, error)
      // Sin conexión o con la clave cambiada no va a salir ninguno: se intenta más tarde.
      if (error.code && error.code !== 'EENVELOPE' && error.code !== 'EMESSAGE') break
    }
  }
  return sent
}

/** Recordatorio que alguien envía a mano desde Cartera. */
export async function sendNow(db, invoiceId, user) {
  const now = new Date()
  const [invoice] = await pending(db, { id: Number(invoiceId) || 0 })
  if (!invoice) throw new Error('Esa factura no tiene saldo por cobrar')
  if (!invoice.to) throw new Error(`${invoice.orderReceiverName} no tiene correo. Escríbelo en Clientes`)
  parseEmail(invoice.to)
  if (await db.paymentReminder.count({ where: { invoiceId: invoice.id, ...SENT_TODAY(now) } })) throw new Error('Hoy ya se le envió un recordatorio de esta factura')
  const settings = await getSettings(db)
  if (!settings.email) throw new Error('Primero conecta el correo de tu empresa en Configuración → Correo')
  const name = (await db.user.findUnique({ where: { id: user.id }, select: { name: true } }))?.name ?? 'Usuario'
  const current = { ...invoice, days: invoice.dueDate ? between(dayOf(invoice.dueDate), dayOf(now)) : 0 }
  const row = await db.paymentReminder.create({ data: rowOf(current, { userName: name.slice(0, 120) }) })
  try {
    await deliver(db, [current], settings)
  } catch (error) {
    await finish(db, [row.id], error)
    throw error
  }
  await finish(db, [row.id])
  return { sentTo: invoice.to }
}

/* ───────────── Consulta ───────────── */

export async function listReminders(db, query) {
  const page = Math.max(1, Number(query.page) || 1)
  const limit = 30
  const where = query.invoiceId ? { invoiceId: Number(query.invoiceId) || 0 } : {}
  const [rows, total] = await Promise.all([
    db.paymentReminder.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * limit, take: limit, include: { invoice: { select: { orderPrefix: true, orderId: true, orderReceiverName: true } } } }),
    db.paymentReminder.count({ where })
  ])
  return {
    total, page, lastPage: Math.max(1, Math.ceil(total / limit)),
    rows: rows.map(({ invoice, key, ...r }) => ({ ...r, code: codeOf(invoice), customer: invoice.orderReceiverName, automatic: Boolean(key) }))
  }
}

/** Facturas con vencimiento a las que no les puede llegar nada, y por qué. */
export async function listSkipped(db) {
  return (await pending(db, { dueDate: { not: null } })).filter((i) => i.excluded || !i.to)
    .map((i) => ({ invoiceId: i.id, code: codeOf(i), customer: i.orderReceiverName, balance: i.balance, reason: i.excluded ? 'EXCLUDED' : 'NO_EMAIL' }))
}

