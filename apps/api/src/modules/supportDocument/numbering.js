import { toBusinessDay } from '../../lib/dates.js'
import { takeNextNumber } from '../invoices/invoice.service.js'
import { resolutionText } from '../resolution/resolution.service.js'

/** La numeración de documento soporte que se está usando, o null si no hay una disponible. */
export async function currentNumbering(db) {
  const today = toBusinessDay()
  const all = await db.resolution.findMany({ where: { kind: 'SUPPORT', active: true }, orderBy: { id: 'asc' } })
  return all.find((r) => r.currentNumber < r.toNumber
    && (!r.validFrom || toBusinessDay(r.validFrom.toISOString()) <= today) && (!r.validTo || toBusinessDay(r.validTo.toISOString()) >= today)) ?? null
}

/** Le da número al documento que todavía no tiene. Sin numeración sigue como borrador. */
export async function takeSupportNumber(tx, document) {
  const { prefix, number, resolutionInfo } = document
  if (number) return { prefix, number, resolutionInfo }
  const resolution = await currentNumbering(tx)
  if (!resolution) return {}
  const next = await takeNextNumber(tx, resolution.prefix, 'SUPPORT')
  const data = { prefix: resolution.prefix, number: next.number, resolutionInfo: resolutionText(resolution) }
  await tx.supportDocument.update({ where: { id: document.id }, data })
  return data
}
