import { encrypt } from '../../lib/crypto.js'
import { missingCustomerData, verificationDigit } from '../../lib/parties.js'
import { toBusinessDay } from '../../lib/dates.js'
import { POS_TEST_NUMBERING, softwareMaker } from '../dian/posSource.js'
import { certificateInfo, documentsOf, isTicket, SUPPORT_TEST_NUMBERING } from '../dian/dian.service.js'

// Un CUFE real son 96 caracteres hexadecimales (SHA-384).
export const isCufe = (value) => /^[0-9a-f]{96}$/i.test(value ?? '')

const MODES = ['NONE', 'DIAN_FREE', 'OWN_SOFTWARE']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const defaults = { mode: 'NONE', environment: 'TEST', softwareId: null, testSetId: null }

async function loadSettings(db) {
  return (await db.electronicInvoiceSettings.findFirst()) ?? defaults
}

export async function getSettings(db) {
  const s = await loadSettings(db)
  return {
    mode: s.mode,
    environment: s.environment,
    softwareId: s.softwareId,
    testSetId: s.testSetId,
    hasPin: Boolean(s.pinCiphertext),
    certificate: certificateInfo(s),
    testApprovedAt: s.testApprovedAt ?? null,
    productionAt: s.productionAt ?? null,
    updatedAt: s.updatedAt ?? null,
    support: {
      environment: s.supportEnvironment ?? 'TEST', softwareId: s.supportSoftwareId ?? null, hasPin: Boolean(s.supportPinCiphertext), testSetId: s.supportTestSetId ?? null,
      numbering: s.supportTestNumbering ?? SUPPORT_TEST_NUMBERING, testApprovedAt: s.supportTestApprovedAt ?? null
    },
    pos: {
      environment: s.posEnvironment ?? 'TEST', softwareId: s.posSoftwareId ?? null, hasPin: Boolean(s.posPinCiphertext), testSetId: s.posTestSetId ?? null,
      numbering: s.posTestNumbering ?? POS_TEST_NUMBERING, testApprovedAt: s.posTestApprovedAt ?? null, makerReady: Boolean(await softwareMaker())
    },
    event: { environment: s.eventEnvironment ?? 'TEST', softwareId: s.eventSoftwareId ?? null, hasPin: Boolean(s.eventPinCiphertext) },
    payroll: {
      environment: s.payrollEnvironment ?? 'TEST', softwareId: s.payrollSoftwareId ?? null, hasPin: Boolean(s.payrollPinCiphertext), testSetId: s.payrollTestSetId ?? null, testApprovedAt: s.payrollTestApprovedAt ?? null
    },
    checklist: await buildChecklist(db, s)
  }
}

function testNumbering(value) {
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v : null)
  const numbering = {
    number: String(value?.number ?? '').trim(), prefix: String(value?.prefix ?? '').trim().toUpperCase(),
    first: Number(value?.first), last: Number(value?.last), from: day(value?.from), to: day(value?.to)
  }
  if (!/^\d{5,20}$/.test(numbering.number) || !/^[A-Z0-9]{1,10}$/.test(numbering.prefix) || !Number.isInteger(numbering.first) || numbering.first < 1
    || !Number.isInteger(numbering.last) || numbering.last <= numbering.first || !numbering.from || !numbering.to || numbering.to < numbering.from) {
    throw new Error('Revisa la numeración de pruebas: copia los datos que muestra el portal de la DIAN')
  }
  return numbering
}

