import { round2 } from '../modules/accounting/journalEntry.service.js'
import { DEFAULT_TAX, lineTax } from './tax.js'

// Contratos con AIU (administración, imprevistos y utilidad). El costo directo
// no lleva IVA; el AIU va en renglones aparte y el IVA depende del contrato:
//   SERVICES      aseo, cafetería, vigilancia y temporales (art. 462-1 E.T.):
//                 IVA sobre todo el AIU, que no puede ser menor al 10 % del
//                 contrato. Es también la base de retefuente y reteICA.
//   CONSTRUCTION  obra (Decreto 1372 de 1992, art. 3): IVA solo sobre la
//                 utilidad; las retenciones siguen sobre todo el valor.
//
// `aiu` guardado: { mode, included, administration, contingency, profit, contract,
// base, inputs }. `base` es el valor del AIU en pesos; `inputs` son los precios
// como se escribieron, porque con el AIU incluido los renglones quedan sin él.

const CONCEPTS = [
  ['ADMINISTRATION', 'administration', 'Administración'],
  ['CONTINGENCY', 'contingency', 'Imprevistos'],
  ['PROFIT', 'profit', 'Utilidad']
]
const MINIMUM = 10
const percentText = (n) => `${n.toLocaleString('es-CO', { maximumFractionDigits: 4 })} %`

/** Valida lo que llega de la pantalla. `null` si el documento no lleva AIU. */
export function readAiu(aiu) {
  if (!aiu) return null
  if (!['SERVICES', 'CONSTRUCTION'].includes(aiu.mode)) throw new Error('Elige qué tipo de contrato con AIU es')
  const clean = { mode: aiu.mode, included: Boolean(aiu.included), contract: String(aiu.contract ?? '').trim().slice(0, 500) }
  for (const [, key, label] of CONCEPTS) {
    const n = Number(aiu[key] || 0)
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(`El porcentaje de ${label.toLowerCase()} debe estar entre 0 y 100`)
    clean[key] = n
  }
  const total = clean.administration + clean.contingency + clean.profit
  if (total <= 0) throw new Error('Escribe los porcentajes del AIU')
  if (clean.included && total >= 100) throw new Error('El AIU no puede ser todo el valor del contrato')
  if (!clean.contract) throw new Error('Escribe el objeto del contrato: la DIAN lo exige en las facturas con AIU')
  if (clean.mode === 'CONSTRUCTION' && !clean.profit) throw new Error('En construcción el IVA se calcula sobre la utilidad: escribe su porcentaje')
  const share = clean.included ? total : (total * 100) / (100 + total)
  if (clean.mode === 'SERVICES' && share < MINIMUM - 1e-9) {
    throw new Error(clean.included
      ? 'El AIU no puede ser menor al 10 % del valor del contrato (art. 462-1 del Estatuto Tributario)'
      : `Ese AIU es el ${percentText(round2(share))} del contrato y no puede ser menor al 10 %. Sumado al costo directo debe ser de 11,12 % o más`)
  }
  return clean
}

// Los renglones son servicios ocultos del catálogo: así notas, cotizaciones y
// contabilidad los tratan como a cualquier otro. Se crean la primera vez.
async function conceptProducts(tx) {
  const saved = await tx.product.findMany({ where: { aiuConcept: { not: null } } })
  if (saved.length < CONCEPTS.length) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('aiu_products'))`
    for (const [concept, , name] of CONCEPTS) {
      await tx.product.upsert({
        where: { aiuConcept: concept }, update: {},
        create: { aiuConcept: concept, name, sku: `AIU-${concept}`, type: 'SERVICE', unit: 'Servicio', price: 0, taxPercent: DEFAULT_TAX, allowsDecimals: true }
      })
    }
    return conceptProducts(tx)
  }
  return new Map(saved.map((p) => [p.aiuConcept, p]))
}

const floor2 = (n) => Math.floor(n * 100 + 1e-6) / 100

/**
 * `lines`: el costo directo, `{ quantity, price, discount }`. Devuelve los
 * precios con que queda cada una y los renglones del AIU. La web hace la misma
 * cuenta para mostrar los totales (web/lib/tax.ts).
 */
export function splitAiu(lines, aiu) {
  const netOf = (l) => round2(round2(l.price * l.quantity) - l.discount)
  const value = round2(lines.reduce((sum, l) => sum + netOf(l), 0))
  if (value <= 0) throw new Error('El valor del contrato debe ser mayor a cero')
  const percent = aiu.administration + aiu.contingency + aiu.profit

  // Con el AIU incluido, cada precio baja su parte: hacia abajo, para que el
  // redondeo nunca deje el AIU por debajo del 10 %.
  const direct = !aiu.included ? lines : lines.map((l) => {
    const price = floor2(l.price * (100 - percent) / 100)
    return { ...l, price, discount: Math.min(round2(price * l.quantity), Math.ceil(l.discount * (100 - percent) - 1e-6) / 100) }
  })
  const total = aiu.included ? round2(value - direct.reduce((sum, l) => sum + netOf(l), 0)) : round2(value * percent / 100)

  const used = CONCEPTS.filter(([, key]) => aiu[key] > 0)
  const amounts = used.map(([, key]) => round2(value * aiu[key] / 100))
  // Los centavos del redondeo quedan en el primero, no en la utilidad.
  amounts[0] = round2(total - amounts.slice(1).reduce((sum, n) => sum + n, 0))

  const extras = used.map(([concept, key, label], i) => {
    const taxed = aiu.mode === 'SERVICES' || concept === 'PROFIT'
    const price = amounts[i]
    return {
      concept, name: `${label} (${percentText(aiu[key])})`, quantity: 1, price, discount: 0,
      taxKind: taxed ? 'IVA' : 'NONE', taxPercent: taxed ? DEFAULT_TAX : 0, tax: taxed ? lineTax(price, DEFAULT_TAX) : 0
    }
  }).filter((e) => e.price > 0)
  return { direct, extras, base: total }
}

/** Lo mismo, con el servicio del catálogo de cada renglón y lo que se guarda en el documento. */
export async function applyAiu(tx, lines, aiu) {
  const { direct, extras, base } = splitAiu(lines, aiu)
  const products = await conceptProducts(tx)
  return {
    direct,
    extras: extras.map(({ concept, ...e }) => ({ ...e, product: products.get(concept) })),
    aiu: { ...aiu, base, inputs: lines.map(({ price, discount }) => ({ price, discount })) }
  }
}

/** Sobre qué se calculan retefuente y reteICA (art. 462-1, parágrafo). */
export const withholdingBase = (aiu, base) => (aiu?.mode === 'SERVICES' ? Math.min(Number(aiu.base), base) : base)

/** Lo que la DIAN exige escribir en el primer renglón del AIU (reglas FAV03 y CAV03). */
export const contractNote = (aiu) => `Contrato de servicios AIU por concepto de: ${aiu.contract}`

/** Una línea para el PDF, con la base del IVA a la vista. */
export const aiuSummary = (aiu, taxable) =>
  `${aiu.contract}. IVA sobre ${aiu.mode === 'SERVICES' ? 'el AIU' : 'la utilidad'}: base gravable $${round2(taxable).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
