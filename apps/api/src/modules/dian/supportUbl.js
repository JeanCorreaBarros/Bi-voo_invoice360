import { el } from './xml.js'
import { environmentCode, round2, supportCode, supportQrText } from './codes.js'
import { DEPARTMENTS } from './departments.js'
import { COUNTRIES } from './countries.js'
import { signDocument } from './sign.js'
import { decimal, descriptions, dianExtension, identity, money, taxScheme, taxSubtotal, totalsOf } from './ubl.js'

// Documento soporte y nota de ajuste según el Anexo Técnico 1.1 (Resolución
// 000167 de 2021). Los papeles van al revés de una factura: el «proveedor» del
// XML es el vendedor y el «cliente» es la empresa que emite el documento.
const KINDS = {
  SUPPORT_DOCUMENT: {
    root: 'Invoice', line: 'InvoiceLine', quantity: 'InvoicedQuantity', type: ['InvoiceTypeCode', '05'],
    profile: 'DIAN 2.1: documento soporte en adquisiciones efectuadas a no obligados a facturar.'
  },
  SUPPORT_ADJUSTMENT: {
    root: 'CreditNote', line: 'CreditNoteLine', quantity: 'CreditedQuantity', type: ['CreditNoteTypeCode', '95'],
    profile: 'DIAN 2.1: Nota de ajuste al documento soporte en adquisiciones efectuadas a sujetos no obligados a expedir factura o documento equivalente'
  }
}
const SCHEME = 'CUDS-SHA384'
const TAXES = { IVA: ['01', 'IVA'], NONE: ['ZZ', 'No aplica'] }
// En qué se calcula cada retención que recibe la DIAN. El reteICA es municipal y no va.
const WITHHELD = [['reteiva', ['05', 'ReteIVA'], (l) => l.tax], ['retefuente', ['06', 'ReteRenta'], (l) => l.net]]

const taxParty = (party) => el('cac:PartyTaxScheme', [
  el('cbc:RegistrationName', party.name),
  identity('cbc:CompanyID', party),
  el('cbc:TaxLevelCode', party.responsibility),
  el('cac:TaxScheme', [el('cbc:ID', (party.chargesIva ? TAXES.IVA : TAXES.NONE)[0]), el('cbc:Name', (party.chargesIva ? TAXES.IVA : TAXES.NONE)[1])])
])

function vendorAddress(vendor) {
  const department = vendor.municipalityCode?.slice(0, 2)
  return el('cac:Address', [
    !vendor.isForeign && el('cbc:ID', vendor.municipalityCode),
    el('cbc:CityName', vendor.city),
    vendor.postalCode && el('cbc:PostalZone', vendor.postalCode),
    !vendor.isForeign && el('cbc:CountrySubentity', DEPARTMENTS[department]),
    !vendor.isForeign && el('cbc:CountrySubentityCode', department),
    el('cac:AddressLine', [el('cbc:Line', vendor.address)]),
    el('cac:Country', [el('cbc:IdentificationCode', vendor.country), el('cbc:Name', { languageID: 'es' }, COUNTRIES[vendor.country])])
  ])
}

const partyGroup = (name, party, location) => el(name, [
  el('cbc:AdditionalAccountID', party.isCompany ? '1' : '2'),
  el('cac:Party', [location && el('cac:PhysicalLocation', [location]), taxParty(party)])
])

const subtotal = ([id, name], { base, tax, percent }) => el('cac:TaxSubtotal', [
  money('cbc:TaxableAmount', base),
  money('cbc:TaxAmount', tax),
  el('cac:TaxCategory', [el('cbc:Percent', percent.toFixed(2)), taxScheme([id, name])])
])

/** Un grupo por retención. La base sale de las líneas que la llevan. */
function withholdings(lines, percents) {
  return WITHHELD.flatMap(([key, scheme, baseOf]) => {
    const base = round2(lines.reduce((sum, l) => sum + baseOf(l), 0))
    if (!(percents?.[key] > 0) || base <= 0) return []
    const tax = round2((base * percents[key]) / 100)
    return [el('cac:WithholdingTaxTotal', [money('cbc:TaxAmount', tax), subtotal(scheme, { base, tax, percent: percents[key] })])]
  })
}

const ivaGroups = (groups) => el('cac:TaxTotal', [money('cbc:TaxAmount', groups.reduce((s, g) => s + g.tax, 0)), ...groups.map((g) => taxSubtotal({ ...g, kind: 'IVA' }))])

