import { COUNTRIES } from '../modules/dian/countries.js'

// Datos de terceros (clientes y proveedores) y de la empresa que exige la
// factura electrónica. Los códigos son los de la DIAN y el DANE.
export const DOCUMENT_TYPES = ['11', '12', '13', '21', '22', '31', '41', '42', '47', '48', '50', '91']
export const TAX_RESPONSIBILITIES = ['O-13', 'O-15', 'O-23', 'O-47', 'R-99-PN']
export const NIT = '31'
const DV_WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]

/** "900.123.456-8" → { number: "900123456", dv: "8" } */
export function splitNit(value) {
  const [base, dv] = String(value ?? '').split('-')
  return { number: base.replace(/\D/g, ''), dv: dv?.trim() || null }
}

/** Dígito de verificación de un NIT (módulo 11 de la DIAN). */
export function verificationDigit(nit) {
  const digits = splitNit(nit).number.split('').reverse()
  if (!digits.length || digits.length > DV_WEIGHTS.length) return null
  const rest = digits.reduce((sum, d, i) => sum + Number(d) * DV_WEIGHTS[i], 0) % 11
  return String(rest > 1 ? 11 - rest : rest)
}

const text = (value) => (typeof value === 'string' ? value.trim() || null : value ?? null)

/** Solo los campos permitidos, validados. Los que no vienen no se tocan. */
export function partyData(body, extra = []) {
  const data = {}
  for (const key of ['name', 'nit', 'email', 'phone', 'address', 'documentType', 'dv', 'personType', 'taxResponsibility', 'city', 'department', 'municipalityCode', ...extra]) {
    if (body[key] !== undefined) data[key] = text(body[key])
  }
  if (typeof body.active === 'boolean') data.active = body.active

  if (data.name === null) throw new Error('El nombre es obligatorio')
  if (data.documentType && !DOCUMENT_TYPES.includes(data.documentType)) throw new Error('El tipo de documento no es válido')
  if (data.personType && !['JURIDICA', 'NATURAL'].includes(data.personType)) throw new Error('El tipo de persona no es válido')
  if (data.postalCode && !/^[\w -]{3,10}$/.test(data.postalCode)) throw new Error('El código postal no es válido')
  if (data.country && !Object.hasOwn(COUNTRIES, data.country)) throw new Error('Elige el país de la lista')
  if (data.country === 'CO') data.country = null
  if (data.municipalityCode && !/^\d{5}$/.test(data.municipalityCode)) throw new Error('Elige el municipio de la lista')
  if (data.taxResponsibility && data.taxResponsibility.split(';').some((code) => !TAX_RESPONSIBILITIES.includes(code))) {
    throw new Error('La responsabilidad tributaria no es válida')
  }

  // El dígito se calcula: si lo escriben y no cuadra, el NIT tiene un error.
  if (data.documentType === NIT && data.nit) {
    const expected = verificationDigit(data.nit)
    const written = data.dv ?? splitNit(data.nit).dv
    if (written && written !== expected) throw new Error(`El dígito de verificación no corresponde a ese NIT (debería ser ${expected}). Revisa el número`)
    data.dv = expected
  } else if (data.documentType) data.dv = null
  return data
}

const CUSTOMER_REQUIRED = [
  ['nit', 'número de documento'], ['documentType', 'tipo de documento'], ['personType', 'tipo de persona'],
  ['address', 'dirección'], ['municipalityCode', 'municipio'], ['email', 'correo']
]
// «222222222222» es el consumidor final de la DIAN: no tiene más datos.
export const isFinalConsumer = (nit) => /^2{10,12}$/.test(splitNit(nit).number)

/** Lo que le falta a un cliente para poder enviarle una factura electrónica. */
export function missingCustomerData(customer) {
  if (isFinalConsumer(customer.nit)) return []
  return CUSTOMER_REQUIRED.filter(([key]) => !String(customer[key] ?? '').trim()).map(([, label]) => label)
}

/** Lo que además se guarda de un proveedor. */
export const SUPPLIER_FIELDS = ['postalCode', 'country']

export const isForeign = (party) => Boolean(party.country && party.country !== 'CO')

// La DIAN identifica a quien vive en Colombia con su NIT: el de una persona es
// su cédula con el dígito de verificación. Afuera acepta estos otros.
const RESIDENT_DOCUMENTS = ['13', NIT]
const FOREIGN_DOCUMENTS = ['21', '22', NIT, '41', '42', '47', '50']
const SUPPORT_REQUIRED = [['nit', 'número de documento'], ['documentType', 'tipo de documento'], ['personType', 'tipo de persona'], ['address', 'dirección']]

/** Lo que le falta a un proveedor para hacerle un documento soporte ante la DIAN. */
export function missingSupportData(supplier) {
  const has = (key) => Boolean(String(supplier[key] ?? '').trim())
  const foreign = isForeign(supplier)
  const missing = SUPPORT_REQUIRED.filter(([key]) => !has(key)).map(([, label]) => label)
  if (foreign ? !has('city') : !has('municipalityCode')) missing.push(foreign ? 'ciudad' : 'municipio')
  if (!foreign && !/^\d{6}$/.test(supplier.postalCode ?? '')) missing.push('código postal')
  if (has('documentType') && !(foreign ? FOREIGN_DOCUMENTS : RESIDENT_DOCUMENTS).includes(supplier.documentType)) {
    missing.push(foreign ? 'un documento de extranjero' : 'el NIT de su RUT en vez del documento que tiene')
  }
  return missing
}

/** Mensaje entendible cuando el documento ya existe. */
export function partyError(error, label) {
  return error.code === 'P2002' ? `Ya existe un ${label} con ese documento` : error.message
}

const QUALITIES = { 'O-13': 'Gran contribuyente', 'O-15': 'Autorretenedor', 'O-23': 'Agente de retención de IVA', 'O-47': 'Régimen simple de tributación' }

/** Régimen, calidades tributarias y actividad: la norma pide que la empresa los imprima en lo que vende. */
export function taxQuality(company) {
  const regime = company?.taxRegime?.trim()
  const qualities = (company?.taxResponsibility ?? '').split(';').map((r) => QUALITIES[r.trim()]).filter((q) => q && q.toLowerCase() !== regime?.toLowerCase())
  return [regime, ...qualities, company?.ciiu && `Actividad económica ${company.ciiu}`].filter(Boolean).join(' · ') || null
}
