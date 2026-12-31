import { toBusinessDay, toEntryDate } from '../../lib/dates.js'

export function round2(n) {
  return Math.round(Number(n) * 100) / 100
}

export function assertBalanced(lines) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('El comprobante necesita al menos 2 líneas')
  }

  let totalDebit = 0
  let totalCredit = 0

  for (const line of lines) {
    if (!line.accountId) {
      throw new Error('Cada línea necesita una cuenta')
    }
    const debit = Number(line.debit || 0)
    const credit = Number(line.credit || 0)
    if (!Number.isFinite(debit) || !Number.isFinite(credit)) {
      throw new Error('El comprobante tiene un valor que no es un número')
    }
    if (debit < 0 || credit < 0) {
      throw new Error('El comprobante no puede tener valores negativos: usa el lado contrario (débito o crédito)')
    }
    if (debit > 0 && credit > 0) {
      throw new Error('Una misma línea no puede tener débito y crédito a la vez')
    }
    totalDebit += debit
    totalCredit += credit
  }

  if (round2(totalDebit) !== round2(totalCredit)) {
    throw new Error(
      `El comprobante no cuadra: débitos ${round2(totalDebit)} vs créditos ${round2(totalCredit)}`
    )
  }

  return { totalDebit: round2(totalDebit), totalCredit: round2(totalCredit) }
}

// Un movimiento a una cuenta de grupo o inactiva no aparece en los reportes
// y descuadra el balance, así que se rechaza al guardar.
async function assertPostableAccounts(tx, lines) {
  const ids = [...new Set(lines.map((l) => l.accountId))]
  const accounts = await tx.account.findMany({ where: { id: { in: ids } } })
  const byId = new Map(accounts.map((a) => [a.id, a]))

  for (const id of ids) {
    const account = byId.get(id)
    if (!account) throw new Error('El comprobante usa una cuenta que no existe en el plan de cuentas')
    if (!account.allowsEntries) {
      throw new Error(`La cuenta ${account.code} ${account.name} es de grupo y no recibe movimientos: usa una de sus subcuentas`)
    }
    if (!account.active) throw new Error(`La cuenta ${account.code} ${account.name} está inactiva`)
  }
}

// Último cierre vigente. Anular su comprobante reabre el periodo, por eso
// los cierres anulados no cuentan.
export async function getLastActiveClose(tx) {
  return tx.accountingPeriodClose.findFirst({
    where: { journalEntry: { status: { not: 'VOID' } } },
    orderBy: { periodEnd: 'desc' }
  })
}

export async function assertPeriodOpen(tx, date) {
  const close = await getLastActiveClose(tx)
  if (!close) return
  const closedUntil = close.periodEnd.toISOString().slice(0, 10)
  if (toBusinessDay(date) <= closedUntil) {
    throw new Error(`El periodo contable está cerrado hasta el ${closedUntil}: no se pueden registrar ni anular movimientos con fecha ${toBusinessDay(date)}`)
  }
}

export async function listJournalEntries(db, { page = 1, limit = 20, type, status, search } = {}) {
  const skip = (Number(page) - 1) * Number(limit)

  const trimmed = search?.trim()
  const searchNumber = trimmed && /^\d+$/.test(trimmed) ? Number(trimmed) : undefined

  const where = {
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(trimmed
      ? {
          OR: [
            { description: { contains: trimmed, mode: 'insensitive' } },
            ...(searchNumber !== undefined ? [{ number: searchNumber }] : []),
            { lines: { some: { account: { OR: [{ name: { contains: trimmed, mode: 'insensitive' } }, { code: { contains: trimmed } }] } } } }
          ]
        }
      : {})
  }

  const [data, total] = await Promise.all([
    db.journalEntry.findMany({
      where,
      skip,
      take: Number(limit),
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      include: { lines: { include: { account: true } } }
    }),
    db.journalEntry.count({ where })
  ])

  return { data, meta: { total, page: Number(page), lastPage: Math.ceil(total / limit) } }
}