function lineGroup(kind, line, index, { period, percents }) {
  const names = KINDS[kind]
  return el(`cac:${names.line}`, [
    el('cbc:ID', String(index + 1)),
    el(`cbc:${names.quantity}`, { unitCode: line.unit }, decimal(line.quantity)),
    money('cbc:LineExtensionAmount', line.net),
    period && el('cac:InvoicePeriod', [el('cbc:StartDate', period.date), el('cbc:DescriptionCode', period.code), el('cbc:Description', period.name)]),
    !line.excluded && ivaGroups([{ base: line.net, tax: line.tax, percent: line.percent }]),
    // La DIAN rechaza una retención del total que no esté también en las líneas.
    ...(kind === 'SUPPORT_DOCUMENT' ? withholdings([line], percents) : []),
    el('cac:Item', [
      ...descriptions(line.description),
      el('cac:SellersItemIdentification', [el('cbc:ID', line.code)]),
      el('cac:StandardItemIdentification', [el('cbc:ID', { schemeID: '999', schemeName: 'Estándar de adopción del contribuyente' }, line.code)])
    ]),
    el('cac:Price', [
      el('cbc:PriceAmount', { currencyID: 'COP' }, decimal(line.price)),
      el('cbc:BaseQuantity', { unitCode: line.unit }, '1.00')
    ])
  ])
}

/** Documento soporte o nota de ajuste, firmado y listo para enviar, con su CUDS. */
export function buildSupport(document, { software, signer }) {
  const { kind, environment, number, date, time, vendor, supplier: company, resolution, reference } = document
  const names = KINDS[kind]
  const isNote = kind === 'SUPPORT_ADJUSTMENT'
  const totals = totalsOf(document)
  const summary = { number, date, time, net: totals.net, iva: totals.iva, total: totals.total, vendorId: vendor.id, companyId: company.id, environment }
  const uuid = supportCode({ ...summary, pin: software.pin })
  const qr = supportQrText({ ...summary, uuid, isNote })

  const body = [
    el('cbc:UBLVersionID', 'UBL 2.1'),
    el('cbc:CustomizationID', vendor.isForeign ? '11' : '10'),
    el('cbc:ProfileID', names.profile),
    el('cbc:ProfileExecutionID', environmentCode(environment)),
    el('cbc:ID', number),
    el('cbc:UUID', { schemeID: environmentCode(environment), schemeName: SCHEME }, uuid),
    el('cbc:IssueDate', date),
    el('cbc:IssueTime', time),
    !isNote && document.isCredit && el('cbc:DueDate', document.dueDate),
    el(`cbc:${names.type[0]}`, names.type[1]),
    document.note && el('cbc:Note', document.note),
    el('cbc:DocumentCurrencyCode', 'COP'),
    el('cbc:LineCountNumeric', String(document.lines.length)),
    isNote && el('cac:DiscrepancyResponse', [
      el('cbc:ReferenceID', reference.number), el('cbc:ResponseCode', document.reasonCode), el('cbc:Description', document.reason)
    ]),
    isNote && el('cac:BillingReference', [el('cac:InvoiceDocumentReference', [
      el('cbc:ID', reference.number), el('cbc:UUID', { schemeName: SCHEME }, reference.uuid), el('cbc:IssueDate', reference.date)
    ])]),
    partyGroup('cac:AccountingSupplierParty', vendor, vendorAddress(vendor)),
    partyGroup('cac:AccountingCustomerParty', company),
    el('cac:PaymentMeans', [
      el('cbc:ID', document.isCredit ? '2' : '1'),
      el('cbc:PaymentMeansCode', document.paymentMethod),
      document.isCredit && el('cbc:PaymentDueDate', document.dueDate)
    ]),
    totals.groups.length > 0 && ivaGroups(totals.groups),
    ...(isNote ? [] : withholdings(document.lines, document.percents)),
    el('cac:LegalMonetaryTotal', [
      money('cbc:LineExtensionAmount', totals.net),
      money('cbc:TaxExclusiveAmount', totals.taxable),
      money('cbc:TaxInclusiveAmount', totals.withTax),
      money('cbc:PayableAmount', totals.total)
    ]),
    ...document.lines.map((line, i) => lineGroup(kind, line, i, document))
  ].filter(Boolean)

  const extension = dianExtension({ resolution: !isNote && resolution, company, software, number, qr })
  return { uuid, qr, total: totals.total, xml: signDocument({ root: names.root, extensions: [extension], body, signer, signingTime: `${date}T${time}` }) }
}