export async function saveSettings(db, body, userId) {
  const data = { updatedBy: userId }
  if (body.mode !== undefined) {
    if (!MODES.includes(body.mode)) throw new Error('Elige cómo factura electrónicamente la empresa')
    data.mode = body.mode
  }
  for (const [key, label] of [
    ['softwareId', 'identificador del software'], ['testSetId', 'identificador del set de pruebas'],
    ['supportSoftwareId', 'identificador del software'], ['supportTestSetId', 'identificador del set de pruebas'],
    ['posSoftwareId', 'identificador del software'], ['posTestSetId', 'identificador del set de pruebas'], ['eventSoftwareId', 'identificador del software'],
    ['payrollSoftwareId', 'identificador del software'], ['payrollTestSetId', 'identificador del set de pruebas']
  ]) {
    if (body[key] === undefined) continue
    const value = String(body[key] ?? '').trim() || null
    if (value && !UUID.test(value)) throw new Error(`El ${label} no tiene el formato que entrega la DIAN`)
    data[key] = value
  }
  // El PIN solo se cambia si escriben uno nuevo.
  for (const field of ['pin', 'supportPin', 'posPin', 'eventPin', 'payrollPin']) {
    const pin = String(body[field] ?? '').trim()
    if (!pin) continue
    if (!/^\w{4,20}$/.test(pin)) throw new Error('El PIN del software no es válido: son los números que escribiste al registrarlo en la DIAN')
    const secret = encrypt(pin)
    Object.assign(data, { [`${field}Ciphertext`]: secret.ciphertext, [`${field}Iv`]: secret.iv, [`${field}AuthTag`]: secret.authTag })
  }
  // Sin software propio, el documento soporte, el tiquete y los avisos usan el de facturas con su PIN.
  for (const scope of ['support', 'pos', 'event', 'payroll']) {
    const [id, pin, numbering] = [`${scope}SoftwareId`, `${scope}Pin`, `${scope}TestNumbering`]
    if (data[id] === null) Object.assign(data, { [`${pin}Ciphertext`]: null, [`${pin}Iv`]: null, [`${pin}AuthTag`]: null })
    else if (data[id] && !data[`${pin}Ciphertext`] && !(await loadSettings(db))[`${pin}Ciphertext`]) throw new Error('Escribe el PIN de ese software')
    if (['support', 'pos'].includes(scope) && body[numbering] !== undefined) data[numbering] = testNumbering(body[numbering])
  }
  await db.electronicInvoiceSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })
  return getSettings(db)
}

// Lo que falta para poder facturar electrónicamente, con datos de verdad.
// `tab` es la pestaña de Configuración donde se arregla.
async function buildChecklist(db, settings) {
  if (settings.mode === 'NONE') return []

  const [company, resolutions, customers] = await Promise.all([
    db.companyProfile.findFirst(),
    db.resolution.findMany({ where: { active: true, kind: 'INVOICE' } }),
    db.customer.findMany({
      where: { active: true },
      select: { nit: true, documentType: true, personType: true, address: true, municipalityCode: true, email: true }
    })
  ])
  const incomplete = customers.filter((c) => missingCustomerData(c).length > 0).length
  const today = toBusinessDay()
  const complete = resolutions.filter((r) => r.resolutionNumber && r.resolutionDate && r.validFrom && r.validTo)
  const usable = complete.filter((r) => toBusinessDay(r.validTo.toISOString()) >= today && r.currentNumber < r.toNumber)
  const dvOk = Boolean(company?.nit) && company.dv === verificationDigit(company.nit)

  const items = [
    { label: 'NIT y dígito de verificación de la empresa', ok: dvOk, tab: 'info-general',
      hint: dvOk ? null : company?.nit ? `Para el NIT ${company.nit} el dígito es ${verificationDigit(company.nit)}` : 'Escribe el NIT' },
    { label: 'Tipo de persona y responsabilidad tributaria', ok: Boolean(company?.personType && company?.taxResponsibility), tab: 'legal' },
    { label: 'Correo y dirección de la empresa', ok: Boolean(company?.email && company?.address), tab: 'contacto' },
    { label: 'Municipio de la empresa', ok: Boolean(company?.municipalityCode), tab: 'ubicacion' },
    { label: 'Numeración autorizada por la DIAN y vigente', ok: usable.length > 0, tab: 'resoluciones',
      hint: usable.length ? null : complete.length ? 'La que tienes está vencida o sin números disponibles' : 'Escribe el número, la fecha y la vigencia de la autorización' },
    { label: 'Datos completos de los clientes', ok: customers.length > 0 && incomplete === 0, href: '/clientes?completar=1',
      hint: incomplete ? `A ${incomplete} de ${customers.length} les faltan datos obligatorios` : customers.length ? null : 'Todavía no hay clientes' }
  ]
  if (settings.mode === 'OWN_SOFTWARE') {
    const certificate = certificateInfo(settings)
    items.push(
      { label: 'Clave técnica de la numeración', ok: usable.some((r) => r.technicalKey),
        hint: 'Se trae de la DIAN en el paso 4, cuando el software quede en producción' },
      { label: 'Identificador y PIN del software', ok: Boolean(settings.softwareId && settings.pinCiphertext) },
      { label: 'Certificado digital vigente', ok: Boolean(certificate && certificate.daysLeft >= 0),
        hint: certificate ? 'El que subiste está vencido' : 'Súbelo en el paso 2' }
    )
  }
  return items
}

