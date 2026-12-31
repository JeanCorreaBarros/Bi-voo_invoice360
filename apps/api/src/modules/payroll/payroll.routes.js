import { Router } from 'express'
import multer from 'multer'
import { requireModule } from '../../lib/subscription.js'
import { audit } from '../../middlewares/audit.middleware.js'
import { auth } from '../../middlewares/auth.middleware.js'
import { hasPermission } from '../../middlewares/permission.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { parseEmail, sendDocumentEmail } from '../email/email.service.js'
import * as electronic from './electronic.service.js'
import * as employees from './employee.service.js'
import { certificateName, renderCertificates, subjectOf } from './income.pdf.js'
import * as income from './income.service.js'
import { employeeTemplate, importEmployees, reviewEmployees } from './import.js'
import * as novelties from './novelty.service.js'
import * as payments from './payment.service.js'
import { getPila, pilaDownload, savePilaSettings } from './pila.service.js'
import { bankWorkbook, contributionWorkbook, runWorkbook } from './payroll.excel.js'
import * as runs from './run.service.js'
import * as settings from './settings.service.js'
import { renderSlips } from './slip.pdf.js'

const router = Router()
router.use(auth, requireTenant, requireModule('payroll'))

const READ = hasPermission('payroll.read')
const MANAGE = hasPermission('payroll.manage')
const APPROVE = hasPermission('payroll.approve')

