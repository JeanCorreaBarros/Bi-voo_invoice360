import archiver from 'archiver'
import { decrypt, encrypt } from '../../lib/crypto.js'
import { toBusinessDay } from '../../lib/dates.js'
import { splitNit } from '../../lib/parties.js'
import * as resolutions from '../resolution/resolution.service.js'
import { describe, loadSigner, openCertificate } from './certificate.js'
import { buildAttached, buildDocument } from './ubl.js'
import { readTag } from './xml.js'
import * as dian from './soap.js'
import { colombianNow, creditNoteSource, debitNoteSource, invoiceSource, supplierOf, testSource } from './source.js'

const DAY = 24 * 3600 * 1000
const NOTES = { CREDIT_NOTE: { model: 'creditNote', table: 'CreditNote', key: 'creditNoteId' }, DEBIT_NOTE: { model: 'debitNote', table: 'DebitNote', key: 'debitNoteId' } }
const TEST_LIMIT = 60

const settingsOf = (db) => db.electronicInvoiceSettings.findFirst()

/* ───────────── Certificado ───────────── */

export function certificateInfo(settings) {
  if (!settings?.certKeyCiphertext) return null
  return {
    owner: settings.certOwner, issuer: settings.certIssuer, serial: settings.certSerial, nitMatches: settings.certNitMatches,
    validFrom: settings.certValidFrom, validTo: settings.certValidTo, uploadedAt: settings.certUploadedAt,
    daysLeft: Math.floor((settings.certValidTo - Date.now()) / DAY),
    completeChain: (settings.certChain.match(/BEGIN CERTIFICATE/g) ?? []).length > 1
  }
}

/** La contraseña se usa una sola vez, para abrir el archivo, y no se guarda. */
export async function saveCertificate(db, file, password, userId) {
  if (!file?.length) throw new Error('Elige el archivo del certificado (.p12 o .pfx)')
  const company = await db.companyProfile.findFirst()
  const { keyPem, chain } = openCertificate(file, String(password ?? ''))
  const info = describe(chain, splitNit(company?.nit).number)
  if (info.certValidTo < new Date()) throw new Error(`Ese certificado venció el ${toBusinessDay(info.certValidTo).split('-').reverse().join('/')}. Sube el vigente`)
  if (info.certValidFrom > new Date()) throw new Error('Ese certificado todavía no está vigente')
  const key = encrypt(keyPem)
  const data = { ...info, certKeyCiphertext: key.ciphertext, certKeyIv: key.iv, certKeyAuthTag: key.authTag, certUploadedAt: new Date(), updatedBy: userId }
  return certificateInfo(await db.electronicInvoiceSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data }))
}

export async function removeCertificate(db, userId) {
  const empty = Object.fromEntries(['KeyCiphertext', 'KeyIv', 'KeyAuthTag', 'Chain', 'Owner', 'Issuer', 'Serial', 'NitMatches', 'ValidFrom', 'ValidTo', 'UploadedAt'].map((k) => [`cert${k}`, null]))
  await db.electronicInvoiceSettings.updateMany({ data: { ...empty, updatedBy: userId } })
  return null
}

function signerOf(settings) {
  if (!settings?.certKeyCiphertext) throw new Error('Sube primero el certificado digital en Configuración → Factura electrónica')
  if (settings.certValidTo < new Date()) throw new Error('El certificado digital está vencido. Sube el nuevo en Configuración → Factura electrónica')
  return loadSigner(decrypt({ ciphertext: settings.certKeyCiphertext, iv: settings.certKeyIv, authTag: settings.certKeyAuthTag }), settings.certChain)
}

/** Todo lo de la empresa que hace falta para firmar y enviar. */
async function issuerOf(db) {
  const settings = await settingsOf(db)
  if (settings?.mode !== 'OWN_SOFTWARE') throw new Error('Elige «Bi360 envía a la DIAN» en Configuración → Factura electrónica')
  if (!settings.softwareId || !settings.pinCiphertext) throw new Error('Falta el identificador o el PIN del software en Configuración → Factura electrónica')
  return {
    settings,
    signer: signerOf(settings),
    software: { id: settings.softwareId, pin: decrypt({ ciphertext: settings.pinCiphertext, iv: settings.pinIv, authTag: settings.pinAuthTag }) },
    supplier: supplierOf(await db.companyProfile.findFirst())
  }
}

