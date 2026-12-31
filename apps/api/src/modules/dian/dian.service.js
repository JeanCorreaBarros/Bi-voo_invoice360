import archiver from 'archiver'
import { decrypt, encrypt } from '../../lib/crypto.js'
import { toBusinessDay } from '../../lib/dates.js'
import { splitNit } from '../../lib/parties.js'
import * as resolutions from '../resolution/resolution.service.js'
import { describe, loadSigner, openCertificate } from './certificate.js'
import { buildAttached, buildDocument } from './ubl.js'
import { buildPayroll } from './payrollXml.js'
import { readTag } from './xml.js'
import * as dian from './soap.js'
import { buildSupport } from './supportUbl.js'
import { adjustmentSource, supportSource, supportTestSource } from './supportSource.js'
import { takeSupportNumber } from '../supportDocument/numbering.js'
import { POS_TEST_NUMBERING, softwareMaker, ticketNoteSource, ticketSource, ticketTestSource } from './posSource.js'
import { payrollTestSource } from './payrollSource.js'
import { colombianNow, creditNoteSource, debitNoteSource, invoiceSource, supplierOf, testSource } from './source.js'

const DAY = 24 * 3600 * 1000
const NOTES = { CREDIT_NOTE: { model: 'creditNote', table: 'CreditNote', key: 'creditNoteId' }, DEBIT_NOTE: { model: 'debitNote', table: 'DebitNote', key: 'debitNoteId' } }
const TEST_LIMIT = 60
const SUPPORT_KINDS = ['SUPPORT_DOCUMENT', 'SUPPORT_ADJUSTMENT']
const POS_KINDS = ['POS_TICKET', 'POS_CREDIT', 'POS_DEBIT']
export const PAYROLL_KINDS = ['PAYROLL', 'PAYROLL_REPLACE', 'PAYROLL_DELETE']
const isSupport = (kind) => SUPPORT_KINDS.includes(kind)
const isPayroll = (kind) => PAYROLL_KINDS.includes(kind)
const scopeOfKind = (kind) => (isSupport(kind) ? 'support' : POS_KINDS.includes(kind) ? 'pos' : isPayroll(kind) ? 'payroll' : 'invoice')
// La nómina lleva sueldos: no aparece entre los documentos que ve quien factura.
const NOT_PAYROLL = { kind: { notIn: PAYROLL_KINDS } }

