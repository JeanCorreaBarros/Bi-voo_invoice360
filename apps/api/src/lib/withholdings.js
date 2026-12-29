import { round2 } from '../modules/accounting/journalEntry.service.js'

// Retenciones que practica el cliente al pagar: bajan lo que se le cobra y
// quedan como un anticipo de impuestos a favor de la empresa. La
// autorretención no está aquí: la paga la propia empresa, el cliente no
// descuenta nada.

const LABELS = { retefuente: 'La retención en la fuente', reteica: 'El reteICA', reteiva: 'El reteIVA' }

/** Porcentajes de la petición o, si no vienen, los guardados en la factura. */
export function withholdingPercents(data, existing = {}) {
  const pick = (values, label) => {
    const given = values.find((v) => v !== undefined && v !== null)
    // Facturas viejas guardan textos como "RTE00": no son un porcentaje.
    const number = Number(given)
    if (given === undefined || Number.isNaN(number)) return 0
    if (number < 0 || number > 100) throw new Error(`${label} debe ser un porcentaje entre 0 y 100`)
    return number
  }
  return {
    retefuente: pick([data.reteFuentePercent, data.retencion, existing.retencion], LABELS.retefuente),
    reteica: pick([data.reteIcaPercent, data.reteica, existing.reteica], LABELS.reteica),
    reteiva: pick([data.reteIvaPercent, data.reteiva, existing.reteiva], LABELS.reteiva)
  }
}

/** Valores en pesos: retefuente y reteICA sobre la base, reteIVA sobre el IVA. */
export function withholdingAmounts(percents, { base, tax }) {
  const of = (value, percent) => round2((Number(value) * percent) / 100)
  const amounts = { retefuente: of(base, percents.retefuente), reteica: of(base, percents.reteica), reteiva: of(tax, percents.reteiva) }
  return { ...amounts, total: round2(amounts.retefuente + amounts.reteica + amounts.reteiva) }
}