/* ───────────── Enviar y leer la respuesta ───────────── */

export async function zip(files) {
  const archive = archiver('zip', { zlib: { level: 9 } })
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    archive.on('data', (c) => chunks.push(c)); archive.on('end', () => resolve(Buffer.concat(chunks))); archive.on('error', reject)
  })
  for (const { name, content } of files) archive.append(content, { name })
  await archive.finalize()
  return finished
}

// Los archivos van numerados por año: fv + NIT + 000 (software propio) + año + consecutivo.
async function nextFileName(tx, kind, nit, date) {
  const year = Number(date.slice(0, 4))
  const [row] = await tx.$queryRaw`
    UPDATE electronic_invoice_settings SET "fileNumber" = CASE WHEN "fileYear" = ${year} THEN "fileNumber" + 1 ELSE 1 END, "fileYear" = ${year}
    WHERE id = 1 RETURNING "fileNumber"`
  const prefix = { INVOICE: 'fv', CREDIT_NOTE: 'nc', DEBIT_NOTE: 'nd', ATTACHED: 'ad' }[kind]
  return `${prefix}${nit.padStart(10, '0')}000${String(year).slice(2)}${row.fileNumber.toString(16).padStart(8, '0')}`
}

async function createRecord(tx, source, issuer, { environment, isTest = false, owner = {}, userId }) {
  const built = buildDocument({ ...source, environment }, issuer)
  return tx.dianDocument.create({
    data: {
      ...owner, environment, isTest, userId, kind: source.kind, number: source.number, uuid: built.uuid, total: built.total, xml: built.xml,
      issuedAt: new Date(`${source.date}T${source.time}`), fileName: await nextFileName(tx, source.kind, issuer.supplier.id, source.date)
    }
  })
}

const packed = async (record) => ({
  fileName: `z${record.fileName.slice(2)}.zip`,
  zip: await zip([{ name: `${record.fileName}.xml`, content: record.xml }])
})

const inProcess = (r) => /en proceso|en cola/i.test(`${r.description} ${r.message}`)
const alreadyProcessed = (r) => r.errors.some((e) => /regla:?\s*90\b|procesado anteriormente/i.test(e))
const unknown = (r) => r.code === '66' || /no existe/i.test(r.description)

/** Guarda lo que contestó la DIAN en el documento y en la factura. */
async function settle(db, record, response, issuer) {
  if (inProcess(response) && !response.valid) {
    return db.dianDocument.update({ where: { id: record.id }, data: { message: 'La DIAN lo está validando' } })
  }
  const accepted = response.valid
  const data = {
    status: accepted ? 'ACCEPTED' : 'REJECTED', statusCode: response.code.slice(0, 10) || null, answeredAt: new Date(),
    message: response.message || response.description || (accepted ? 'Aceptada' : 'Rechazada'),
    errors: response.errors, responseXml: response.responseXml
  }
  if (accepted && !record.isTest && response.responseXml) {
    try {
      const now = colombianNow()
      const isNote = record.kind !== 'INVOICE'
      data.attachedXml = buildAttached({
        id: String(record.id), environment: record.environment, number: record.number, uuid: record.uuid, isNote, ...now,
        issued: colombianNow(record.issuedAt).date, supplier: issuer.supplier, customer: receiverOf(record), xml: record.xml, responseXml: response.responseXml,
        validation: { date: readTag(response.responseXml, 'IssueDate') ?? now.date, time: readTag(response.responseXml, 'IssueTime') ?? now.time }
      }, issuer.signer)
    } catch (error) { console.error('[dian] No se armó el contenedor de', record.number, error.message) }
  }
  return db.$transaction(async (tx) => {
    const saved = await tx.dianDocument.update({ where: { id: record.id }, data })
    if (record.invoiceId) {
      await tx.invoice.update({ where: { id: record.invoiceId }, data: { dianStatus: data.status, cufe: accepted ? record.uuid : '' } })
    }
    if (record.isTest && response.errors.concat(data.message).some(isSetApproved)) await approveTests(tx)
    return saved
  })
}

