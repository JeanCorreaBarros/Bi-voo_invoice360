import { toBusinessDay } from '../../lib/dates.js'
import { splitNit, verificationDigit } from '../../lib/parties.js'
import { lineTax } from '../../lib/tax.js'
import { documentKey } from '../exogena/parties.js'
import { DianUnavailable, sendEvent } from '../dian/soap.js'
import { issuerOf, nextFileName, zip } from '../dian/dian.service.js'
import { buildEvent, CLAIMS, EVENTS } from '../dian/eventUbl.js'
import { colombianNow } from '../dian/source.js'
import { openFile } from './readInvoice.js'

// Facturas electrónicas que mandan los proveedores. Se suben con su archivo, se
// registran como compra o gasto y, si son a crédito, se le confirma a la DIAN
// que llegaron: sin eso no sirven para descontar el IVA ni el gasto.

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const dateOnly = (day) => new Date(`${day}T00:00:00.000Z`)
const dayOf = (date) => date?.toISOString().slice(0, 10) ?? null
const FACT = { '030': 'el acuse de recibo', '031': 'el reclamo', '032': 'el recibo del bien o servicio', '033': 'la aceptación' }
const LIVE_PURCHASE = { select: { id: true, kind: true, status: true } }
const include = { events: { orderBy: { id: 'asc' } }, purchase: LIVE_PURCHASE }

const registeredIn = (r) => (r.purchase && r.purchase.status !== 'CANCELLED' ? r.purchase : null)

function present({ xml, data, ...r }, users = new Map()) {
  const done = Object.fromEntries(r.events.filter((e) => e.status === 'ACCEPTED').map((e) => [e.code, e]))
  const applies = r.kind === 'INVOICE'
  // Lo que todavía se puede avisar, en el orden que exige la DIAN.
  const next = !applies || done['031'] || done['033'] ? [] : !done['030'] ? ['030'] : !done['032'] ? ['032'] : ['033', '031']
  return {
    ...r, day: dayOf(r.date), dueDay: dayOf(r.dueDate), subtotal: Number(r.subtotal), tax: Number(r.tax), total: Number(r.total),
    purchase: registeredIn(r), supplier: data.supplier, lines: data.lines, note: data.note, held: data.held, isTest: Boolean(data.isTest),
    applies, next, needsConfirmation: applies && r.isCredit && !done['031'] && !(done['030'] && done['032']),
    state: done['031'] ? 'CLAIMED' : done['033'] ? 'ACCEPTED' : done['032'] ? 'RECEIVED' : done['030'] ? 'ACKNOWLEDGED' : 'NONE',
    events: r.events.map(({ xml: file, responseXml, person, ...e }) => ({
      ...e, name: EVENTS[e.code], claim: CLAIMS[e.claimCode] ?? null, hasXml: Boolean(file), person: person && `${person.firstName} ${person.lastName}`, user: users.get(e.userId) ?? null
    }))
  }
}

async function usersOf(db, records) {
  const ids = [...new Set(records.flatMap((r) => r.events.map((e) => e.userId)).filter(Boolean))]
  return new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
}
const omit = { xml: true }

export async function listReceived(db, { search, filter, page = 1 } = {}) {
  const term = String(search ?? '').trim()
  const contains = { contains: term, mode: 'insensitive' }
  const accepted = (code) => ({ events: { some: { code, status: 'ACCEPTED' } } })
  const missing = { kind: 'INVOICE', isCredit: true, AND: [{ NOT: accepted('031') }, { NOT: { AND: [accepted('030'), accepted('032')] } }] }
  const unregistered = { OR: [{ purchaseId: null }, { purchase: { status: 'CANCELLED' } }] }
  const where = { AND: [term ? { OR: [{ supplierName: contains }, { supplierNit: contains }, { number: contains }] } : {}, filter === 'confirm' ? missing : filter === 'register' ? unregistered : {}] }
  const take = 50
  const [list, total, toConfirm, toRegister, last, settings] = await Promise.all([
    db.receivedInvoice.findMany({ where, include, omit, orderBy: [{ date: 'desc' }, { id: 'desc' }], take, skip: (Math.max(1, Number(page) || 1) - 1) * take }),
    db.receivedInvoice.count({ where }), db.receivedInvoice.count({ where: missing }), db.receivedInvoice.count({ where: unregistered }),
    db.receivedInvoiceEvent.findFirst({ where: { code: { in: ['030', '032'] }, external: false }, orderBy: { id: 'desc' }, select: { person: true } }),
    db.electronicInvoiceSettings.findFirst({ select: { mode: true, eventEnvironment: true } })
  ])
  const users = await usersOf(db, list)
  return {
    data: list.map((r) => present(r, users)), total, totalPages: Math.ceil(total / take), counts: { toConfirm, toRegister },
    canSend: settings?.mode === 'OWN_SOFTWARE' && settings.eventEnvironment === 'PRODUCTION', lastPerson: last?.person ?? null, claims: CLAIMS
  }
}