// El documento soporte y el tiquete POS se habilitan aparte en la DIAN: cada uno
// tiene su set de pruebas, su paso a producción y, si la empresa quiere, su
// propio software. `base` es el documento en que se apoyan las notas.
const SCOPES = {
  invoice: { environment: 'environment', approvedAt: 'testApprovedAt', productionAt: 'productionAt', testSetId: 'testSetId', kinds: { notIn: [...SUPPORT_KINDS, ...POS_KINDS, ...PAYROLL_KINDS] }, name: 'las facturas', base: 'INVOICE', aBase: 'una factura' },
  support: { environment: 'supportEnvironment', approvedAt: 'supportTestApprovedAt', productionAt: 'supportProductionAt', testSetId: 'supportTestSetId', kinds: { in: SUPPORT_KINDS }, name: 'los documentos soporte', base: 'SUPPORT_DOCUMENT', aBase: 'un documento soporte' },
  pos: { environment: 'posEnvironment', approvedAt: 'posTestApprovedAt', productionAt: 'posProductionAt', testSetId: 'posTestSetId', kinds: { in: POS_KINDS }, name: 'los tiquetes POS', base: 'POS_TICKET', aBase: 'un tiquete' },
  payroll: { environment: 'payrollEnvironment', approvedAt: 'payrollTestApprovedAt', productionAt: 'payrollProductionAt', testSetId: 'payrollTestSetId', kinds: { in: PAYROLL_KINDS }, name: 'los documentos de nómina', base: 'PAYROLL', aBase: 'una nómina' },
  // No numeran ni tienen set propio en el programa: solo se encienden y se apagan.
  event: { environment: 'eventEnvironment', productionAt: 'eventProductionAt', kinds: { in: [] }, name: 'los avisos' }
}
export const scopeOf = (name) => (Object.hasOwn(SCOPES, name ?? '') ? name : 'invoice')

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
export async function issuerOf(db, scope = 'invoice') {
  const settings = await settingsOf(db)
  if (settings?.mode !== 'OWN_SOFTWARE') throw new Error('Elige «Bi360 envía a la DIAN» en Configuración → Factura electrónica')
  const own = scope !== 'invoice' && settings[`${scope}SoftwareId`]
  const software = own
    ? { id: own, ciphertext: settings[`${scope}PinCiphertext`], iv: settings[`${scope}PinIv`], authTag: settings[`${scope}PinAuthTag`] }
    : { id: settings.softwareId, ciphertext: settings.pinCiphertext, iv: settings.pinIv, authTag: settings.pinAuthTag }
  if (!software.id || !software.ciphertext) throw new Error('Falta el identificador o el PIN del software en Configuración → Factura electrónica')
  const maker = scope === 'pos' ? await softwareMaker() : null
  if (scope === 'pos' && !maker) throw new Error('Faltan los datos del fabricante del programa, que la DIAN exige en cada tiquete. Los completa el equipo de Bi360: escríbele por Soporte')
  return {
    settings, scope, maker,
    signer: signerOf(settings),
    software: { id: software.id, pin: decrypt(software) },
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
export async function nextFileName(tx, kind, nit, date) {
  const year = Number(date.slice(0, 4))
  const [row] = await tx.$queryRaw`
    UPDATE electronic_invoice_settings SET "fileNumber" = CASE WHEN "fileYear" = ${year} THEN "fileNumber" + 1 ELSE 1 END, "fileYear" = ${year}
    WHERE id = 1 RETURNING "fileNumber"`
  const prefix = { INVOICE: 'fv', CREDIT_NOTE: 'nc', DEBIT_NOTE: 'nd', ATTACHED: 'ad', SUPPORT_DOCUMENT: 'ds', SUPPORT_ADJUSTMENT: 'nas', POS_TICKET: 'ds', POS_CREDIT: 'ncs', POS_DEBIT: 'ncs', EVENT: 'ar', PAYROLL: 'nie', PAYROLL_REPLACE: 'niae', PAYROLL_DELETE: 'niae' }[kind]
  // Los de nómina no llevan el código del proveedor.
  return `${prefix}${nit.padStart(10, '0')}${isPayroll(kind) ? '' : '000'}${String(year).slice(2)}${row.fileNumber.toString(16).padStart(8, '0')}`
}

async function createRecord(tx, source, issuer, { environment, isTest = false, owner = {}, userId }) {
  const built = (isSupport(source.kind) ? buildSupport : isPayroll(source.kind) ? buildPayroll : buildDocument)({ ...source, environment }, issuer)
  return tx.dianDocument.create({
    data: {
      ...owner, environment, isTest, userId, kind: source.kind, number: source.number, uuid: built.uuid, total: built.total, xml: built.xml,
      issuedAt: new Date(`${source.date}T${source.time}`), fileName: await nextFileName(tx, source.kind, issuer.supplier.id, source.date)
    }
  })
}

const packed = async (record) => ({
  fileName: `${record.fileName.replace(/^[a-z]+/, 'z')}.zip`,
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
  // El contenedor es para entregarle al cliente su factura: el documento soporte no lo lleva.
  if (accepted && !record.isTest && response.responseXml && !isSupport(record.kind) && !isPayroll(record.kind)) {
    try {
      const now = colombianNow()
      data.attachedXml = buildAttached({
        id: String(record.id), environment: record.environment, number: record.number, uuid: record.uuid, cude: record.kind !== 'INVOICE', ...now,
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
    if (record.supportDocumentId) {
      await tx.supportDocument.update({
        where: { id: record.supportDocumentId },
        data: { dianStatus: data.status, cuds: accepted ? record.uuid : null, ...(accepted ? { status: 'ISSUED' } : {}) }
      })
    }
    if (record.payrollDocumentId) {
      await tx.payrollDocument.update({ where: { id: record.payrollDocumentId }, data: { status: data.status, cune: accepted ? record.uuid : null } })
    }
    if (record.isTest && response.errors.concat(data.message).some(isSetApproved)) await approveTests(tx, scopeOfKind(record.kind))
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

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** En la caja se espera menos y se insiste: tres intentos cada cinco segundos (numeral 15.2 del anexo). */
async function deliver(record, signer) {
  const atRegister = record.kind === 'POS_TICKET' && !record.isContingency
  const attempts = atRegister ? 3 : 1
  for (let attempt = 1; ; attempt++) {
    try {
      if (isPayroll(record.kind)) return await dian.sendPayroll(record.environment, (await packed(record)).zip, signer)
      return await dian.sendBill(record.environment, await packed(record), signer, atRegister ? { timeout: 12000 } : {})
    } catch (error) {
      if (!(error instanceof dian.DianUnavailable) || attempt >= attempts) throw error
      await wait(5000)
    }
  }
}

/** La DIAN no contestó: el tiquete se expide sin validar (tipo 08), con el mismo número, y se envía cuando vuelva. */
function toContingency(db, record, issuer, source) {
  const built = buildDocument({ ...source, environment: record.environment, contingency: true }, issuer)
  return db.dianDocument.update({
    where: { id: record.id },
    data: { xml: built.xml, uuid: built.uuid, isContingency: true, message: 'La DIAN no respondió. El tiquete vale así y Bi360 lo envía solo cuando vuelva el servicio' }
  })
}

async function transmit(db, record, issuer, source) {
  let response
  try {
    response = await deliver(record, issuer.signer)
    // Ya lo tenía: se le pregunta qué contestó aquella vez, también por intentos anteriores.
    if (!response.valid && alreadyProcessed(response)) return await findProcessed(db, record, response, issuer)
  } catch (error) {
    if (!(error instanceof dian.DianUnavailable)) {
      // No llegó a procesarse: la factura queda libre para corregir y enviar de nuevo.
      await settle(db, record, { valid: false, code: '', description: '', message: error.message, errors: [], responseXml: null }, issuer)
      throw error
    }
    if (source?.kind === 'POS_TICKET') return toContingency(db, record, issuer, source)
    return db.dianDocument.update({ where: { id: record.id }, data: { message: record.isContingency ? record.message : error.message } })
  }
  return settle(db, record, response, issuer)
}

const OWNERS = ['invoiceId', 'creditNoteId', 'debitNoteId', 'supportDocumentId', 'supportAdjustmentId', 'payrollDocumentId']
const ownerOf = (record) => {
  const key = OWNERS.find((k) => record[k])
  return { [key]: record[key] }
}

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
    return db.dianDocument.update({ where: { id: record.id }, data: { message: record.isContingency ? record.message : error.message } })
  }
  if (status.valid || !unknown(status)) return settle(db, record, status, issuer)
  // No llegó. El mismo archivo solo sirve el día en que se firmó, menos el de contingencia.
  if (record.isContingency || colombianNow(record.issuedAt).date === colombianNow().date) return transmit(db, record, issuer)
  return settle(db, record, { ...status, message: 'No alcanzó a llegar a la DIAN. Envíala de nuevo', errors: [] }, issuer)
}

/* ───────────── Facturas y notas ───────────── */

const view = ({ xml, attachedXml, responseXml, userId, ...record }) => ({ ...record, hasXml: Boolean(xml), total: Number(record.total) })

function requireProduction({ settings, scope }) {
  if (settings[SCOPES[scope].environment] !== 'PRODUCTION') {
    throw new Error(`Todavía estás en pruebas: ${SCOPES[scope].name} reales se envían cuando la DIAN apruebe el set de pruebas y pases a producción en Configuración → Factura electrónica`)
  }
}

const lastOf = (db, where) => db.dianDocument.findFirst({ where: { ...where, isTest: false }, orderBy: { id: 'desc' } })

export async function send(db, owner, userId, prepare, scope = 'invoice') {
  const issuer = await issuerOf(db, scope)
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
    if (owner.supportDocumentId) await tx.supportDocument.update({ where: { id: owner.supportDocumentId }, data: { dianStatus: 'PENDING' } })
    return { created, source }
  }, { timeout: 20000 })
  return view(await transmit(db, record.created, issuer, record.source))
}

/** Las ventas con numeración POS son tiquetes; las demás, facturas. */
export const isTicket = async (db, prefix) => (await db.resolution.findFirst({ where: { prefix }, select: { kind: true } }))?.kind === 'POS'

export async function sendInvoice(db, id, userId) {
  const invoice = await db.invoice.findUnique({ where: { id }, select: { orderPrefix: true } })
  if (!invoice) throw new Error('Factura no encontrada')
  return (await isTicket(db, invoice.orderPrefix) ? sendTicket : sendElectronicInvoice)(db, id, userId)
}

const sendTicket = (db, id, userId) => send(db, { invoiceId: id }, userId, async (tx, issuer) => {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`
  const invoice = await tx.invoice.findUnique({
    where: { id }, include: { details: { include: { product: true }, orderBy: { id: 'asc' } }, payments: { take: 1, orderBy: { createdAt: 'asc' } }, creditNotes: { take: 1, select: { id: true } } }
  })
  return { source: await ticketSource(tx, invoice, issuer, colombianNow()), locked: id }
}, 'pos')

const sendElectronicInvoice = (db, id, userId) => send(db, { invoiceId: id }, userId, async (tx, issuer) => {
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
  throw new Error(`Primero envía a la DIAN la venta ${invoice.orderPrefix}-${invoice.orderId}: la nota se apoya en ella`)
}

const LOCK = {
  CREDIT_NOTE: (tx, id) => tx.$queryRaw`SELECT id FROM "CreditNote" WHERE id = ${id} FOR UPDATE`,
  DEBIT_NOTE: (tx, id) => tx.$queryRaw`SELECT id FROM "DebitNote" WHERE id = ${id} FOR UPDATE`
}

export async function sendNote(db, kind, id, userId) {
  const { model, key } = NOTES[kind]
  const about = await db[model].findUnique({ where: { id }, select: { invoice: { select: { orderPrefix: true } } } })
  if (!about) throw new Error('Nota no encontrada')
  const ticket = await isTicket(db, about.invoice.orderPrefix)
  return send(db, { [key]: id }, userId, async (tx, issuer) => {
    await LOCK[kind](tx, id)
    const note = await tx[model].findUnique({ where: { id }, include: { invoice: true, details: { include: { product: true }, orderBy: { id: 'asc' } } } })
    const reference = await referenceOf(tx, note.invoice)
    if (ticket) return { source: await ticketNoteSource(tx, kind, note, issuer.supplier, reference, colombianNow()) }
    const build = kind === 'CREDIT_NOTE' ? creditNoteSource : debitNoteSource
    return { source: await build(tx, note, issuer.supplier, reference, colombianNow()) }
  }, ticket ? 'pos' : 'invoice')
}

export const sendSupport = (db, id, userId, options) => send(db, { supportDocumentId: id }, userId, async (tx, issuer) => {
  await tx.$queryRaw`SELECT id FROM "SupportDocument" WHERE id = ${id} FOR UPDATE`
  const document = await tx.supportDocument.findUnique({ where: { id }, include: { supplier: true, details: { include: { product: true }, orderBy: { id: 'asc' } } } })
  if (!document) throw new Error('Documento soporte no encontrado')
  if (document.status === 'CANCELLED') throw new Error('El documento está anulado')
  if (document.details.some((d) => d.taxKind === null)) throw new Error('Este documento se hizo antes de que cada ítem llevara su IVA: edítalo, revísalo y guárdalo para poder enviarlo')
  Object.assign(document, await takeSupportNumber(tx, document))
  return { source: await supportSource(tx, document, issuer.supplier, colombianNow(), options) }
}, 'support')

export const sendAdjustment = (db, id, userId) => send(db, { supportAdjustmentId: id }, userId, async (tx, issuer) => {
  await tx.$queryRaw`SELECT id FROM "SupportAdjustment" WHERE id = ${id} FOR UPDATE`
  const adjustment = await tx.supportAdjustment.findUnique({
    where: { id }, include: { details: { include: { detail: { include: { product: true } } }, orderBy: { id: 'asc' } }, supportDocument: { include: { supplier: true } } }
  })
  if (!adjustment) throw new Error('Nota de ajuste no encontrada')
  if (adjustment.status === 'CANCELLED') throw new Error('La nota de ajuste está anulada')
  const sent = await tx.dianDocument.findFirst({ where: { supportDocumentId: adjustment.supportDocumentId, status: 'ACCEPTED' } })
  if (!sent) throw new Error('Primero envía a la DIAN el documento soporte: la nota se apoya en él')
  const reference = { number: sent.number, uuid: sent.uuid, date: colombianNow(sent.issuedAt).date }
  return { source: adjustmentSource(adjustment, adjustment.supportDocument, issuer.supplier, reference, colombianNow()) }
}, 'support')

export async function documentsOf(db, where) {
  const records = await db.dianDocument.findMany({ where: { ...where, isTest: false }, orderBy: { id: 'desc' } })
  return records.map(view)
}

// Un tiquete devuelto completo queda anulado, pero la DIAN lo necesita junto con su nota.
const ticketsToSend = (prefixes, since) => ({
  orderPrefix: { in: prefixes }, createdAt: { gte: since }, status: { not: 'DRAFT' }, OR: [{ status: { not: 'CANCELLED' } }, { creditNotes: { some: {} } }]
})

/**
 * Tiquetes y notas del punto de venta que no alcanzaron a salir. Corre sola: lo
 * que la DIAN rechazó queda para que alguien lo corrija y lo envíe.
 */
export async function sendPendingTickets(db) {
  const settings = await settingsOf(db)
  if (settings?.mode !== 'OWN_SOFTWARE' || settings.posEnvironment !== 'PRODUCTION') return 0
  const pos = (await db.resolution.findMany({ where: { kind: 'POS' }, select: { prefix: true } })).map((r) => r.prefix)
  if (!pos.length) return 0
  const since = settings.posProductionAt ?? new Date()
  // Lo de los últimos dos minutos lo puede estar enviando la caja.
  const before = new Date(Date.now() - 2 * 60 * 1000)
  const untouched = { every: { status: 'PENDING', updatedAt: { lt: before } } }
  const invoices = await db.invoice.findMany({
    where: { ...ticketsToSend(pos, since), createdAt: { gte: since, lt: before }, openingBalanceId: null, dianStatus: { in: ['NOT_SENT', 'PENDING'] }, dianDocuments: untouched },
    select: { id: true }, orderBy: { id: 'asc' }, take: 200
  })
  const noteWhere = { createdAt: { gte: since, lt: before }, invoice: { orderPrefix: { in: pos } }, dianDocuments: untouched }
  let sent = 0
  const attempt = async (action, label) => {
    try {
      const { status } = await action()
      if (status === 'ACCEPTED') sent++
      return status !== 'PENDING' // sin respuesta: se deja para la próxima vuelta
    } catch (error) {
      console.error(`[dian] No salió ${label}:`, error.message)
      return true
    }
  }
  for (const { id } of invoices) if (!await attempt(() => sendInvoice(db, id, null), `la venta ${id}`)) return sent
  for (const kind of Object.keys(NOTES)) {
    const notes = await db[NOTES[kind].model].findMany({ where: { ...noteWhere, invoice: { ...noteWhere.invoice, dianStatus: 'ACCEPTED' } }, select: { id: true }, orderBy: { id: 'asc' }, take: 100 })
    for (const { id } of notes) if (!await attempt(() => sendNote(db, kind, id, null), `la nota ${id}`)) return sent
  }
  return sent
}

/** Lo que falta por enviar y lo último que se envió. */
export async function outbox(db) {
  const settings = await settingsOf(db)
  const inProduction = (scope) => settings?.mode === 'OWN_SOFTWARE' && settings[SCOPES[scope].environment] === 'PRODUCTION'
  const sinceOf = (scope) => settings?.[SCOPES[scope].productionAt] ?? new Date()
  const ready = inProduction('invoice') || inProduction('pos')
  const numbered = await db.resolution.findMany({ where: { OR: [{ technicalKey: { not: null } }, { kind: 'POS' }] }, select: { prefix: true, kind: true } })
  const pos = numbered.filter((r) => r.kind === 'POS').map((r) => r.prefix)
  const none = { id: { in: [] } }
  const invoiceWhere = {
    dianStatus: { in: ['NOT_SENT', 'PENDING', 'REJECTED'] }, openingBalanceId: null,
    OR: [
      inProduction('invoice') ? { orderPrefix: { in: numbered.filter((r) => r.kind !== 'POS').map((r) => r.prefix) }, createdAt: { gte: sinceOf('invoice') }, status: { notIn: ['DRAFT', 'CANCELLED'] } } : none,
      inProduction('pos') ? ticketsToSend(pos, sinceOf('pos')) : none
    ]
  }
  const noteWhere = {
    dianDocuments: { none: { status: 'ACCEPTED' } },
    OR: [
      inProduction('invoice') ? { createdAt: { gte: sinceOf('invoice') }, invoice: { dianStatus: { in: ['ACCEPTED', 'REGISTERED'] }, orderPrefix: { notIn: pos } } } : none,
      inProduction('pos') ? { createdAt: { gte: sinceOf('pos') }, invoice: { dianStatus: 'ACCEPTED', orderPrefix: { in: pos } } } : none
    ]
  }
  const noteFields = { select: { id: true, amount: true, createdAt: true, invoice: { select: { orderPrefix: true, orderId: true, orderReceiverName: true } }, dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { status: true, message: true, errors: true } } }, where: noteWhere, orderBy: { id: 'desc' }, take: 100 }
  const [invoices, total, creditNotes, debitNotes, records] = ready
    ? await Promise.all([
      db.invoice.findMany({
        where: invoiceWhere, orderBy: { id: 'desc' }, take: 200,
        select: { id: true, orderPrefix: true, orderId: true, orderReceiverName: true, orderTotalAfterTax: true, orderTotalDesc: true, createdAt: true, dianDocuments: { orderBy: { id: 'desc' }, take: 1, select: { status: true, message: true, errors: true } } }
      }),
      db.invoice.count({ where: invoiceWhere }),
      db.creditNote.findMany(noteFields), db.debitNote.findMany(noteFields),
      db.dianDocument.findMany({ where: { isTest: false, ...NOT_PAYROLL }, orderBy: { id: 'desc' }, take: 100 })
    ])
    : [[], 0, [], [], await db.dianDocument.findMany({ where: { isTest: false, ...NOT_PAYROLL }, orderBy: { id: 'desc' }, take: 100 })]
  const support = await pendingSupport(db, settings)
  const last = (row) => row.dianDocuments[0] ?? null
  const isPos = (row) => pos.includes(row.orderPrefix)
  const note = (kind, label) => (n) => ({
    kind, ticket: isPos(n.invoice), id: n.id, number: `${label}${n.id}`, customer: n.invoice.orderReceiverName, total: Number(n.amount), createdAt: n.createdAt, last: last(n),
    about: `${n.invoice.orderPrefix}-${n.invoice.orderId}`
  })
  const users = await db.user.findMany({ where: { id: { in: [...new Set(records.map((r) => r.userId).filter(Boolean))] } }, select: { id: true, name: true } })
  const names = new Map(users.map((u) => [u.id, u.name]))
  return {
    mode: settings?.mode ?? 'NONE', environment: settings?.environment ?? 'TEST', supportEnvironment: settings?.supportEnvironment ?? 'TEST', posEnvironment: settings?.posEnvironment ?? 'TEST', posPrefixes: pos, certificate: certificateInfo(settings),
    pending: [
      ...invoices.map((i) => ({
        kind: 'INVOICE', ticket: isPos(i), id: i.id, number: `${i.orderPrefix}-${i.orderId}`, customer: i.orderReceiverName,
        total: Number(i.orderTotalAfterTax) - Number(i.orderTotalDesc), createdAt: i.createdAt, last: last(i)
      })),
      ...creditNotes.map(note('CREDIT_NOTE', 'NC')), ...debitNotes.map(note('DEBIT_NOTE', 'ND')), ...support
    ],
    morePending: Math.max(0, total - invoices.length),
    documents: records.map((r) => ({ ...view(r), user: names.get(r.userId) ?? null }))
  }
}

async function pendingSupport(db, settings) {
  if (settings?.mode !== 'OWN_SOFTWARE' || settings.supportEnvironment !== 'PRODUCTION') return []
  const since = { gte: settings.supportProductionAt ?? new Date() }
  const last = { orderBy: { id: 'desc' }, take: 1, select: { status: true, message: true, errors: true } }
  const [documents, adjustments] = await Promise.all([
    db.supportDocument.findMany({
      where: { status: 'DRAFT', dianStatus: { in: ['NOT_SENT', 'PENDING', 'REJECTED'] }, createdAt: since },
      select: { id: true, prefix: true, number: true, supplierName: true, total: true, createdAt: true, dianDocuments: last }, orderBy: { id: 'desc' }, take: 100
    }),
    db.supportAdjustment.findMany({
      where: { status: 'ACTIVE', createdAt: since, dianDocuments: { none: { status: 'ACCEPTED' } } },
      select: { id: true, total: true, createdAt: true, dianDocuments: last, supportDocument: { select: { prefix: true, number: true, supplierName: true } } }, orderBy: { id: 'desc' }, take: 100
    })
  ])
  return [
    ...documents.map((d) => ({ kind: 'SUPPORT_DOCUMENT', id: d.id, number: d.number ? `${d.prefix}-${d.number}` : 'sin número', customer: d.supplierName, total: d.total, createdAt: d.createdAt, last: d.dianDocuments[0] ?? null })),
    ...adjustments.map((a) => ({
      kind: 'SUPPORT_ADJUSTMENT', id: a.id, number: `NAS${a.id}`, customer: a.supportDocument.supplierName, total: a.total, createdAt: a.createdAt, last: a.dianDocuments[0] ?? null,
      about: `${a.supportDocument.prefix}-${a.supportDocument.number}`
    }))
  ]
}

/* ───────────── Set de pruebas ───────────── */

const isSetApproved = (text) => /set de pruebas?.*(aceptad|aprobad)/i.test(text)
const approveTests = (db, scope) => {
  const field = SCOPES[scope].approvedAt
  return db.electronicInvoiceSettings.updateMany({ where: { [field]: null }, data: { [field]: new Date() } })
}

export async function listTests(db, scope = 'invoice') {
  const records = await db.dianDocument.findMany({ where: { isTest: true, kind: SCOPES[scope].kinds }, orderBy: { id: 'desc' }, take: 200 })
  return records.map(view)
}

// La que usa el portal para el set de documento soporte. Se puede cambiar en
// Configuración por la que muestre: el anexo técnico no la trae escrita.
export const SUPPORT_TEST_NUMBERING = { number: '18760000001', prefix: 'SEDS', first: 984000000, last: 985000000, from: '2022-01-01', to: '2030-12-31' }

/** Arma, firma y manda un documento del set. La pantalla llama una vez por cada uno. */
export async function sendTest(db, kind, userId) {
  if (kind !== 'INVOICE' && !NOTES[kind] && !isSupport(kind) && !POS_KINDS.includes(kind) && !isPayroll(kind)) throw new Error('Documento de prueba no válido')
  const scope = scopeOfKind(kind)
  const issuer = await issuerOf(db, scope)
  const testSetId = issuer.settings[SCOPES[scope].testSetId]
  const { base, aBase } = SCOPES[scope]
  if (!testSetId) throw new Error('Escribe el identificador del set de pruebas')
  const record = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM electronic_invoice_settings WHERE id = 1 FOR UPDATE`
    const today = await tx.dianDocument.count({ where: { isTest: true, createdAt: { gt: new Date(Date.now() - DAY) } } })
    if (today >= TEST_LIMIT) throw new Error(`Ya enviaste ${TEST_LIMIT} documentos de prueba en las últimas 24 horas. Revisa las respuestas antes de seguir`)
    const reference = kind !== base && await tx.dianDocument.findFirst({
      where: { isTest: true, kind: scope === 'payroll' ? { in: ['PAYROLL', 'PAYROLL_REPLACE'] } : base, trackId: { not: null }, status: { not: 'REJECTED' } }, orderBy: { id: 'desc' }
    })
    if (kind !== base && !reference) throw new Error(`Envía primero al menos ${aBase} de prueba: la nota se apoya en ${scope === 'invoice' ? 'ella' : 'él'}`)
    const last = await tx.dianDocument.findFirst({ where: { isTest: true, kind: scope === 'payroll' ? SCOPES.payroll.kinds : kind }, orderBy: { id: 'desc' } })
    const previous = last ? Number(/\d+$/.exec(last.number)[0]) : 0
    const now = colombianNow()
    const about = reference && { number: reference.number, uuid: reference.uuid, date: colombianNow(reference.issuedAt).date }
    const numbering = scope === 'pos' ? issuer.settings.posTestNumbering ?? POS_TEST_NUMBERING : issuer.settings.supportTestNumbering ?? SUPPORT_TEST_NUMBERING
    // Con otra numeración de prueba se vuelve a empezar desde su primer número.
    const continues = last && last.number.startsWith(numbering.prefix) && previous >= numbering.first
    const sequence = kind === base && scope !== 'payroll' ? (continues ? previous - numbering.first + 2 : 1) : previous + 1
    const source = scope === 'payroll' ? payrollTestSource({ kind, supplier: issuer.supplier, now, reference: about, sequence })
      : scope === 'support' ? supportTestSource({ kind, company: issuer.supplier, now, reference: about, numbering, sequence })
      : scope === 'pos' ? ticketTestSource({ kind, supplier: issuer.supplier, maker: issuer.maker, now, reference: about, numbering, sequence })
      : testSource({ kind, supplier: issuer.supplier, now, sequence: (kind === 'INVOICE' && last ? previous - 990000000 : previous) + 1, reference: about })
    if (['support', 'pos'].includes(scope) && kind === base && Number(/\d+$/.exec(source.number)[0]) > numbering.last) throw new Error('Se acabaron los números de prueba: revisa la numeración que muestra el portal de la DIAN')
    return createRecord(tx, source, issuer, { environment: 'TEST', isTest: true, userId })
  }, { timeout: 20000 })

  try {
    const { trackId, errors } = await dian.sendTestSet({ ...await packed(record), testSetId }, issuer.signer)
    if (errors.some(isSetApproved)) {
      // La DIAN ya no recibe más pruebas: ese documento no se envió ni se rechazó.
      await approveTests(db, scope)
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
export async function refreshTests(db, scope = 'invoice') {
  const waiting = await db.dianDocument.findMany({ where: { isTest: true, kind: SCOPES[scope].kinds, status: 'PENDING', trackId: { not: null } }, take: 30, orderBy: { id: 'asc' } })
  if (waiting.length) {
    const issuer = await issuerOf(db, scope)
    // De a pocos, para no saturar el servicio.
    for (let i = 0; i < waiting.length; i += 5) {
      await Promise.all(waiting.slice(i, i + 5).map(async (record) => settle(db, record, await dian.getStatusZip(record.trackId, issuer.signer), issuer)))
    }
  }
  return listTests(db, scope)
}

/* ───────────── Producción y numeración ───────────── */

export async function setEnvironment(db, environment, userId, scope = 'invoice') {
  const { environment: field, productionAt, kinds, name } = SCOPES[scope]
  if (!['TEST', 'PRODUCTION'].includes(environment)) throw new Error('Elige pruebas o producción')
  if (environment === 'PRODUCTION') await issuerOf(db, scope)
  else if (await db.dianDocument.count({ where: { isTest: false, kind: kinds } })) throw new Error(`Ya enviaste ${name} de verdad: no se puede volver a pruebas`)
  const current = await settingsOf(db)
  await db.electronicInvoiceSettings.update({
    where: { id: 1 },
    data: { [field]: environment, updatedBy: userId, ...(environment === 'PRODUCTION' ? { [productionAt]: current[productionAt] ?? new Date() } : {}) }
  })
}

const USES = { INVOICE: 'facturas', SUPPORT: 'documentos soporte', POS: 'tiquetes POS' }

/**
 * Trae de la DIAN las numeraciones autorizadas a este software. La respuesta no
 * dice cuál es de tiquetes: en ese caso se muestran y la persona elige (`prefix`).
 */
export async function importNumbering(db, scope = 'invoice', prefix = null) {
  const { software, signer, supplier } = await issuerOf(db, scope)
  const { code, description, ranges } = await dian.getNumberingRange({ nit: supplier.id, softwareId: software.id }, signer)
  if (code !== '100') throw new Error(`La DIAN respondió: ${description || 'no hay numeración para mostrar'}`)
  if (!ranges.length) throw new Error('La DIAN no tiene numeraciones asociadas a este software. Asócialas en su portal: Numeración de facturación → Asociar prefijo')

  const today = colombianNow().date
  const saved = []
  const skipped = []
  if (scope === 'pos' && !prefix) {
    const known = await db.resolution.findMany({ select: { prefix: true, kind: true, currentNumber: true, fromNumber: true } })
    const choices = ranges.filter((r) => {
      const current = known.find((k) => k.prefix === r.prefix)
      return r.prefix && r.validTo?.slice(0, 10) >= today && (!current || current.kind === 'POS' || current.currentNumber < current.fromNumber)
    })
    if (!choices.length) throw new Error('La DIAN no tiene otra numeración vigente asociada a este software. Solicita la de documento equivalente electrónico POS en su portal y asóciale el prefijo')
    return { saved, skipped, choices: choices.map((r) => ({ prefix: r.prefix, from: r.fromNumber, to: r.toNumber, number: r.resolutionNumber, current: known.find((k) => k.prefix === r.prefix)?.kind ?? null })) }
  }
  for (const range of ranges) {
    if (prefix && range.prefix !== prefix) continue
    if (!range.prefix) { skipped.push('una numeración sin prefijo (Bi360 trabaja con prefijo)'); continue }
    if (range.validTo?.slice(0, 10) < today) { skipped.push(`${range.prefix} (vencida)`); continue }
    const data = { ...range, resolutionDate: range.resolutionDate?.slice(0, 10), validFrom: range.validFrom?.slice(0, 10), validTo: range.validTo?.slice(0, 10) }
    // Solo las de facturas traen clave técnica.
    data.kind = scope === 'pos' ? 'POS' : range.technicalKey ? 'INVOICE' : 'SUPPORT'
    const current = await db.resolution.findFirst({ where: { prefix: range.prefix } })
    // La que ya se marcó como POS sigue siéndolo: solo se actualizan sus fechas y su rango.
    if (current?.kind === 'POS') data.kind = 'POS'
    if (current && current.kind !== data.kind && scope !== 'pos') {
      skipped.push(`${range.prefix}: aquí está como numeración de ${USES[current.kind]}`)
      continue
    }
    try {
      if (current) await resolutions.update(db, current.id, data)
      else await resolutions.create(db, data)
      saved.push(range.prefix)
    } catch (error) { skipped.push(`${range.prefix}: ${error.message}`) }
  }
  return { saved, skipped }
}
