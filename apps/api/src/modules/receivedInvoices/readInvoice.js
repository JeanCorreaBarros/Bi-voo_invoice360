import { splitNit, verificationDigit } from '../../lib/parties.js'
import { parseXml } from './xmlTree.js'
import { xmlFilesOf } from './unzip.js'

// Entiende la factura electrónica que manda un proveedor: el contenedor
// (AttachedDocument), la factura sola o el ZIP con cualquiera de los dos.

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const number = (node, path) => {
  const n = Number(node?.value(path) ?? 0)
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new Error('La factura trae un valor que no se entiende')
  return n
}
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null
const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(value ?? '') && Number.isFinite(Date.parse(value.slice(0, 10))) ? value.slice(0, 10) : null)

function decode(buffer) {
  const declared = /encoding\s*=\s*["']([\w-]+)["']/i.exec(buffer.subarray(0, 200).toString('latin1'))?.[1] ?? 'utf-8'
  try { return new TextDecoder(declared).decode(buffer) } catch { return buffer.toString('utf8') }
}

const NOT_INVOICE = {
  CreditNote: 'Es una nota crédito, no una factura. Regístrala en la compra o el gasto con «Devolución o rebaja»',
  DebitNote: 'Es una nota débito, no una factura. Regístrala como un gasto del mismo proveedor',
  ApplicationResponse: 'Es la respuesta de la DIAN, no la factura. Sube el archivo de la factura'
}

/** De todos los XML que lleguen, el de la factura. */
export function openFile(buffer) {
  if (!buffer?.length) throw new Error('El archivo está vacío')
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') throw new Error('Ese es el PDF. Sube el archivo que termina en .xml o el .zip que llegó en el correo')
  const candidates = buffer.readUInt32LE ? (buffer.length > 3 && buffer.readUInt32LE(0) === 0x04034b50 ? xmlFilesOf(buffer).map((f) => f.content) : [buffer]) : []
  if (!candidates.length) throw new Error('El archivo comprimido no trae ninguna factura (.xml)')
  const problems = []
  const found = []
  for (const content of candidates) {
    try { found.push(readInvoice(decode(content))) } catch (error) { problems.push(error) }
  }
  if (!found.length) throw problems[0]
  if (new Set(found.map((f) => f.cufe)).size > 1) throw new Error('El archivo comprimido trae varias facturas: sube cada una por aparte')
  // El contenedor trae además la validación de la DIAN.
  return found.find((f) => f.validated) ?? found[0]
}

function unwrap(root) {
  if (root.name !== 'AttachedDocument') return { invoice: root, validated: false, xml: null }
  const xml = root.value('Attachment/ExternalReference/Description')
  if (!xml) throw new Error('El archivo no trae la factura adentro. Pídele al proveedor que la envíe de nuevo')
  const response = root.at('ParentDocumentLineReference/DocumentReference/Attachment/ExternalReference/Description')
  let validated = false
  try { validated = response ? parseXml(response.text.trim()).value('DocumentResponse/Response/ResponseCode') === '02' : false } catch { /* sin respuesta legible queda sin validar */ }
  return { invoice: parseXml(xml), validated, xml }
}

function party(node) {
  const p = node?.at('Party')
  const scheme = p?.at('PartyTaxScheme')
  const id = scheme?.at('CompanyID')
  const nit = splitNit(id?.text ?? '').number
  if (!nit) return null
  const address = p.at('PhysicalLocation/Address') ?? scheme.at('RegistrationAddress')
  const documentType = /^\d{2}$/.test(id.attrs.schemeName ?? '') ? id.attrs.schemeName : '31'
  return {
    nit, documentType, dv: documentType === '31' ? verificationDigit(nit) : null, isCompany: node.value('AdditionalAccountID') !== '2',
    name: clip(scheme.value('RegistrationName') ?? p.value('PartyName/Name') ?? p.value('PartyLegalEntity/RegistrationName'), 200) ?? nit, tradeName: clip(p.value('PartyName/Name'), 200),
    responsibility: clip(scheme.value('TaxLevelCode'), 60), email: clip(p.value('Contact/ElectronicMail'), 200), phone: clip(p.value('Contact/Telephone'), 40),
    address: clip(address?.value('AddressLine/Line'), 200), city: clip(address?.value('CityName'), 80), department: clip(address?.value('CountrySubentity'), 80), municipalityCode: /^\d{5}$/.test(address?.value('ID') ?? '') ? address.value('ID') : null
  }
}

const TAX = { '01': 'IVA', '04': 'INC' }
const HELD = { '06': 'retefuente', '07': 'reteica', '05': 'reteiva' }

function readLine(node, i) {
  const quantity = number(node, 'InvoicedQuantity') || 1
  const total = round2(number(node, 'LineExtensionAmount'))
  let taxKind = 'NONE'
  let taxPercent = 0
  let other = 0
  for (const tax of node.all('TaxTotal')) {
    for (const sub of tax.all('TaxSubtotal')) {
      const kind = TAX[sub.value('TaxCategory/TaxScheme/ID')]
      const percent = number(sub, 'TaxCategory/Percent')
      if (!kind) other += number(sub, 'TaxAmount') // bolsas, licores, bebidas azucaradas...: va al costo
      else if (percent > 0 || taxKind === 'NONE') { taxKind = kind; taxPercent = percent }
    }
  }
  const item = node.at('Item')
  return {
    line: i, code: clip(item?.value('SellersItemIdentification/ID') ?? item?.value('StandardItemIdentification/ID'), 80), barcode: clip(item?.value('StandardItemIdentification/ID'), 80),
    description: clip(item?.all('Description').map((d) => d.text).join(' ') || node.value('Note'), 500) ?? `Renglón ${i + 1}`,
    quantity, unit: node.at('InvoicedQuantity')?.attrs.unitCode ?? null, total: round2(total + other), taxKind, taxPercent
  }
}

export function readInvoice(text) {
  const { invoice, validated, xml } = unwrap(parseXml(text))
  if (NOT_INVOICE[invoice.name]) throw new Error(NOT_INVOICE[invoice.name])
  if (invoice.name !== 'Invoice') throw new Error('Ese archivo no es una factura electrónica')

  const cufe = (invoice.value('UUID') ?? '').toLowerCase()
  const invoiceNumber = clip(invoice.value('ID'), 40)
  const date = day(invoice.value('IssueDate'))
  const supplier = party(invoice.at('AccountingSupplierParty'))
  const customer = party(invoice.at('AccountingCustomerParty'))
  if (!/^[0-9a-f]{96}$/.test(cufe) || !invoiceNumber || !date || !supplier) throw new Error('La factura está incompleta: le falta el número, la fecha, el CUFE o quién la expidió')
  const currency = invoice.value('DocumentCurrencyCode') ?? 'COP'
  if (currency !== 'COP') throw new Error(`La factura está en otra moneda (${clip(currency, 5)}). Regístrala a mano en pesos`)

  const type = invoice.value('InvoiceTypeCode') ?? '01'
  // 05: es un documento soporte, que hace quien compra.
  if (type === '05') throw new Error('Es un documento soporte, no una factura')
  const totals = invoice.at('LegalMonetaryTotal')
  const lines = invoice.all('InvoiceLine').map(readLine)
  if (!lines.length || lines.length > 1000) throw new Error('La factura no trae renglones que se puedan leer')

  // Un descuento o cargo de toda la factura se reparte entre los renglones.
  const allowance = number(totals, 'ChargeTotalAmount') - number(totals, 'AllowanceTotalAmount')
  const base = lines.reduce((sum, l) => sum + l.total, 0)
  if (Math.abs(allowance) >= 0.01 && base > 0) {
    let left = round2(allowance)
    lines.forEach((l, i) => {
      const share = i === lines.length - 1 ? left : round2((allowance * l.total) / base)
      left = round2(left - share)
      l.total = round2(l.total + share)
    })
  }
  const held = {}
  for (const group of invoice.all('WithholdingTaxTotal')) {
    for (const sub of group.all('TaxSubtotal')) {
      const key = HELD[sub.value('TaxCategory/TaxScheme/ID')]
      if (key) held[key] = number(sub, 'TaxCategory/Percent')
    }
  }
  const means = invoice.all('PaymentMeans')
  const isCredit = means.some((m) => m.value('ID') === '2')
  const dueDate = isCredit ? day(means.map((m) => m.value('PaymentDueDate')).find(Boolean) ?? invoice.value('DueDate')) : null
  const subtotal = round2(lines.reduce((sum, l) => sum + l.total, 0))
  const total = round2(number(totals, 'PayableAmount') + number(totals, 'PrepaidAmount'))
  return {
    cufe, kind: type === '20' ? 'POS' : 'INVOICE', type, number: invoiceNumber, date, dueDate: dueDate && dueDate >= date ? dueDate : null, isCredit, validated,
    isTest: invoice.value('ProfileExecutionID') === '2', supplier, customer, lines, held, subtotal, total, tax: round2(total - subtotal), note: clip(invoice.all('Note').map((n) => n.text).join(' '), 500), xml: xml ?? text
  }
}
