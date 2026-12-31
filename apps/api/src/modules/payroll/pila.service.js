import { splitNit, verificationDigit } from '../../lib/parties.js'
import { contractInclude, fullName, isExonerated, loadBook, loadSettings, text } from './common.js'
import { lastDay } from './calendar.js'
import { ENTITIES, ENTITY_NAMES, codeOf, entityKey, isEntityCode, plain } from './entities.js'
import { checkMonth, slipsByEmployee } from './electronic.service.js'
import { personOf, pilaFile, totalOf } from './pila.js'

// Planilla de aportes: revisa qué falta, muestra lo que va a cobrar el operador
// y entrega el archivo para subirlo.

async function build(db, value) {
  const month = checkMonth(value)
  const [settings, book, company, people, contracts, drafts] = await Promise.all([
    loadSettings(db), loadBook(db), db.companyProfile.findFirst(), slipsByEmployee(db, { month, run: { kind: { in: ['REGULAR', 'FINAL'] } } }), db.payrollContract.findMany({ include: contractInclude }),
    db.payrollRun.count({ where: { status: 'DRAFT', kind: { in: ['REGULAR', 'FINAL'] }, slips: { some: { month } } } })
  ])
  const exonerated = (await isExonerated(db, settings, lastDay(month))).value
  const rows = []
  for (const { employee, slips } of people.values()) {
    for (const contractId of new Set(slips.map((s) => s.contractId))) {
      const mine = slips.filter((s) => s.contractId === contractId)
      const contract = { ...mine[0].contract, salaries: contracts.find((c) => c.id === contractId).salaries }
      rows.push({ name: fullName(employee), eps: contract.eps, pensionFund: contract.pensionFund, familyFund: contract.familyFund, ...personOf({ month, employee, contract, slips: mine, company, settings, book, exonerated }), written: contract })
    }
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const arl = codeOf('ARL', settings.arl, settings.entityCodes)
  const general = []
  if (!company?.nit) general.push({ field: 'company', text: 'el NIT de la empresa' })
  if (!company?.businessName) general.push({ field: 'company', text: 'la razón social de la empresa' })
  if (!arl) general.push({ field: 'ARL', text: settings.arl ? `el código de la ARL «${settings.arl}»` : 'la ARL de la empresa' })
  return { month, settings, company, rows, general, drafts, arl }
}

export async function getPila(db, month) {
  const { settings, rows, general, drafts, arl } = await build(db, month)
  // Las entidades que Bi360 no reconoce por el nombre, una sola vez cada una.
  const unknown = new Map()
  for (const r of rows) {
    for (const [kind, name] of [['EPS', r.written.eps], ['AFP', r.type === '19' || r.written.pensionExempt ? null : r.written.pensionFund], ['CCF', r.type === '19' ? null : r.written.familyFund]]) {
      const key = entityKey(kind, name)
      if (plain(name)) unknown.set(key, { key, kind, kindName: ENTITY_NAMES[kind], name, code: codeOf(kind, name, settings.entityCodes), chosen: Boolean(settings.entityCodes[key]) })
    }
  }
  const review = []
  const over = rows.filter((r) => r.excess)
  if (drafts) review.push({ level: 'warning', text: `Hay ${drafts === 1 ? 'una liquidación en borrador' : `${drafts} liquidaciones en borrador`} de este mes: apruébalas para que entren en la planilla` })
  if (over.length) review.push({ level: 'warning', text: `Ganan más de lo que cubre la exoneración: ${over.map((r) => r.name).join(', ')}. Desde enero de 2027 la ley cobra salud, SENA e ICBF sobre lo que pasa de ese tope y el Ministerio ajustó la planilla: compara con el operador lo que liquida para ellos antes de pagar` })
  const missing = rows.filter((r) => r.missing.length)
  return {
    month, arl: settings.arl, arlCode: arl, riskActivities: settings.riskActivities, riskClasses: [...new Set(rows.map((r) => r.riskClass))].sort(), entities: ENTITIES, written: [...unknown.values()].sort((a, b) => Number(Boolean(a.code)) - Number(Boolean(b.code))),
    general, review, ready: rows.length > 0 && !general.length && !missing.length, total: rows.reduce((t, r) => t + totalOf(r), 0),
    rows: rows.map((r) => ({
      employeeId: r.employeeId, contractId: r.contractId, name: r.name, document: r.document, days: r.days, ibc: r.ibc, missing: r.missing, total: totalOf(r),
      health: r.lines.reduce((t, l) => t + l.health, 0), pension: r.lines.reduce((t, l) => t + l.pension + l.solidarity + l.subsistence, 0) + r.voluntary, arl: r.lines.reduce((t, l) => t + l.arl, 0),
      family: r.lines.reduce((t, l) => t + l.family, 0), parafiscal: r.lines.reduce((t, l) => t + l.sena + l.icbf, 0),
      news: [r.joined && 'Ingreso', r.left && 'Retiro', r.raised && 'Cambio de sueldo', ...r.lines.filter((l) => l.kind !== 'WORK').map((l) => NEWS[l.kind])].filter(Boolean)
    }))
  }
}
const NEWS = { SICK: 'Incapacidad', ACCIDENT: 'Accidente de trabajo', MATERNITY: 'Licencia de maternidad o paternidad', VACATION: 'Vacaciones', PAID_LEAVE: 'Licencia pagada', UNPAID: 'Días sin pago' }

export async function pilaDownload(db, month) {
  const { rows, general, company, arl } = await build(db, month)
  if (!rows.length) throw new Error('No hay nóminas aprobadas en ese mes')
  const [first] = [...general.map((g) => g.text), ...rows.flatMap((r) => r.missing.map((m) => `${m.text} (${r.name})`))]
  if (first) throw new Error(`Falta ${first}`)
  const { number } = splitNit(company.nit)
  // Una persona natural que contrata con su cédula también aporta con ella.
  const documentType = company.personType === 'NATURAL' ? 'CC' : 'NI'
  return { name: `PILA_${number}_${month}.txt`, content: pilaFile({ company: { name: company.businessName, id: number, dv: documentType === 'NI' ? verificationDigit(number) : '0', documentType }, month, people: rows, arl }) }
}

export async function savePilaSettings(db, body) {
  const current = await loadSettings(db)
  const data = {}
  if (body.arl !== undefined) data.arl = text(body.arl, 120, 'La ARL')
  if (body.riskActivities) {
    const entries = Object.entries(body.riskActivities).filter(([risk]) => /^[1-5]$/.test(risk)).map(([risk, code]) => [risk, String(code ?? '').replace(/\D/g, '')])
    for (const [risk, code] of entries) if (code && (code.length !== 7 || code[0] !== risk)) throw new Error(`La actividad de la clase ${risk} son 7 números que empiezan por ${risk}. Está en tu certificado de la ARL`)
    data.riskActivities = Object.fromEntries(Object.entries({ ...current.riskActivities, ...Object.fromEntries(entries) }).filter(([, code]) => code))
  }
  if (body.entityCodes) {
    const codes = { ...current.entityCodes }
    for (const [key, value] of Object.entries(body.entityCodes)) {
      if (!/^(EPS|AFP|ARL|CCF)\|.{1,120}$/.test(key)) throw new Error('Esa entidad no existe')
      const code = String(value ?? '').trim().toUpperCase()
      if (!code) delete codes[key]
      else if (isEntityCode(code)) codes[key] = code
      else throw new Error('El código de una entidad tiene de 4 a 6 letras o números, como EPS010 o 25-14')
    }
    data.entityCodes = codes
  }
  await db.payrollSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })
  return { id: 1 }
}
