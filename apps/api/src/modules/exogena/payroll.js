import { splitNit, verificationDigit } from '../../lib/parties.js'
import { round2 } from '../accounting/journalEntry.service.js'
import { DEDUCT, EARN, EMPLOYER, PROVISION, codeOfKey, payableKey } from '../payroll/accounts.js'
import { loadSettings, num } from '../payroll/common.js'
import { CONTRIBUTIONS, DEDUCTIONS } from '../payroll/concepts.js'
import { ENTITIES, ENTITY_NAMES, codeOf, plain } from '../payroll/entities.js'

// La nómina se contabiliza sin nombres: nadie ve sueldos en Contabilidad. Aquí
// se vuelven a armar los mismos movimientos con su tercero, para la exógena.
// Por eso solo cuentan los que tienen su comprobante.

const SENA = '899999034'
const ICBF = '899999239'
const OF_ENTITY = { HEALTH: 'EPS', HEALTH_ER: 'EPS', PENSION: 'AFP', PENSION_ER: 'AFP', SOLIDARITY: 'AFP', ARL: 'ARL', FAMILY: 'CCF' }
const CONCEPT = { EPS: '5011', ARL: '5011', AFP: '5012', CCF: '5010' }
const OPENING = { primaPayable: 'openingPrima', severancePayable: 'openingSeverance', interestPayable: 'openingInterest', vacationPayable: 'openingVacation' }

/** Reparte `value` como están repartidas las partes, sin perder centavos. */
function share(value, parts) {
  const total = parts.reduce((t, p) => t + p.value, 0)
  if (!total) return []
  let left = round2(value)
  return parts.map((p, i) => {
    const mine = i === parts.length - 1 ? left : round2((value * p.value) / total)
    left = round2(left - mine)
    return { ...p, value: mine }
  })
}