// Los datos del cliente tal como salieron en el documento firmado.
function receiverOf(record) {
  const party = record.xml.slice(record.xml.indexOf('<cac:AccountingCustomerParty>'), record.xml.indexOf('</cac:AccountingCustomerParty>'))
  const scheme = party.slice(party.indexOf('<cac:PartyTaxScheme>'))
  const company = /<cbc:CompanyID([^>]*)>([^<]*)</.exec(scheme)
  const attribute = (name) => new RegExp(` ${name}="([^"]*)"`).exec(company[1])?.[1] ?? null
  return {
    id: company[2], dv: attribute('schemeID'), documentType: attribute('schemeName'), name: readTag(scheme, 'RegistrationName'),
    responsibility: readTag(scheme, 'TaxLevelCode'), chargesIva: scheme.includes('<cbc:ID>01</cbc:ID>')
  }
}

async function transmit(db, record, issuer) {
  let response
  try {
    response = await dian.sendBill(record.environment, await packed(record), issuer.signer)
    // Ya lo tenía: se le pregunta qué contestó aquella vez, también por intentos anteriores.
    if (!response.valid && alreadyProcessed(response)) return await findProcessed(db, record, response, issuer)
  } catch (error) {
    if (!(error instanceof dian.DianUnavailable)) {
      // No llegó a procesarse: la factura queda libre para corregir y enviar de nuevo.
      await settle(db, record, { valid: false, code: '', description: '', message: error.message, errors: [], responseXml: null }, issuer)
      throw error
    }
    return db.dianDocument.update({ where: { id: record.id }, data: { message: error.message } })
  }
  return settle(db, record, response, issuer)
}

const ownerOf = (record) => (record.invoiceId ? { invoiceId: record.invoiceId } : record.creditNoteId ? { creditNoteId: record.creditNoteId } : { debitNoteId: record.debitNoteId })

async function findProcessed(db, record, response, issuer) {
  const attempts = await db.dianDocument.findMany({ where: { ...ownerOf(record), environment: record.environment }, orderBy: { id: 'desc' } })
  for (const attempt of attempts) {
    const status = await dian.getStatus(record.environment, attempt.uuid, issuer.signer)
    if (!status.valid) continue
    if (attempt.id !== record.id) {
      await db.dianDocument.update({ where: { id: record.id }, data: { status: 'REJECTED', answeredAt: new Date(), message: 'La DIAN ya tenía un envío anterior de este documento', errors: response.errors } })
    }
    return settle(db, attempt, status, issuer)
  }
  return settle(db, record, response, issuer)
}

/** Un envío que quedó sin respuesta: primero se pregunta y solo se repite si no llegó. */
async function resume(db, record, issuer) {
  let status
  try {
    status = await dian.getStatus(record.environment, record.uuid, issuer.signer)
  } catch (error) {
    if (!(error instanceof dian.DianUnavailable)) throw error
    return db.dianDocument.update({ where: { id: record.id }, data: { message: error.message } })
  }
  if (status.valid || !unknown(status)) return settle(db, record, status, issuer)
  // No llegó. El mismo archivo solo sirve el día en que se firmó.
  if (colombianNow(record.issuedAt).date === colombianNow().date) return transmit(db, record, issuer)
  return settle(db, record, { ...status, message: 'No alcanzó a llegar a la DIAN. Envíala de nuevo', errors: [] }, issuer)
}

/* ───────────── Facturas y notas ───────────── */

const view = ({ xml, attachedXml, responseXml, userId, ...record }) => ({ ...record, hasXml: Boolean(xml), total: Number(record.total) })

function requireProduction({ settings }) {
  if (settings.environment !== 'PRODUCTION') {
    throw new Error('Todavía estás en pruebas: las facturas reales se envían cuando la DIAN apruebe el set de pruebas y pases a producción en Configuración → Factura electrónica')
  }
}

const lastOf = (db, where) => db.dianDocument.findFirst({ where: { ...where, isTest: false }, orderBy: { id: 'desc' } })