async function load(db, id) {
  const record = Number.isInteger(id) ? await db.receivedInvoice.findUnique({ where: { id }, include }) : null
  if (!record) throw new Error('Factura recibida no encontrada')
  return record
}
export async function getReceived(db, id) {
  const record = await load(db, id)
  return present(record, await usersOf(db, [record]))
}

const sameNumber = (value) => String(value ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()

/** Si ya la habían escrito a mano en Compras o Gastos, queda unida a ese registro. */
async function findPurchase(tx, { supplierNit, number }) {
  const digits = splitNit(supplierNit).number
  const list = await tx.purchase.findMany({
    where: { status: { not: 'CANCELLED' }, openingBalanceId: null, supplierNit: { startsWith: digits.slice(0, 9) }, receivedInvoices: { none: {} } }, select: { id: true, supplierNit: true, invoiceNumber: true }
  })
  return list.find((p) => documentKey(p.supplierNit) === documentKey(digits) && sameNumber(p.invoiceNumber) === sameNumber(number))?.id ?? null
}

export async function receiveFile(db, file, userId) {
  const { customer, supplier, xml, ...invoice } = openFile(file)
  const company = await db.companyProfile.findFirst({ select: { nit: true } })
  const own = splitNit(company?.nit).number
  if (!own) throw new Error('Escribe primero el NIT de tu empresa en Configuración')
  if (documentKey(supplier.nit) === documentKey(own)) throw new Error('Es una factura de venta de tu empresa, no de un proveedor')
  if (!customer || documentKey(customer.nit) !== documentKey(own)) throw new Error(`La factura ${invoice.number} está a nombre de ${customer?.name ?? 'otra persona'}${customer ? ` (${customer.nit})` : ''}, no de tu empresa`)
  if (await db.receivedInvoice.findUnique({ where: { cufe: invoice.cufe }, select: { id: true } })) throw new Error(`La factura ${invoice.number} de ${supplier.name} ya la habías subido`)
  const { type, lines, held, note, isTest } = invoice
  const base = { number: invoice.number, supplierNit: supplier.nit }
  try {
    const { id } = await db.receivedInvoice.create({
      data: {
        ...base, cufe: invoice.cufe, kind: invoice.kind, supplierName: supplier.name, date: dateOnly(invoice.date), dueDate: invoice.dueDate && dateOnly(invoice.dueDate), isCredit: invoice.isCredit,
        subtotal: invoice.subtotal, tax: invoice.tax, total: invoice.total, validated: invoice.validated, data: { supplier, type, lines, held, note, isTest }, xml, userId, purchaseId: await findPurchase(db, base)
      }
    })
    return getReceived(db, id)
  } catch (error) {
    if (error.code === 'P2002') throw new Error(`La factura ${invoice.number} de ${supplier.name} ya la habías subido`)
    throw error
  }
}

/* ───────────── Registrarla ───────────── */

const ensureSupplier = (db, party) => db.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('supplier-from-invoice'))`
  const nit = documentKey(party.nit)
  const found = (await tx.supplier.findMany({ where: { nit: { startsWith: party.nit.slice(0, 9) } }, orderBy: { active: 'desc' } })).find((s) => documentKey(s.nit) === nit)
  if (found) return { supplier: found, isNew: false }
  const supplier = await tx.supplier.create({
    data: {
      name: party.name, nit: party.nit, dv: party.documentType === '31' ? verificationDigit(party.nit) : null, documentType: party.documentType, personType: party.isCompany ? 'JURIDICA' : 'NATURAL',
      email: party.email, phone: party.phone, address: party.address, city: party.city, department: party.department, municipalityCode: party.municipalityCode
    }
  })
  return { supplier, isNew: true }
})

/** Todo lo que se puede llenar solo. Crea el proveedor si no estaba. */
export async function registrationDraft(db, id) {
  const record = await load(db, id)
  if (registeredIn(record)) throw new Error('Esa factura ya está registrada')
  const { supplier, isNew } = await ensureSupplier(db, record.data.supplier)
  const { lines } = record.data
  const codes = [...new Set(lines.flatMap((l) => [l.code, l.barcode]).filter(Boolean))]
  const [products, before] = await Promise.all([
    db.product.findMany({ where: { active: true, type: { not: 'SERVICE' }, OR: [{ sku: { in: codes } }, { barcode: { in: codes } }] }, select: { id: true, sku: true, barcode: true } }),
    db.receivedInvoice.findMany({ where: { supplierNit: record.supplierNit, purchaseId: { not: null } }, select: { data: true }, orderBy: { id: 'desc' }, take: 30 })
  ])
  // Lo que se escogió la vez pasada para ese código vale más que una coincidencia.
  const chosen = new Map()
  for (const { data } of before.reverse()) for (const l of data.lines) if (l.productId) chosen.set(l.code ?? l.description, l.productId)
  const alive = new Set((await db.product.findMany({ where: { id: { in: [...chosen.values()] }, active: true }, select: { id: true } })).map((p) => p.id))
  const match = (l) => {
    const known = chosen.get(l.code ?? l.description)
    if (known && alive.has(known)) return known
    return products.find((p) => p.sku === l.code || (p.barcode && [l.code, l.barcode].includes(p.barcode)))?.id ?? null
  }
  const draft = lines.map((l) => {
    const quantity = Math.max(0.01, round2(l.quantity))
    return { ...l, quantity, cost: round2(l.total / quantity), productId: match(l) }
  })
  const computed = round2(draft.reduce((sum, l) => sum + l.total + lineTax(l.total, l.taxPercent), 0))
  return {
    id, supplierId: supplier.id, supplierName: supplier.name, supplierNit: supplier.nit, supplierIsNew: isNew, invoiceNumber: record.number, day: dayOf(record.date), dueDay: dayOf(record.dueDate), isCredit: record.isCredit,
    held: record.data.held, lines: draft, total: Number(record.total), difference: round2(Number(record.total) - computed), note: record.data.note
  }
}

/** Se llama al guardar la compra o el gasto, en la misma transacción. */
export async function linkPurchase(tx, receivedInvoiceId, purchase, productIds = []) {
  const id = Number(receivedInvoiceId)
  if (!id) return
  await tx.$queryRaw`SELECT id FROM received_invoices WHERE id = ${id} FOR UPDATE`
  const record = await load(tx, id)
  if (registeredIn(record)) throw new Error('Esa factura ya está registrada')
  if (documentKey(purchase.supplierNit) !== documentKey(record.supplierNit)) throw new Error('El proveedor no es el de la factura que subiste')
  const known = new Map(productIds.map((p) => [Number(p.line), p.productId]))
  const data = { ...record.data, lines: record.data.lines.map((l) => (known.has(l.line) ? { ...l, productId: String(known.get(l.line)) } : l)) }
  await tx.receivedInvoice.update({ where: { id }, data: { purchaseId: purchase.id, data } })
}

/** Subida por error. Si ya se le avisó a la DIAN, hace parte de la historia. */
export async function removeReceived(db, id) {
  const record = await load(db, id)
  if (registeredIn(record)) throw new Error('Está registrada como compra o gasto: anúlalo primero')
  if (record.events.some((e) => !e.external && e.status !== 'REJECTED')) throw new Error('Ya se enviaron avisos a la DIAN sobre esta factura: no se puede quitar')
  await db.receivedInvoice.delete({ where: { id } })
  return { id, number: record.number }
}

/* ───────────── Avisos a la DIAN ───────────── */

function readPerson(body) {
  const text = (value, label, required) => {
    const clean = String(value ?? '').replace(/\s+/g, ' ').trim()
    if (required && !clean) throw new Error(`Escribe ${label} de quien recibió`)
    if (clean.length > 100) throw new Error('Los datos de quien recibió no pueden pasar de 100 letras')
    return clean || null
  }
  const documentType = String(body?.documentType ?? '13')
  if (!['13', '22', '41', '47', '48'].includes(documentType)) throw new Error('Elige el tipo de documento de quien recibió')
  const document = String(body?.document ?? '').replace(/[^\da-z]/gi, '')
  if (!/^[\da-z]{4,20}$/i.test(document)) throw new Error('Escribe la cédula de quien recibió')
  return { documentType, document, firstName: text(body.firstName, 'el nombre', true), lastName: text(body.lastName, 'el apellido', true), job: text(body.job, 'el cargo'), area: text(body.area, 'el área') }
}

const already = (response) => response.errors.concat(response.message, response.description).some((e) => /LGC20|registrado previamente|regla:?\s*90\b|procesado anteriormente/i.test(e ?? ''))

function assertOrder(record, code) {
  const has = (c) => record.events.some((e) => e.code === c && e.status === 'ACCEPTED')
  if (has(code)) throw new Error(`Ya se envió ${FACT[code]} de esta factura`)
  if (has('031')) throw new Error('Esta factura ya tiene un reclamo: no recibe más avisos')
  if (has('033')) throw new Error('Esta factura ya fue aceptada: no recibe más avisos')
  if (code !== '030' && !has('030')) throw new Error('Primero va el acuse de recibo')
  if (['031', '033'].includes(code) && !has('032')) throw new Error('Primero va el recibo del bien o servicio')
}

function readRequest(record, body) {
  if (record.kind !== 'INVOICE') throw new Error('Un tiquete electrónico POS no lleva avisos a la DIAN')
  const codes = [...new Set((body.codes ?? []).map(String))].sort((a, b) => ['030', '032', '033', '031'].indexOf(a) - ['030', '032', '033', '031'].indexOf(b))
  if (!codes.length || codes.some((c) => !Object.hasOwn(EVENTS, c))) throw new Error('Elige qué le vas a avisar a la DIAN')
  if (codes.includes('031') && codes.includes('033')) throw new Error('Una factura se acepta o se reclama, no las dos')
  const claimCode = codes.includes('031') ? String(body.claimCode ?? '') : null
  if (claimCode !== null && !Object.hasOwn(CLAIMS, claimCode)) throw new Error('Elige el motivo del reclamo')
  return { codes, claimCode }
}

/** Envía uno o varios avisos en orden. Si uno falla, los siguientes no salen. */
export async function sendEvents(db, id, body, userId) {
  const { codes, claimCode } = readRequest(await load(db, id), body)
  const person = codes.some((c) => c === '030' || c === '032') ? readPerson(body.person) : null
  const issuer = await issuerOf(db, 'event')
  if (issuer.settings.eventEnvironment !== 'PRODUCTION') throw new Error('Enciende primero los avisos en Configuración → Factura electrónica')

  let last
  for (const code of codes) {
    const record = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM received_invoices WHERE id = ${id} FOR UPDATE`
      const received = await load(tx, id)
      assertOrder(received, code)
      // Con la fila bloqueada no se envía dos veces a la vez. Uno sin respuesta
      // se repite: si la DIAN ya lo tenía, lo dice y queda registrado.
      const recent = received.events.find((e) => e.code === code && e.status === 'PENDING' && Date.now() - e.createdAt < 90 * 1000)
      if (recent) throw new Error('Ese aviso se está enviando en este momento. Espera un minuto')
      await tx.receivedInvoiceEvent.updateMany({ where: { receivedInvoiceId: id, code, status: 'PENDING' }, data: { status: 'REJECTED', message: 'La DIAN no respondió y se envió de nuevo' } })
      const now = colombianNow()
      const event = await tx.receivedInvoiceEvent.create({ data: { receivedInvoiceId: id, code, claimCode: code === '031' ? claimCode : null, person: ['030', '032'].includes(code) ? person : undefined, userId } })
      const number = `BI${code}${event.id}`
      const { supplier } = received.data
      const built = buildEvent({
        code, claimCode, number, ...now, environment: 'PRODUCTION', person,
        invoice: { number: received.number, cufe: received.cufe, type: received.data.type, supplier: { id: supplier.nit, dv: supplier.dv, documentType: supplier.documentType, isCompany: supplier.isCompany, name: supplier.name } }
      }, issuer)
      return tx.receivedInvoiceEvent.update({ where: { id: event.id }, data: { number, cude: built.cude, xml: built.xml, fileName: await nextFileName(tx, 'EVENT', issuer.supplier.id, now.date), issuedAt: new Date(`${now.date}T${now.time}`) } })
    }, { timeout: 20000 })

    try {
      const response = await sendEvent('PRODUCTION', await zip([{ name: `${record.fileName}.xml`, content: record.xml }]), issuer.signer)
      const known = !response.valid && already(response)
      const accepted = response.valid || known
      last = await db.receivedInvoiceEvent.update({
        where: { id: record.id },
        data: { status: accepted ? 'ACCEPTED' : 'REJECTED', message: known ? 'La DIAN ya lo tenía registrado' : response.message || response.description || (accepted ? 'Registrado' : 'Rechazado'), errors: known ? [] : response.errors, responseXml: response.responseXml }
      })
    } catch (error) {
      const waiting = error instanceof DianUnavailable
      last = await db.receivedInvoiceEvent.update({ where: { id: record.id }, data: { status: waiting ? 'PENDING' : 'REJECTED', message: waiting ? 'La DIAN no respondió. Envíalo de nuevo en unos minutos' : error.message } })
    }
    if (last.status !== 'ACCEPTED') break
  }
  const invoice = await getReceived(db, id)
  return { ...invoice, sent: last.status === 'ACCEPTED', result: { code: last.code, status: last.status, message: last.errors[0] ?? last.message } }
}