export async function payrollThirds(db, { year, parties, accounts, openings, seesPayroll }) {
  const until = new Date(`${year + 1}-01-01T00:00:00Z`)
  const [settings, posted, runs, payments, loans, contracts] = await Promise.all([
    loadSettings(db),
    db.journalEntry.findMany({ where: { status: 'POSTED', source: 'PAYROLL', date: { lt: until } }, select: { sourceId: true, date: true } }),
    db.payrollRun.findMany({
      where: { status: 'APPROVED' }, orderBy: { id: 'asc' },
      include: { slips: { orderBy: { id: 'asc' }, include: { contract: { include: { employee: true } }, lines: { orderBy: { id: 'asc' }, include: { deduction: { select: { beneficiary: true, beneficiaryNit: true } } } } } } }
    }),
    db.payrollPayment.findMany({ where: { voidedAt: null }, orderBy: { id: 'asc' }, include: { slips: { select: { id: true } } } }),
    db.payrollDeduction.findMany({ where: { kind: 'LOAN', method: { not: null } }, include: { contract: { include: { employee: true } } } }),
    db.payrollContract.findMany({ include: { employee: true } })
  ])
  const dates = new Map(posted.map((e) => [e.sourceId, e.date]))
  const byCode = new Map([...accounts.values()].map((a) => [a.code, a.id]))
  const accountId = (key) => settings.accounts[key] ?? byCode.get(codeOfKey(key))

  const entities = new Map()
  const unnamed = new Set()
  const moves = []
  const contributions = []
  // `who`: { key } del tercero, o { skip } si todavía no se sabe su documento.
  const move = (key, value, who) => {
    if (!value || who?.skip) return
    if (!seesPayroll && key !== 'withholding') return
    const id = accountId(key)
    if (id && accounts.has(id)) moves.push({ accountId: id, key: who?.key ?? null, value })
  }

  const employee = (contract) => ({ key: parties.know(contract.employee) })
  const entity = (kind, written) => {
    const code = codeOf(kind, written, settings.entityCodes)
    const id = `${kind}|${code ?? plain(written)}`
    if (!entities.has(id)) {
      const known = ENTITIES[kind].find((e) => e.code === code)?.name
      const name = plain(written) ? `${kind === 'EPS' || kind === 'ARL' ? `${kind} ` : ''}${(known ?? String(written).trim()).replace(/^(eps|arl)\s+/i, '')}` : `${ENTITY_NAMES[kind]} sin escribir en la ficha`
      const nit = settings.entityNits[id] ?? null
      entities.set(id, { key: id, kind, name, nit, written: Boolean(plain(written)), party: nit ? parties.see(nit, name) : null })
    }
    const { party } = entities.get(id)
    return party ? { key: party } : { skip: true }
  }
  const official = (code) => ({ key: code === 'SENA' ? parties.see(SENA, 'Servicio Nacional de Aprendizaje SENA') : parties.see(ICBF, 'Instituto Colombiano de Bienestar Familiar ICBF') })
  const receiver = (slip, code) => {
    const kind = OF_ENTITY[code]
    if (!kind) return official(code)
    return entity(kind, { EPS: slip.person.eps, AFP: slip.person.pensionFund, ARL: settings.arl, CCF: slip.contract.familyFund }[kind])
  }
  const payer = (slip, line) => entity(/\bARL\b/.test(line.name) ? 'ARL' : /pensi/i.test(line.name) ? 'AFP' : 'EPS', /\bARL\b/.test(line.name) ? settings.arl : /pensi/i.test(line.name) ? slip.person.pensionFund : slip.person.eps)

  // A quién se le gira cada descuento: la misma llave que usan los pagos.
  const targets = new Map()
  const beneficiary = (line) => {
    const name = line.deduction?.beneficiary || line.name
    const id = `${line.code}|${name}`.slice(0, 200)
    if (!targets.get(id)?.key) targets.set(id, { key: parties.see(line.deduction?.beneficiaryNit, name), name: line.deduction?.beneficiary ? name : `${DEDUCTIONS[line.code] ?? 'Descuento'}: ${name}` })
    return id
  }
  const isThird = (line) => line.side === 'DEDUCT' && ['garnishments', 'payrollLoans', 'otherPayable'].includes(DEDUCT[line.code])
  for (const run of runs) for (const s of run.slips) for (const l of s.lines) if (isThird(l)) beneficiary(l)
  const target = (id) => {
    const found = targets.get(id)
    return found?.key ? { key: found.key } : { skip: true }
  }

  const slips = new Map()
  const months = new Map() // `mes|aporte` → cuánto le toca a cada entidad
  for (const run of runs) {
    const day = dates.get(`run-${run.id}`)
    for (const slip of run.slips) {
      const who = employee(slip.contract)
      slips.set(slip.id, { slip, who })
      for (const line of slip.lines) {
        const value = num(line.amount)
        if (!value) continue
        const isContribution = Object.hasOwn(CONTRIBUTIONS, line.code) && (line.side === 'EMPLOYER' || line.side === 'DEDUCT')
        if (isContribution) {
          const id = `${slip.month}|${line.code}`
          months.set(id, [...(months.get(id) ?? []), { who: receiver(slip, line.code), value }])
        }
        if (!day) continue
        if (isContribution && seesPayroll && day.getUTCFullYear() === year) {
          const to = receiver(slip, line.code)
          if (!to.skip) contributions.push({ concept: CONCEPT[OF_ENTITY[line.code]] ?? '5010', key: to.key, value })
        }
        if (line.side === 'EARN') {
          const key = EARN[line.code] ?? ''
          if (key[0] === '=') move(key.slice(1), value, key === '=sickReceivable' ? payer(slip, line) : who)
          move('wagesPayable', -value, who)
        } else if (line.side === 'DEDUCT') {
          const key = DEDUCT[line.code]
          move('wagesPayable', value, who)
          if (isContribution) move(key, -value, receiver(slip, line.code))
          else if (key === 'withholding') move(key, -value, null)
          else if (key === 'workerLoans') move(key, -value, who)
          else move(key, -value, target(beneficiary(line)))
        } else if (line.side === 'EMPLOYER') move(EMPLOYER[line.code][1], -value, receiver(slip, line.code))
        else if (line.side === 'PROVISION') move(PROVISION[line.code][1], -value, who)
      }
    }
  }

  const owed = new Map() // lo que se le debe a cada destinatario sin documento
  for (const run of runs) {
    if (!dates.has(`run-${run.id}`)) continue
    for (const s of run.slips) for (const l of s.lines) if (isThird(l)) owed.set(beneficiary(l), round2((owed.get(beneficiary(l)) ?? 0) + num(l.amount)))
  }
  for (const p of payments) {
    if (!dates.has(`pay-${p.id}`)) continue
    if (p.kind === 'WAGES') for (const { id } of p.slips) { const { slip, who } = slips.get(id) ?? {}; if (slip) move('wagesPayable', num(slip.net), who) }
    else if (p.kind === 'CONTRIBUTIONS') {
      for (const [code, value] of Object.entries(p.detail ?? {})) for (const part of share(num(value), months.get(`${p.month}|${code}`) ?? [])) move(payableKey(code), part.value, part.who)
    } else if (p.kind === 'SEVERANCE') {
      for (const { slip, who } of slips.values()) if (slip.runId === p.runId) move('severancePayable', slip.lines.filter((l) => l.side === 'FUND').reduce((t, l) => t + num(l.amount), 0), who)
    } else if (p.kind === 'THIRD') {
      move(payableKey(p.target.split('|')[0]), num(p.amount), target(p.target))
      owed.set(p.target, round2((owed.get(p.target) ?? 0) - num(p.amount)))
    }
  }
  for (const [id, value] of owed) if (value > 0 && !targets.get(id)?.key) unnamed.add(targets.get(id).name)
  for (const loan of loans) if (dates.has(`loan-${loan.id}`)) move('workerLoans', num(loan.total), employee(loan.contract))

  // Prestaciones de antes de Bi360: el saldo inicial las trae sin nombre y la
  // ficha de cada empleado dice cuánto es de quién.
  for (const [key, field] of Object.entries(OPENING)) {
    const id = accountId(key)
    const loose = round2(-openings.filter((o) => o.accountId === id && !o.nit).reduce((t, o) => t + o.opening, 0))
    const mine = contracts.filter((c) => num(c[field]) > 0)
    const total = round2(mine.reduce((t, c) => t + num(c[field]), 0))
    if (!total || total > loose + 1) continue
    for (const c of mine) move(key, -num(c[field]), employee(c))
    move(key, Math.min(total, loose), null)
  }
  return { moves, contributions, unnamed: [...unnamed], entities: [...entities.values()].map(({ party, ...e }) => e).sort((a, b) => Number(Boolean(a.nit)) - Number(Boolean(b.nit)) || a.name.localeCompare(b.name, 'es')) }
}

export async function saveEntityNits(db, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Escribe el NIT de cada entidad')
  const { entityNits } = await loadSettings(db)
  const next = { ...entityNits }
  for (const [key, value] of Object.entries(body).slice(0, 200)) {
    if (!/^(EPS|AFP|ARL|CCF)\|.{1,120}$/.test(key)) throw new Error('Esa entidad no existe')
    if (!String(value ?? '').trim()) { delete next[key]; continue }
    const { number, dv } = splitNit(value)
    if (!/^[89]\d{8}$/.test(number)) throw new Error(`El NIT «${value}» no es válido: son 9 números, sin contar el dígito de verificación`)
    if (dv && dv !== verificationDigit(number)) throw new Error(`Revisa el NIT «${value}»: el dígito de verificación no corresponde`)
    next[key] = number
  }
  await db.payrollSettings.upsert({ where: { id: 1 }, create: { id: 1, entityNits: next }, update: { entityNits: next } })
  return { id: 1 }
}