async function send(db, owner, userId, prepare) {
  const issuer = await issuerOf(db)
  requireProduction(issuer)
  const previous = await lastOf(db, owner)
  if (previous?.status === 'PENDING') {
    const result = await resume(db, previous, issuer)
    if (result.status !== 'REJECTED' || result.statusCode !== '66') return view(result)
  }
  const record = await db.$transaction(async (tx) => {
    const { source, locked } = await prepare(tx, issuer)
    const latest = await lastOf(tx, owner)
    if (latest?.status === 'ACCEPTED') throw new Error('La DIAN ya aceptó este documento')
    if (latest?.status === 'PENDING') throw new Error('Este documento se está enviando en este momento')
    const created = await createRecord(tx, source, issuer, { environment: 'PRODUCTION', owner, userId })
    // Mientras no conteste la DIAN, la factura no se puede editar ni anular.
    if (locked) await tx.invoice.update({ where: { id: locked }, data: { dianStatus: 'PENDING', cufe: created.uuid } })
    return created
  }, { timeout: 20000 })
  return view(await transmit(db, record, issuer))
}

export const sendInvoice = (db, id, userId) => send(db, { invoiceId: id }, userId, async (tx, issuer) => {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`
  const invoice = await tx.invoice.findUnique({ where: { id }, include: { details: { include: { product: true }, orderBy: { id: 'asc' } }, payments: { take: 1 } } })
  if (!invoice) throw new Error('Factura no encontrada')
  if (['ACCEPTED', 'REGISTERED'].includes(invoice.dianStatus)) throw new Error('Esta factura ya está en la DIAN')
  return { source: await invoiceSource(tx, invoice, issuer.supplier, colombianNow()), locked: id }
})

/** Factura electrónica a la que se refiere la nota. */
async function referenceOf(db, invoice) {
  if (invoice.dianStatus === 'ACCEPTED') {
    const record = await db.dianDocument.findFirst({ where: { invoiceId: invoice.id, status: 'ACCEPTED' } })
    return { number: record.number, uuid: record.uuid, date: colombianNow(record.issuedAt).date }
  }
  if (invoice.dianStatus === 'REGISTERED') {
    const record = await db.electronicDocument.findFirst({ where: { invoiceId: invoice.id, action: 'REGISTERED' }, orderBy: { createdAt: 'desc' } })
    return { number: record.number, uuid: invoice.cufe, date: toBusinessDay(invoice.orderDate.toISOString()) }
  }
  throw new Error(`Primero envía a la DIAN la factura ${invoice.orderPrefix}-${invoice.orderId}: la nota se apoya en ella`)
}

const LOCK = {
  CREDIT_NOTE: (tx, id) => tx.$queryRaw`SELECT id FROM "CreditNote" WHERE id = ${id} FOR UPDATE`,
  DEBIT_NOTE: (tx, id) => tx.$queryRaw`SELECT id FROM "DebitNote" WHERE id = ${id} FOR UPDATE`
}

export const sendNote = (db, kind, id, userId) => send(db, { [NOTES[kind].key]: id }, userId, async (tx, issuer) => {
  await LOCK[kind](tx, id)
  const note = await tx[NOTES[kind].model].findUnique({ where: { id }, include: { invoice: true, details: { include: { product: true }, orderBy: { id: 'asc' } } } })
  if (!note) throw new Error('Nota no encontrada')
  const build = kind === 'CREDIT_NOTE' ? creditNoteSource : debitNoteSource
  return { source: await build(tx, note, issuer.supplier, await referenceOf(tx, note.invoice), colombianNow()) }
})

export async function documentsOf(db, where) {
  const records = await db.dianDocument.findMany({ where: { ...where, isTest: false }, orderBy: { id: 'desc' } })
  return records.map(view)
}

/** Lo que falta por enviar y lo último que se envió. */
export async function outbox(db) {
  const settings = await settingsOf(db)
  const ready = settings?.mode === 'OWN_SOFTWARE' && settings.environment === 'PRODUCTION'
  const since = settings?.productionAt ?? new Date()
  const numbered = await db.resolution.findMany({ where: { technicalKey: { not: null } }, select: { prefix: true } })
  const invoiceWhere = {
    dianStatus: { in: ['NOT_SENT', 'PENDING', 'REJECTED'] }, status: { notIn: ['DRAFT', 'CANCELLED'] }, openingBalanceId: null,
    orderPrefix: { in: numbered.map((r) => r.prefix) }, createdAt: { gte: since }
  }
  const noteWhere = { createdAt: { gte: since }, invoice: { dianStatus: { in: ['ACCEPTED', 'REGISTERED'] } }, dianDocuments: { none: { status: 'ACCEPTED' } } }
  const noteFields = { select: { id: true, amount: true, createdAt: true, invoice: { select: { orderPrefix: true, orderId: true, orderReceiverName: true } }, dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { status: true, message: true, errors: true } } }, where: noteWhere, orderBy: { id: 'desc' }, take: 100 }
  const [invoices, total, creditNotes, debitNotes, records] = ready
    ? await Promise.all([
      db.invoice.findMany({
        where: invoiceWhere, orderBy: { id: 'desc' }, take: 200,
        select: { id: true, orderPrefix: true, orderId: true, orderReceiverName: true, orderTotalAfterTax: true, orderTotalDesc: true, createdAt: true, dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { status: true, message: true, errors: true } } }
      }),
      db.invoice.count({ where: invoiceWhere }),
      db.creditNote.findMany(noteFields), db.debitNote.findMany(noteFields),
      db.dianDocument.findMany({ where: { isTest: false }, orderBy: { id: 'desc' }, take: 100 })
    ])
    : [[], 0, [], [], await db.dianDocument.findMany({ where: { isTest: false }, orderBy: { id: 'desc' }, take: 100 })]
  const last = (row) => row.dianDocuments[0] ?? null
  const note = (kind, label) => (n) => ({
    kind, id: n.id, number: `${label}${n.id}`, customer: n.invoice.orderReceiverName, total: Number(n.amount), createdAt: n.createdAt, last: last(n),
    about: `${n.invoice.orderPrefix}-${n.invoice.orderId}`
  })
  const users = await db.user.findMany({ where: { id: { in: [...new Set(records.map((r) => r.userId).filter(Boolean))] } }, select: { id: true, name: true } })
  const names = new Map(users.map((u) => [u.id, u.name]))
  return {
    mode: settings?.mode ?? 'NONE', environment: settings?.environment ?? 'TEST', certificate: certificateInfo(settings),
    pending: [
      ...invoices.map((i) => ({
        kind: 'INVOICE', id: i.id, number: `${i.orderPrefix}-${i.orderId}`, customer: i.orderReceiverName,
        total: Number(i.orderTotalAfterTax) - Number(i.orderTotalDesc), createdAt: i.createdAt, last: last(i)
      })),
      ...creditNotes.map(note('CREDIT_NOTE', 'NC')), ...debitNotes.map(note('DEBIT_NOTE', 'ND'))
    ],
    morePending: Math.max(0, total - invoices.length),
    documents: records.map((r) => ({ ...view(r), user: names.get(r.userId) ?? null }))
  }
}

/* ───────────── Set de pruebas ───────────── */

const isSetApproved = (text) => /set de pruebas?.*(aceptad|aprobad)/i.test(text)
const approveTests = (db) => db.electronicInvoiceSettings.updateMany({ where: { testApprovedAt: null }, data: { testApprovedAt: new Date() } })

export async function listTests(db) {
  const records = await db.dianDocument.findMany({ where: { isTest: true }, orderBy: { id: 'desc' }, take: 200 })
  return records.map(view)
}

/** Arma, firma y manda un documento del set. La pantalla llama una vez por cada uno. */
export async function sendTest(db, kind, userId) {
  if (kind !== 'INVOICE' && !NOTES[kind]) throw new Error('Documento de prueba no válido')
  const issuer = await issuerOf(db)
  if (!issuer.settings.testSetId) throw new Error('Escribe el identificador del set de pruebas')
  const record = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM electronic_invoice_settings WHERE id = 1 FOR UPDATE`
    const today = await tx.dianDocument.count({ where: { isTest: true, createdAt: { gt: new Date(Date.now() - DAY) } } })
    if (today >= TEST_LIMIT) throw new Error(`Ya enviaste ${TEST_LIMIT} documentos de prueba en las últimas 24 horas. Revisa las respuestas antes de seguir`)
    const reference = kind !== 'INVOICE' && await tx.dianDocument.findFirst({
      where: { isTest: true, kind: 'INVOICE', trackId: { not: null }, status: { not: 'REJECTED' } }, orderBy: { id: 'desc' }
    })
    if (kind !== 'INVOICE' && !reference) throw new Error('Envía primero al menos una factura de prueba: la nota se apoya en ella')
    const last = await tx.dianDocument.findFirst({ where: { isTest: true, kind }, orderBy: { id: 'desc' } })
    const previous = last ? Number(/\d+$/.exec(last.number)[0]) : 0
    const source = testSource({
      kind, supplier: issuer.supplier, now: colombianNow(),
      sequence: (kind === 'INVOICE' && last ? previous - 990000000 : previous) + 1,
      reference: reference && { number: reference.number, uuid: reference.uuid, date: colombianNow(reference.issuedAt).date }
    })
    return createRecord(tx, source, issuer, { environment: 'TEST', isTest: true, userId })
  }, { timeout: 20000 })

  try {
    const { trackId, errors } = await dian.sendTestSet({ ...await packed(record), testSetId: issuer.settings.testSetId }, issuer.signer)
    if (errors.some(isSetApproved)) {
      // La DIAN ya no recibe más pruebas: ese documento no se envió ni se rechazó.
      await approveTests(db)
      await db.dianDocument.delete({ where: { id: record.id } })
      return { status: 'SET_APPROVED' }
    }
    return view(await db.dianDocument.update({
      where: { id: record.id },
      data: trackId && !errors.length
        ? { trackId, message: 'Enviado. Falta la respuesta de la DIAN' }
        : { trackId, status: 'REJECTED', answeredAt: new Date(), message: errors[0] ?? 'La DIAN no recibió el documento', errors }
    }))
  } catch (error) {
    await db.dianDocument.update({ where: { id: record.id }, data: { status: 'REJECTED', message: error.message, answeredAt: new Date() } })
    throw error
  }
}

