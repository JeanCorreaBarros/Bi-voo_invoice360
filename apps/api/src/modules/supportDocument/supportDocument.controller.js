import { SUPPLIER_FIELDS, partyData, partyError } from '../../lib/parties.js'
import * as suppliers from '../supplier/supplier.service.js'
import { sendAdjustment, sendSupport } from '../dian/dian.service.js'
import * as service from './supportDocument.service.js'
import { renderAdjustment, renderSupportDocument } from './supportDocument.pdf.js'

const fail = (res, error) => {
  // Los errores de la base no se le muestran a la persona.
  const isInternal = Boolean(error.code) || /^Prisma/.test(error.name)
  if (isInternal) console.error('[support-documents]', error)
  res.status(400).json({ ok: false, message: isInternal ? 'No se pudo completar la operación' : error.message, ...(error.late ? { late: true } : {}) })
}
const idOf = (req) => Number(req.params.id)
const reply = (action, status = 200) => async (req, res) => {
  try { res.status(status).json({ ok: true, data: await action(req) }) } catch (error) { fail(res, error) }
}
// `entity` es lo que queda en Auditoría.
const recorded = (action, status = 200) => async (req, res) => {
  try {
    const data = await action(req)
    const { id, code, supplierName, supplierNit, total, status: state, dianStatus, adjusted } = data
    res.status(status).json({ ok: true, data, entity: { id, code, supplierName, supplierNit, total, status: state, dianStatus, adjusted } })
  } catch (error) { fail(res, error) }
}
const file = (render) => async (req, res) => {
  try {
    const { code, pdf } = await render(req.db, idOf(req))
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename=${code.replace(/ /g, '-')}.pdf`)
    res.send(pdf)
  } catch (error) { fail(res, error) }
}

export const create = recorded((req) => service.createSupportDocument(req.db, req.body ?? {}, req.user.id), 201)
export const update = recorded((req) => service.updateSupportDocument(req.db, idOf(req), req.body ?? {}, req.user.id))
export const cancel = recorded((req) => service.cancelSupportDocument(req.db, idOf(req)))
export const adjust = recorded((req) => service.createAdjustment(req.db, idOf(req), req.body ?? {}, req.user.id), 201)
export const cancelAdjustment = recorded((req) => service.cancelAdjustment(req.db, idOf(req)))
export const list = reply((req) => service.listSupportDocuments(req.db))
export const getById = reply((req) => service.getSupportDocumentById(req.db, idOf(req)))
export const options = reply((req) => service.formOptions(req.db, req.companyModules))
export const fromPurchase = reply((req) => service.draftFromPurchase(req.db, idOf(req)))
export const send = reply((req) => sendSupport(req.db, idOf(req), req.user.id, { late: req.body?.late === true }))
export const sendNote = reply((req) => sendAdjustment(req.db, idOf(req), req.user.id))
export const pdf = file(renderSupportDocument)
export const notePdf = file(renderAdjustment)

// Quien hace documentos soporte registra a sus vendedores, tenga o no el módulo de Compras.
export const saveSupplier = async (req, res) => {
  try {
    const data = partyData(req.body, SUPPLIER_FIELDS)
    const supplier = req.params.id ? await suppliers.update(req.db, req.params.id, data) : await suppliers.create(req.db, data)
    res.json({ ok: true, data: supplier, entity: supplier })
  } catch (error) { res.status(400).json({ ok: false, message: partyError(error, 'proveedor') }) }
}