/** Se hizo en el portal de la DIAN: aquí queda la constancia. */
export async function markEvents(db, id, body, userId) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM received_invoices WHERE id = ${id} FOR UPDATE`
    const { codes, claimCode } = readRequest(await load(tx, id), body)
    const day = toBusinessDay(body.date || undefined)
    if (day > toBusinessDay()) throw new Error('La fecha del aviso no puede ser futura')
    for (const code of codes) {
      assertOrder(await load(tx, id), code)
      await tx.receivedInvoiceEvent.create({ data: { receivedInvoiceId: id, code, claimCode: code === '031' ? claimCode : null, status: 'ACCEPTED', external: true, message: 'Se hizo en el portal de la DIAN', userId, issuedAt: new Date(`${day}T17:00:00.000Z`) } })
    }
  })
  return getReceived(db, id)
}
/** Solo lo que se marcó a mano se puede desmarcar, del último hacia atrás. */
export async function unmarkEvent(db, eventId) {
  const event = Number.isInteger(eventId) ? await db.receivedInvoiceEvent.findUnique({ where: { id: eventId } }) : null
  if (!event) throw new Error('Aviso no encontrado')
  if (!event.external) throw new Error('Ese aviso está en la DIAN: no se puede quitar')
  if (await db.receivedInvoiceEvent.count({ where: { receivedInvoiceId: event.receivedInvoiceId, id: { gt: eventId }, status: 'ACCEPTED' } })) throw new Error('Quita primero el aviso que va después')
  await db.receivedInvoiceEvent.delete({ where: { id: eventId } })
  return getReceived(db, event.receivedInvoiceId)
}

export async function eventXml(db, eventId) {
  const event = Number.isInteger(eventId) ? await db.receivedInvoiceEvent.findUnique({ where: { id: eventId } }) : null
  if (!event?.xml) throw new Error('Ese aviso no tiene archivo')
  return { name: event.number, xml: event.xml }
}
export async function invoiceXml(db, id) {
  const record = await load(db, id)
  return { name: record.number.replace(/[^\w-]/g, ''), xml: record.xml }
}