/** Pregunta por los documentos de prueba que siguen sin respuesta. */
export async function refreshTests(db) {
  const waiting = await db.dianDocument.findMany({ where: { isTest: true, status: 'PENDING', trackId: { not: null } }, take: 30, orderBy: { id: 'asc' } })
  if (waiting.length) {
    const issuer = await issuerOf(db)
    // De a pocos, para no saturar el servicio.
    for (let i = 0; i < waiting.length; i += 5) {
      await Promise.all(waiting.slice(i, i + 5).map(async (record) => settle(db, record, await dian.getStatusZip(record.trackId, issuer.signer), issuer)))
    }
  }
  return listTests(db)
}

/* ───────────── Producción y numeración ───────────── */

export async function setEnvironment(db, environment, userId) {
  if (!['TEST', 'PRODUCTION'].includes(environment)) throw new Error('Elige pruebas o producción')
  if (environment === 'PRODUCTION') await issuerOf(db)
  else if (await db.dianDocument.count({ where: { isTest: false } })) throw new Error('Ya enviaste facturas reales: no se puede volver a pruebas')
  const current = await settingsOf(db)
  await db.electronicInvoiceSettings.update({
    where: { id: 1 },
    data: { environment, updatedBy: userId, ...(environment === 'PRODUCTION' ? { productionAt: current.productionAt ?? new Date() } : {}) }
  })
}