export async function getJournalEntryById(db, id) {
  return db.journalEntry.findUnique({
    where: { id: Number(id) },
    include: {
      lines: { include: { account: true, costCenter: true, customer: true, supplier: true } }
    }
  })
}

// Crea un comprobante balanceado dentro de una transacción YA ABIERTA por el
// llamador (`tx`). Reutilizado tanto por el endpoint manual (createJournalEntry,
// que abre su propia transacción) como por la causación automática
// (apps/api/src/lib/accountingHooks.js), que corre dentro de la transacción
// de la factura/compra/pago — Prisma no permite transacciones anidadas.
export async function createJournalEntryInTx(tx, { type, date, description, source, sourceId, createdBy, lines }) {
  assertBalanced(lines)
  await assertPostableAccounts(tx, lines)

  const entryDate = toEntryDate(date)
  await assertPeriodOpen(tx, entryDate)

  // Dos ventas al tiempo tomarían el mismo consecutivo: la segunda espera.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('journal-entry-number'))`
  const last = await tx.journalEntry.findFirst({
    where: { type },
    orderBy: { number: 'desc' }
  })
  const number = (last?.number || 0) + 1

  return tx.journalEntry.create({
    data: {
      type,
      number,
      date: entryDate,
      description,
      source: source || 'MANUAL',
      sourceId: sourceId || null,
      createdBy,
      lines: {
        create: lines.map((line) => ({
          accountId: line.accountId,
          costCenterId: line.costCenterId || null,
          customerId: line.customerId || null,
          supplierId: line.supplierId || null,
          otherThirdPartyName: line.otherThirdPartyName || null,
          otherThirdPartyNit: line.otherThirdPartyNit || null,
          debit: line.debit || 0,
          credit: line.credit || 0,
          description: line.description || null
        }))
      }
    },
    include: { lines: true }
  })
}

export async function createJournalEntry(db, data, userId) {
  const { totalDebit } = assertBalanced(data.lines)
  if (totalDebit === 0) throw new Error('El comprobante no tiene ningún valor')

  // El origen lo decide el sistema, no quien llama: este camino es siempre manual.
  return db.$transaction((tx) =>
    createJournalEntryInTx(tx, { ...data, source: 'MANUAL', sourceId: null, createdBy: userId })
  )
}

export async function voidJournalEntry(db, id) {
  return db.$transaction(async (tx) => {
    const entry = await tx.journalEntry.findUnique({
      where: { id: Number(id) },
      include: { periodCloses: true }
    })
    if (!entry) throw new Error('Comprobante no encontrado')
    if (entry.status === 'VOID') throw new Error('El comprobante ya está anulado')
    if (entry.source === 'OPENING') {
      throw new Error('Este comprobante viene de Saldos Iniciales: deshaz la carga desde allí para que también se retiren la cartera y el inventario')
    }

    if (entry.source === 'PAYROLL') throw new Error('Este comprobante viene de Nómina: anula la liquidación, el pago o el préstamo desde allí')

    if (entry.periodCloses.length > 0) {
      // Anular el comprobante de cierre reabre el periodo; solo se puede con
      // el último, para no dejar un hueco abierto entre dos cierres.
      const last = await getLastActiveClose(tx)
      if (last?.journalEntryId !== entry.id) {
        throw new Error('Solo se puede reabrir el último periodo cerrado')
      }
    } else {
      await assertPeriodOpen(tx, entry.date)
    }

    return tx.journalEntry.update({ where: { id: entry.id }, data: { status: 'VOID' } })
  })
}

// Anula los comprobantes automáticos de un documento (ej. al anular la factura).
export async function voidEntriesOfDocument(tx, { source, sourceId }) {
  const entries = await tx.journalEntry.findMany({
    where: { source, sourceId: String(sourceId), status: { not: 'VOID' } }
  })
  for (const entry of entries) {
    await assertPeriodOpen(tx, entry.date)
    await tx.journalEntry.update({ where: { id: entry.id }, data: { status: 'VOID' } })
  }
  return entries.length
}
