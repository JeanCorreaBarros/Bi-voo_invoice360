import { SECTIONS } from './sections.js'
import { buildTemplate, readWorkbook } from './excel.js'
import { readForeignFile } from './foreignFile.js'
import { analyzeSheets, convertSheet, fieldsOf } from './foreignMapping.js'
import * as service from './openingBalance.service.js'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res)
  } catch (error) {
    // Los errores de Prisma traen detalles internos: no se muestran tal cual.
    const internal = error.name?.startsWith('PrismaClient')
    if (internal) console.error('Saldos iniciales:', error)
    const message = error.code === 'P2002'
      ? 'Alguien creó al mismo tiempo un registro que está en tus saldos. Revisa de nuevo y confirma'
      : internal ? 'No se pudo completar la operación. No se guardó ningún cambio' : error.message
    res.status(internal && error.code !== 'P2002' ? 500 : 400).json({ ok: false, message })
  }
}

// multer entrega el nombre en latin1: las tildes llegarían dañadas.
const fileNameOf = (file) => Buffer.from(file.originalname, 'latin1').toString('utf8')

async function auditLog(req, action, id, after) {
  await req.db.auditLog.create({
    data: { userId: req.user.id, action, module: 'OPENING_BALANCE', entityId: String(id), after: after ?? undefined, ip: req.ip }
  }).catch((error) => console.error('Audit error:', error))
}

export const sections = handle(async (req, res) => {
  res.json({ ok: true, data: SECTIONS })
})

export const template = handle(async (req, res) => {
  const buffer = await buildTemplate(await service.templateContext(req.db))
  res.setHeader('Content-Type', XLSX)
  res.setHeader('Content-Disposition', 'attachment; filename=plantilla_saldos_iniciales.xlsx')
  res.send(buffer)
})

export const list = handle(async (req, res) => {
  res.json({ ok: true, data: await service.listOpeningBalances(req.db) })
})

export const getOne = handle(async (req, res) => {
  res.json({ ok: true, data: await service.getOpeningBalance(req.db, req.params.id) })
})

export const create = handle(async (req, res) => {
  res.status(201).json({ ok: true, data: await service.createDraft(req.db, req.body ?? {}, req.user.id) })
})

export const update = handle(async (req, res) => {
  res.json({ ok: true, data: await service.updateDraft(req.db, req.params.id, req.body ?? {}) })
})

export const remove = handle(async (req, res) => {
  const record = await service.deleteDraft(req.db, req.params.id)
  await auditLog(req, 'DELETE_DRAFT', record.id)
  res.json({ ok: true })
})

// Lee el Excel y devuelve las filas; no guarda nada todavía.
export const read = handle(async (req, res) => {
  if (!req.file) throw new Error('Selecciona el archivo de Excel')
  res.json({ ok: true, data: await readWorkbook(req.file.buffer), fileName: fileNameOf(req.file) })
})

// Archivo de otro programa: primero se analiza y se propone qué es cada columna;
// después se convierte con lo que la persona confirmó. No guarda nada.
export const analyzeForeign = handle(async (req, res) => {
  if (!req.file) throw new Error('Selecciona el archivo')
  const fileName = fileNameOf(req.file)
  const sheets = analyzeSheets(await readForeignFile(req.file.buffer), fileName, {
    sheet: Number(req.body?.sheet), headerRow: Number(req.body?.headerRow)
  })
  res.json({ ok: true, data: { fileName, sheets, fields: Object.fromEntries(SECTIONS.map((s) => [s.key, fieldsOf(s.key)])) } })
})

export const convertForeign = handle(async (req, res) => {
  if (!req.file) throw new Error('Selecciona el archivo')
  let options
  try {
    options = JSON.parse(req.body?.options)
  } catch {
    throw new Error('Faltan los datos de las columnas')
  }
  const sheets = await readForeignFile(req.file.buffer)
  const sheet = sheets[options?.sheet]
  if (!sheet) throw new Error('Elige la hoja del archivo')
  const knownCodes = options.section === 'accounts' ? await service.accountCodes(req.db) : undefined
  res.json({ ok: true, data: convertSheet(sheet, { ...options, knownCodes }) })
})

export const review = handle(async (req, res) => {
  res.json({ ok: true, data: await service.reviewDraft(req.db, req.params.id) })
})

export const post = handle(async (req, res) => {
  const data = await service.postOpeningBalance(req.db, req.params.id, req.body ?? {}, req.user.id)
  await auditLog(req, 'POST', data.id, data.summary)
  res.json({ ok: true, data })
})

export const undo = handle(async (req, res) => {
  const { record, kept } = await service.undoOpeningBalance(req.db, req.params.id, req.user.id)
  await auditLog(req, 'UNDO', record.id, { kept })
  res.json({ ok: true, data: record, kept })
})

export const duplicate = handle(async (req, res) => {
  res.status(201).json({ ok: true, data: await service.duplicateAsDraft(req.db, req.params.id, req.user.id) })
})