/** La factura se hizo en la herramienta gratuita de la DIAN: aquí se deja constancia. */
export async function registerCufe(db, invoiceId, { cufe, number }, userId) {
  const value = String(cufe ?? '').replace(/\s/g, '').toLowerCase()
  const dianNumber = String(number ?? '').trim().toUpperCase()
  if (!isCufe(value)) throw new Error('El CUFE no es válido: son 96 caracteres, cópialo completo de la factura de la DIAN')
  if (!dianNumber || dianNumber.length > 40) throw new Error('Escribe el número con el que salió la factura en la DIAN')

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`
    const { mode } = await loadSettings(tx)
    if (mode !== 'DIAN_FREE') throw new Error('Primero elige «Facturación gratuita de la DIAN» en Configuración → Factura electrónica')
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } })
    if (!invoice) throw new Error('Factura no encontrada')
    if (invoice.openingBalanceId) throw new Error('Es un saldo inicial del programa anterior, no una factura de Bi360')
    if (invoice.status === 'CANCELLED') throw new Error('La factura está anulada')
    if (invoice.status === 'DRAFT') throw new Error('La factura es un borrador: cámbiale el estado primero')
    if (['ACCEPTED', 'PENDING'].includes(invoice.dianStatus)) throw new Error('Esta factura se envió a la DIAN desde Bi360')
    if (invoice.dianStatus === 'REGISTERED') throw new Error('Esta factura ya tiene CUFE. Si quedó mal, quítalo primero')

    const other = await tx.invoice.findFirst({ where: { cufe: value, id: { not: invoiceId } } })
    if (other) throw new Error(`Ese CUFE ya está en la factura ${other.orderPrefix}-${other.orderId}`)

    await tx.invoice.update({ where: { id: invoiceId }, data: { cufe: value, dianStatus: 'REGISTERED' } })
    await tx.electronicDocument.create({
      data: { invoiceId, action: 'REGISTERED', channel: 'DIAN_FREE', number: dianNumber, cufe: value, userId }
    })
  }).then(() => getInvoiceDocument(db, invoiceId))
}

/** Corrige un CUFE escrito en la factura equivocada. Queda en el historial. */
export async function removeCufe(db, invoiceId, { reason }, userId) {
  const detail = String(reason ?? '').trim()
  if (detail.length < 5) throw new Error('Escribe por qué lo quitas')
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } })
    if (invoice?.dianStatus !== 'REGISTERED') throw new Error('Esta factura no tiene un CUFE registrado')
    await tx.electronicDocument.create({
      data: { invoiceId, action: 'REMOVED', channel: 'DIAN_FREE', cufe: invoice.cufe, detail, userId }
    })
    await tx.invoice.update({ where: { id: invoiceId }, data: { cufe: '', dianStatus: 'NOT_SENT' } })
  })
  return getInvoiceDocument(db, invoiceId)
}

export async function getInvoiceDocument(db, invoiceId) {
  const [settings, invoice, history, sent] = await Promise.all([
    loadSettings(db),
    db.invoice.findUnique({ where: { id: invoiceId }, select: { orderPrefix: true, cufe: true, dianStatus: true, emailedAt: true, emailedTo: true } }),
    db.electronicDocument.findMany({ where: { invoiceId }, orderBy: { createdAt: 'desc' } }),
    documentsOf(db, { invoiceId })
  ])
  if (!invoice) throw new Error('Factura no encontrada')
  const users = await db.user.findMany({ where: { id: { in: history.map((h) => h.userId).filter(Boolean) } }, select: { id: true, name: true } })
  const names = new Map(users.map((u) => [u.id, u.name]))
  const ticket = await isTicket(db, invoice.orderPrefix)
  const accepted = invoice.dianStatus === 'ACCEPTED' ? sent.find((d) => d.status === 'ACCEPTED') : null
  const registered = invoice.dianStatus === 'REGISTERED' || Boolean(accepted)
  return {
    mode: settings.mode,
    environment: ticket ? settings.posEnvironment : settings.environment,
    ticket,
    status: invoice.dianStatus,
    registered,
    documentId: accepted?.id ?? null,
    cufe: registered ? invoice.cufe : null,
    number: accepted?.number ?? (registered ? history.find((h) => h.action === 'REGISTERED')?.number ?? null : null),
    sent,
    emailedAt: invoice.emailedAt,
    emailedTo: invoice.emailedTo,
    history: history.map(({ userId, ...h }) => ({ ...h, user: names.get(userId) ?? null }))
  }
}