const run = (action) => async (req, res) => {
  try { await action(req, res) } catch (error) {
    const internal = error.code || error.name?.startsWith('Prisma')
    if (internal) console.error('[payroll]', error)
    res.status(400).json({ ok: false, message: internal ? 'No se pudo completar la operación' : error.message })
  }
}
const read = (action) => run(async (req, res) => res.json({ ok: true, data: await action(req) }))
// La auditoría la ven más personas que la nómina: guarda qué se tocó, sin sueldos.
const write = (module, action, handler) => [audit({ action, module }), run(async (req, res) => {
  const data = await handler(req)
  res.json({ ok: true, data, entity: { id: data?.id ?? req.params.id ?? 1, ...(data?.number ? { number: data.number } : {}), ...(data?.count !== undefined ? { count: data.count } : {}) } })
})]
const id = (req) => {
  const value = Number(req.params.id)
  if (!Number.isInteger(value) || value <= 0 || value > 2147483647) throw new Error('No encontrado')
  return value
}
const accounting = (req) => req.companyModules.includes('accounting')
const sendExcel = async (res, workbook, name) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', `attachment; filename=${name}.xlsx`)
  await workbook.xlsx.write(res)
  res.end()
}
const sendPdf = (res, pdf, name) => { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename=${name}.pdf`); res.send(pdf) }
const safe = (value) => String(value).replace(/[^\w-]/g, '')

// ───────── Ajustes ─────────
router.get('/settings', READ, read((req) => settings.getSettings(req.db, accounting(req))))
router.put('/settings', MANAGE, write('PAYROLL_SETTINGS', 'UPDATE', async (req) => ({ id: 1, ...await settings.saveSettings(req.db, req.body ?? {}, accounting(req)) })))
router.post('/rules', MANAGE, write('PAYROLL_SETTINGS', 'UPDATE', (req) => settings.saveRule(req.db, req.body ?? {}, req.user.id)))
router.delete('/rules/:id', MANAGE, write('PAYROLL_SETTINGS', 'UPDATE', (req) => settings.removeRule(req.db, id(req))))
router.get('/options', READ, read((req) => employees.formOptions(req.db)))

// ───────── Empleados ─────────
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file')
const file = (req, res, next) => upload(req, res, (error) => {
  if (!error && req.file) return next()
  res.status(400).json({ ok: false, message: error?.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 10 MB' : 'Selecciona el archivo' })
})
router.get('/employees', READ, read((req) => employees.listEmployees(req.db, req.query)))
router.get('/employees/template', MANAGE, run(async (_req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('Content-Disposition', 'attachment; filename=plantilla_empleados.xlsx')
  res.send(await employeeTemplate())
}))
router.post('/employees/review', MANAGE, file, read((req) => reviewEmployees(req.db, req.file.buffer)))
router.post('/employees/import', MANAGE, file, write('PAYROLL_EMPLOYEE', 'IMPORT', (req) => importEmployees(req.db, req.file.buffer, req.user.id)))
router.post('/employees/raise', MANAGE, write('PAYROLL_CONTRACT', 'UPDATE', (req) => employees.raiseToMinimum(req.db, req.body ?? {}, req.user.id)))
router.post('/employees', MANAGE, write('PAYROLL_EMPLOYEE', 'CREATE', (req) => employees.createEmployee(req.db, req.body ?? {}, req.user.id)))
router.get('/employees/:id', READ, read((req) => employees.getEmployee(req.db, id(req))))
router.put('/employees/:id', MANAGE, write('PAYROLL_EMPLOYEE', 'UPDATE', (req) => employees.updateEmployee(req.db, id(req), req.body ?? {})))
router.delete('/employees/:id', MANAGE, write('PAYROLL_EMPLOYEE', 'DELETE', (req) => employees.removeEmployee(req.db, id(req))))
router.post('/employees/:id/contracts', MANAGE, write('PAYROLL_CONTRACT', 'CREATE', (req) => employees.addContract(req.db, id(req), req.body ?? {}, req.user.id)))
router.put('/contracts/:id', MANAGE, write('PAYROLL_CONTRACT', 'UPDATE', (req) => employees.updateContract(req.db, id(req), req.body ?? {}, req.user.id)))
router.post('/contracts/:id/salaries', MANAGE, write('PAYROLL_CONTRACT', 'UPDATE', (req) => employees.changeSalary(req.db, id(req), req.body ?? {}, req.user.id)))
router.delete('/contracts/:id/salaries/:salaryId', MANAGE, write('PAYROLL_CONTRACT', 'UPDATE', (req) => employees.removeSalary(req.db, id(req), Number(req.params.salaryId))))

// ───────── Novedades y descuentos ─────────
router.get('/novelties', READ, run(async (req, res) => res.json({ ok: true, ...await novelties.listNovelties(req.db, req.query) })))
router.get('/novelties/vacation-end', READ, read((req) => novelties.vacationEnd(req.db, req.query)))
router.post('/novelties', MANAGE, write('PAYROLL_NOVELTY', 'CREATE', (req) => novelties.saveNovelty(req.db, null, req.body ?? {}, req.user.id)))
router.put('/novelties/:id', MANAGE, write('PAYROLL_NOVELTY', 'UPDATE', (req) => novelties.saveNovelty(req.db, id(req), req.body ?? {}, req.user.id)))
router.delete('/novelties/:id', MANAGE, write('PAYROLL_NOVELTY', 'DELETE', (req) => novelties.removeNovelty(req.db, id(req))))
router.get('/deductions', READ, read((req) => novelties.listDeductions(req.db)))
router.post('/deductions', MANAGE, (req, res, next) => (req.body?.money && !req.user.permissions.includes('payroll.approve') ? res.status(403).json({ ok: false, message: 'Para entregar el dinero necesitas el permiso «Aprobar, anular y pagar la nómina»' }) : next()),
  write('PAYROLL_DEDUCTION', 'CREATE', (req) => novelties.createDeduction(req.db, req.body ?? {}, req.user.id, accounting(req))))
router.put('/deductions/:id', MANAGE, write('PAYROLL_DEDUCTION', 'UPDATE', (req) => novelties.updateDeduction(req.db, id(req), req.body ?? {})))
router.post('/deductions/:id/toggle', MANAGE, write('PAYROLL_DEDUCTION', 'UPDATE', (req) => novelties.toggleDeduction(req.db, id(req))))
router.delete('/deductions/:id', MANAGE, write('PAYROLL_DEDUCTION', 'DELETE', (req) => novelties.removeDeduction(req.db, id(req))))

// ───────── Liquidaciones ─────────
router.get('/runs', READ, run(async (req, res) => res.json({ ok: true, ...await runs.listRuns(req.db, req.query) })))
router.post('/runs', MANAGE, write('PAYROLL', 'CREATE', (req) => runs.createRun(req.db, req.body ?? {}, req.user.id)))
router.get('/runs/:id', READ, read((req) => runs.getRun(req.db, id(req), accounting(req))))
router.put('/runs/:id', MANAGE, write('PAYROLL', 'UPDATE', (req) => runs.updateRun(req.db, id(req), req.body ?? {})))
router.delete('/runs/:id', MANAGE, write('PAYROLL', 'DELETE', (req) => runs.removeRun(req.db, id(req))))
router.post('/runs/:id/approve', APPROVE, write('PAYROLL', 'APPROVE', (req) => runs.approveRun(req.db, id(req), req.body ?? {}, req.user.id, accounting(req))))
router.post('/runs/:id/void', APPROVE, write('PAYROLL', 'VOID', (req) => runs.voidRun(req.db, id(req), req.user.id)))
router.get('/runs/:id/excel', READ, run(async (req, res) => { const data = await runs.getRun(req.db, id(req)); await sendExcel(res, runWorkbook(data), `nomina_${data.number}`) }))
router.get('/runs/:id/bank', READ, run(async (req, res) => {
  const data = await runs.getRun(req.db, id(req))
  if (data.status !== 'APPROVED') throw new Error('Aprueba la liquidación antes de sacar la lista para el banco')
  await sendExcel(res, bankWorkbook(data), `pagos_nomina_${data.number}`)
}))
router.get('/runs/:id/pdf', READ, run(async (req, res) => {
  const { slips, ...data } = await runs.getRun(req.db, id(req))
  if (!slips.length) throw new Error('Esta liquidación no tiene a nadie')
  sendPdf(res, await renderSlips(slips.map((s) => ({ ...s, run: data })), await req.db.companyProfile.findFirst()), `desprendibles_${data.number}`)
}))
router.get('/slips/:id/pdf', READ, run(async (req, res) => {
  const slip = await runs.loadSlip(req.db, id(req))
  sendPdf(res, await renderSlips([slip], await req.db.companyProfile.findFirst()), `desprendible_${slip.run.number}_${safe(slip.person.document)}`)
}))
router.post('/slips/:id/email', MANAGE, write('PAYROLL', 'UPDATE', async (req) => {
  const slip = await runs.loadSlip(req.db, id(req))
  if (slip.run.status !== 'APPROVED') throw new Error('Aprueba la liquidación antes de enviar el desprendible')
  if (!(req.body?.to || slip.email)) throw new Error(`${slip.person.name} no tiene correo`)
  const to = parseEmail(req.body?.to || slip.email)
  const company = await req.db.companyProfile.findFirst()
  await sendDocumentEmail(req.db, {
    to, company, subject: `Desprendible de pago. ${slip.run.name}`,
    lines: [`Hola, ${slip.person.name}.`, `Adjunto va tu desprendible de pago: ${slip.run.name.toLowerCase()}.`],
    attachments: [{ filename: `desprendible_${slip.run.number}.pdf`, content: await renderSlips([slip], company) }]
  })
  await req.db.payrollSlip.update({ where: { id: slip.id }, data: { emailedAt: new Date(), emailedTo: to } })
  return { id: slip.run.id, number: slip.run.number, to }
}))

// ───────── Pagos ─────────
router.get('/payments/pending', READ, read((req) => payments.listPending(req.db)))
router.get('/payments', READ, run(async (req, res) => res.json({ ok: true, ...await payments.listPayments(req.db, req.query) })))
router.post('/payments', APPROVE, write('PAYROLL_PAYMENT', 'CREATE', (req) => payments.pay(req.db, req.body ?? {}, req.user.id, accounting(req))))
router.post('/payments/:id/void', APPROVE, write('PAYROLL_PAYMENT', 'VOID', (req) => payments.voidPayment(req.db, id(req), req.user.id)))
router.get('/contributions/:month/excel', READ, run(async (req, res) => {
  const report = await payments.contributionReport(req.db, req.params.month)
  if (!report.people.length) throw new Error('No hay nóminas aprobadas en ese mes')
  await sendExcel(res, contributionWorkbook(report), `aportes_${report.month}`)
}))

// ───────── Nómina electrónica ─────────
router.get('/electronic/pending', READ, read((req) => electronic.pendingMonths(req.db)))
router.get('/electronic/:month', READ, read((req) => electronic.listMonth(req.db, req.params.month)))
router.post('/electronic/send', APPROVE, write('PAYROLL_ELECTRONIC', 'SEND', (req) => electronic.sendDocument(req.db, req.body ?? {}, req.user.id)))
router.post('/electronic/register', APPROVE, write('PAYROLL_ELECTRONIC', 'CREATE', (req) => electronic.registerDocument(req.db, req.body ?? {}, req.user.id)))
router.delete('/electronic/documents/:id', APPROVE, write('PAYROLL_ELECTRONIC', 'DELETE', (req) => electronic.removeRegistered(req.db, id(req))))
router.get('/electronic/documents/:id/xml', READ, run(async (req, res) => {
  const { xml, number } = await electronic.documentXml(req.db, id(req))
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename=${safe(number)}.xml`)
  res.send(xml)
}))