/** Trae de la DIAN las numeraciones autorizadas a este software, con su clave técnica. */
export async function importNumbering(db) {
  const { settings, signer, supplier } = await issuerOf(db)
  const { code, description, ranges } = await dian.getNumberingRange({ nit: supplier.id, softwareId: settings.softwareId }, signer)
  if (code !== '100') throw new Error(`La DIAN respondió: ${description || 'no hay numeración para mostrar'}`)
  if (!ranges.length) throw new Error('La DIAN no tiene numeraciones asociadas a este software. Asócialas en su portal: Numeración de facturación → Asociar prefijo')

  const today = colombianNow().date
  const saved = []
  const skipped = []
  for (const range of ranges) {
    if (!range.prefix) { skipped.push('una numeración sin prefijo (Bi360 trabaja con prefijo)'); continue }
    if (range.validTo?.slice(0, 10) < today) { skipped.push(`${range.prefix} (vencida)`); continue }
    const data = { ...range, resolutionDate: range.resolutionDate?.slice(0, 10), validFrom: range.validFrom?.slice(0, 10), validTo: range.validTo?.slice(0, 10) }
    const current = await db.resolution.findFirst({ where: { prefix: range.prefix } })
    try {
      if (current) await resolutions.update(db, current.id, data)
      else await resolutions.create(db, data)
      saved.push(range.prefix)
    } catch (error) { skipped.push(`${range.prefix}: ${error.message}`) }
  }
  return { saved, skipped }
}
