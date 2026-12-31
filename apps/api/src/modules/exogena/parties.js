import { isFinalConsumer, isForeign, splitNit, verificationDigit } from '../../lib/parties.js'

// Quién es cada tercero: junta clientes y proveedores por su número de
// documento, y si no tiene ficha, lo que diga el documento o el comprobante.

const COLOMBIA = '169'
export const DIAN = '800197268'

/** "900.123.456-8" → "900123456". Un pasaporte conserva sus letras. */
export function documentKey(value) {
  const text = String(value ?? '').trim()
  if (/[a-z]/i.test(text)) return text.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const { number, dv } = splitNit(text)
  // Escrito sin guion, con el dígito pegado: solo si de verdad es su dígito.
  if (!dv && number.length === 10 && /^[89]/.test(number) && verificationDigit(number.slice(0, 9)) === number[9]) return number.slice(0, 9)
  return number
}

const isUnknown = (key) => !key || key.length < 5 || isFinalConsumer(key)

// «Ana María Gómez Ruiz»: los dos últimos son los apellidos.
function splitName(name) {
  const words = String(name ?? '').trim().replace(/\s+/g, ' ').split(' ')
  if (words.length < 2) return { firstName: words[0] ?? '' }
  if (words.length === 2) return { firstName: words[0], lastName1: words[1] }
  return { firstName: words[0], otherNames: words.slice(1, -2).join(' '), lastName1: words.at(-2), lastName2: words.at(-1) }
}

export async function loadParties(db) {
  const select = { id: true, name: true, nit: true, documentType: true, personType: true, address: true, municipalityCode: true }
  const [customers, suppliers, company] = await Promise.all([
    db.customer.findMany({ select }), db.supplier.findMany({ select: { ...select, country: true } }), db.companyProfile.findFirst()
  ])
  const saved = new Map()
  const records = [...customers.map((c) => ({ ...c, kind: 'customer' })), ...suppliers.map((s) => ({ ...s, kind: 'supplier' }))]
  for (const record of records) {
    const key = documentKey(record.nit)
    if (isUnknown(key)) continue
    const current = saved.get(key) ?? { kind: record.kind, recordId: record.id }
    for (const field of ['name', 'documentType', 'personType', 'address', 'municipalityCode', 'country']) current[field] ||= record[field]
    saved.set(key, current)
  }
  const names = new Map([[DIAN, 'Dirección de Impuestos y Aduanas Nacionales']])

  return {
    /** Anota el tercero y devuelve su llave; `null` si no se sabe quién es. */
    see(nit, name) {
      const key = documentKey(nit)
      if (isUnknown(key)) return null
      if (name && !names.has(key)) names.set(key, name.trim())
      return key
    },

    /** Un empleado: su ficha está en Nómina y trae el nombre separado. */
    know(person) {
      const key = documentKey(person.document)
      if (isUnknown(key)) return null
      const { firstName, otherNames = '', lastName: lastName1, secondLastName: lastName2 = '' } = person
      const current = saved.get(key)
      saved.set(key, {
        kind: 'employee', recordId: person.id, name: [firstName, otherNames, lastName1, lastName2].filter(Boolean).join(' '), documentType: person.documentType, personType: 'NATURAL',
        address: person.address, municipalityCode: person.municipalityCode, ...(current && Object.fromEntries(Object.entries(current).filter(([, v]) => v))),
        split: { firstName, otherNames: otherNames ?? '', lastName1, lastName2: lastName2 ?? '' }
      })
      return key
    },

    /** Las columnas de identificación, y lo que le falta a su ficha. */
    describe(key) {
      const record = key === DIAN ? { documentType: '31', personType: 'JURIDICA', address: 'Carrera 8 6 C 38', municipalityCode: '11001' } : saved.get(key) ?? {}
      const name = record.name || names.get(key) || ''
      const documentType = record.documentType || (/^[89]\d{8}$/.test(key) ? '31' : '13')
      const isPerson = record.personType ? record.personType === 'NATURAL' : documentType !== '31'
      const foreign = isForeign(record) || ['42', '50'].includes(documentType)
      const missing = [
        !record.documentType && 'tipo de documento', !record.personType && 'tipo de persona',
        !record.address?.trim() && 'dirección', !record.municipalityCode && !isForeign(record) && 'municipio'
      ].filter(Boolean)
      return {
        name, missing, kind: record.kind ?? null, recordId: record.recordId ?? null, isPerson, isForeign: foreign,
        fields: {
          documentType, id: key, dv: documentType === '31' ? verificationDigit(key) : '',
          ...(isPerson ? { lastName1: '', lastName2: '', otherNames: '', company: '', ...(record.split ?? splitName(name)) } : { lastName1: '', lastName2: '', firstName: '', otherNames: '', company: name }),
          address: record.address ?? '', department: record.municipalityCode?.slice(0, 2) ?? '', municipality: record.municipalityCode?.slice(2) ?? '',
          // La exógena usa otra tabla de países: el del exterior se escribe en el archivo.
          country: isForeign(record) ? '' : COLOMBIA
        }
      }
    },

    livesAbroad: (key) => isForeign(saved.get(key) ?? {}),

    /** Un solo renglón para lo que no llega al tope o no se sabe de quién es. */
    grouped(company_ = company, label = 'CUANTÍAS MENORES') {
      return {
        documentType: '43', id: '222222222', dv: '', lastName1: '', lastName2: '', firstName: '', otherNames: '', company: label,
        address: company_?.address ?? '', department: company_?.municipalityCode?.slice(0, 2) ?? '', municipality: company_?.municipalityCode?.slice(2) ?? '', country: COLOMBIA
      }
    },
    company
  }
}