// ───────── Planilla de aportes ─────────
router.get('/pila/:month', READ, read((req) => getPila(req.db, req.params.month)))
router.put('/pila/settings', MANAGE, write('PAYROLL_SETTINGS', 'UPDATE', (req) => savePilaSettings(req.db, req.body ?? {})))
router.get('/pila/:month/file', READ, run(async (req, res) => {
  const { name, content } = await pilaDownload(req.db, req.params.month)
  res.setHeader('Content-Type', 'text/plain; charset=us-ascii')
  res.setHeader('Content-Disposition', `attachment; filename=${name}`)
  res.send(Buffer.from(content, 'latin1'))
}))

// ───────── Certificados 220 ─────────
router.get('/certificates/:year', READ, read((req) => income.listCertificates(req.db, req.params.year)))
router.get('/certificates/:year/pdf', READ, run(async (req, res) => sendPdf(res, await renderCertificates(await income.certificates(req.db, req.params.year)), `certificados_220_${income.checkYear(req.params.year)}`)))
router.get('/certificates/:year/:id/pdf', READ, run(async (req, res) => {
  const data = await income.certificates(req.db, req.params.year, id(req))
  sendPdf(res, await renderCertificates(data), certificateName(data.year, data.people[0].employee))
}))
router.put('/certificates/:id', MANAGE, write('PAYROLL_CERTIFICATE', 'UPDATE', (req) => income.saveBefore(req.db, id(req), req.body ?? {}, req.user.id)))
router.post('/certificates/:id/email', MANAGE, write('PAYROLL_CERTIFICATE', 'SEND', async (req) => {
  const data = await income.certificates(req.db, req.body?.year, id(req))
  const { employee } = data.people[0]
  if (!(req.body?.to || employee.email)) throw new Error(`${employee.firstName} ${employee.lastName} no tiene correo`)
  const to = parseEmail(req.body?.to || employee.email)
  await sendDocumentEmail(req.db, { to, company: data.company, ...subjectOf(data.year, employee), attachments: [{ filename: `${certificateName(data.year, employee)}.pdf`, content: await renderCertificates(data) }] })
  const sent = { emailedAt: new Date(), emailedTo: to }
  await req.db.payrollIncomeRecord.upsert({ where: { employeeId_year: { employeeId: employee.id, year: data.year } }, create: { employeeId: employee.id, year: data.year, userId: req.user.id, ...sent }, update: sent })
  return { id: employee.id, to }
}))

export default router
