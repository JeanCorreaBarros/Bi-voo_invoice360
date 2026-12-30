import { el } from './xml.js'
import { amount, environmentCode, qrText, round2, softwareSecurityCode, uniqueCode } from './codes.js'
import { signDocument } from './sign.js'
import { DEPARTMENTS } from './departments.js'

export const DIAN_AGENCY = { schemeAgencyID: '195', schemeAgencyName: 'CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)' }
// Tablas 13.2.2 y 13.2.6.2 del Anexo Técnico 1.9.
const TAXES = { IVA: ['01', 'IVA'], INC: ['04', 'INC'], BOTH: ['ZA', 'IVA e INC'], NONE: ['ZZ', 'No aplica'] }
const AIU_OPERATION = '09'

// `type` es el código del documento; `cude`, que su clave única se arma con el PIN del software.
const KINDS = {
  INVOICE: { root: 'Invoice', line: 'InvoiceLine', quantity: 'InvoicedQuantity', total: 'LegalMonetaryTotal', operation: '10', type: '01', profile: 'DIAN 2.1: Factura Electrónica de Venta' },
  CREDIT_NOTE: { root: 'CreditNote', line: 'CreditNoteLine', quantity: 'CreditedQuantity', total: 'LegalMonetaryTotal', operation: '20', type: '91', cude: true, profile: 'DIAN 2.1: Nota Crédito de Factura Electrónica de Venta' },
  DEBIT_NOTE: { root: 'DebitNote', line: 'DebitNoteLine', quantity: 'DebitedQuantity', total: 'RequestedMonetaryTotal', operation: '30', cude: true, profile: 'DIAN 2.1: Nota Débito de Factura Electrónica de Venta' }
}
const POS = {
  POS_TICKET: { ...KINDS.INVOICE, type: '20', cude: true, profile: 'DIAN 2.1: Documento Equivalente POS' },
  POS_CREDIT: { ...KINDS.CREDIT_NOTE, type: '94', profile: 'DIAN 2.1: Nota de ajuste crédito al documento equivalente' },
  POS_DEBIT: { ...KINDS.DEBIT_NOTE, operation: '20', profile: 'DIAN 2.1: Nota de ajuste débito al documento equivalente' }
}
// La DIAN no contestó: el tiquete se entrega sin validar, con otro tipo y el mismo número.
const CONTINGENCY = { type: '08', operation: '20' }
const namesOf = (kind) => KINDS[kind] ?? POS[kind]

// Las unidades del programa son texto libre; las de la DIAN, códigos.
const UNITS = [
  ['KGM', /^(kg|kgs|kilo|kilos|kilogramos?)$/], ['GRM', /^(g|gr|grs|gramos?)$/], ['LBR', /^(lb|lbs|libras?)$/], ['TNE', /^(t|ton|toneladas?)$/],
  ['LTR', /^(l|lt|lts|litros?)$/], ['MLT', /^(ml|mililitros?)$/], ['GLL', /^(gl|gal|galon|galones)$/],
  ['MTR', /^(m|mt|mts|metros?)$/], ['CMT', /^(cm|cms|centimetros?)$/], ['MTK', /^(m2|metros? cuadrados?)$/], ['MTQ', /^(m3|metros? cubicos?)$/],
  ['DZN', /^(doc|docena|docenas)$/], ['PR', /^(par|pares)$/], ['PK', /^(paq|paquetes?)$/], ['BX', /^(caja|cajas|cj)$/], ['HUR', /^(h|hr|hrs|horas?)$/], ['DAY', /^(dia|dias)$/], ['MON', /^(mes|meses)$/], ['ANN', /^(ano|anos|anual)$/]
]
export function unitCode(unit) {
  const name = String(unit ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.]/g, '')
  return UNITS.find(([, pattern]) => pattern.test(name))?.[0] ?? '94'
}

// La DIAN recibe hasta 300 letras en cada descripción, y hasta tres por línea.
export const descriptions = (value) => (value.match(/[\s\S]{1,300}/g) ?? []).slice(0, 3).map((part) => el('cbc:Description', part))

export const money = (name, value) => el(name, { currencyID: 'COP' }, amount(value))
export const taxScheme = ([id, name]) => el('cac:TaxScheme', [el('cbc:ID', id), el('cbc:Name', name)])
export const identity = (name, party) => el(name, { ...DIAN_AGENCY, schemeID: party.dv, schemeName: party.documentType }, party.id)

function address(name, party) {
  if (!party.municipalityCode) return null
  const department = party.municipalityCode.slice(0, 2)
  return el(name, [
    el('cbc:ID', party.municipalityCode),
    el('cbc:CityName', party.city),
    party.postalCode && el('cbc:PostalZone', party.postalCode),
    el('cbc:CountrySubentity', DEPARTMENTS[department]),
    el('cbc:CountrySubentityCode', department),
    el('cac:AddressLine', [el('cbc:Line', party.address)]),
    el('cac:Country', [el('cbc:IdentificationCode', 'CO'), el('cbc:Name', { languageID: 'es' }, 'Colombia')])
  ])
}

const taxParty = (party, withAddress) => el('cac:PartyTaxScheme', [
  el('cbc:RegistrationName', party.name),
  identity('cbc:CompanyID', party),
  el('cbc:TaxLevelCode', party.responsibility),
  withAddress && address('cac:RegistrationAddress', party),
  taxScheme(party.chargesConsumption ? (party.chargesIva ? TAXES.BOTH : TAXES.INC) : party.chargesIva ? TAXES.IVA : TAXES.NONE)
])

function partyGroup(name, party, prefix, identified = !party.isCompany) {
  const location = address('cac:Address', party)
  return el(name, [
    el('cbc:AdditionalAccountID', party.isCompany ? '1' : '2'),
    el('cac:Party', [
      party.ciiu && el('cbc:IndustryClassificationCode', party.ciiu),
      identified && el('cac:PartyIdentification', [identity('cbc:ID', party)]),
      el('cac:PartyName', [el('cbc:Name', party.tradeName || party.name)]),
      location && el('cac:PhysicalLocation', [location]),
      taxParty(party, true),
      el('cac:PartyLegalEntity', [
        el('cbc:RegistrationName', party.name),
        identity('cbc:CompanyID', party),
        prefix && el('cac:CorporateRegistrationScheme', [el('cbc:ID', prefix)])
      ]),
      (party.email || party.phone) && el('cac:Contact', [
        party.phone && el('cbc:Telephone', party.phone),
        party.email && el('cbc:ElectronicMail', party.email)
      ])
    ])
  ])
}

export const taxSubtotal = ({ kind, base, tax, percent }) => el('cac:TaxSubtotal', [
  money('cbc:TaxableAmount', base),
  money('cbc:TaxAmount', tax),
  el('cac:TaxCategory', [el('cbc:Percent', amount(percent)), taxScheme(TAXES[kind])])
])
const taxTotal = (groups) => el('cac:TaxTotal', [money('cbc:TaxAmount', groups.reduce((s, g) => s + g.tax, 0)), ...groups.map(taxSubtotal)])

const discountGroup = (reason, value, base, code) => el('cac:AllowanceCharge', [
  el('cbc:ID', '1'),
  el('cbc:ChargeIndicator', 'false'),
  code && el('cbc:AllowanceChargeReasonCode', code),
  el('cbc:AllowanceChargeReason', reason),
  el('cbc:MultiplierFactorNumeric', amount((value / base) * 100)),
  money('cbc:Amount', value),
  money('cbc:BaseAmount', base)
])

// Precio y cantidad, sin ceros de relleno: una nota puede traer más decimales.
export const decimal = (value) => {
  const [whole, fraction = ''] = Number(value).toFixed(6).split('.')
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`
}

function lineGroup(kind, line, index) {
  const names = namesOf(kind)
  const discount = line.discount > 0 && discountGroup('Descuento', line.discount, round2(line.net + line.discount))
  const taxes = !line.excluded && taxTotal([{ kind: line.kind ?? 'IVA', base: line.net, tax: line.tax, percent: line.percent }])
  return el(`cac:${names.line}`, [
    el('cbc:ID', String(index + 1)),
    line.note && el('cbc:Note', line.note),
    el(`cbc:${names.quantity}`, { unitCode: line.unit }, decimal(line.quantity)),
    money('cbc:LineExtensionAmount', line.net),
    ...(names.root === 'Invoice' ? [el('cbc:FreeOfChargeIndicator', 'false'), discount, taxes] : [taxes, discount]),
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

export function totalsOf(document) {
  const groups = new Map()
  for (const line of document.lines) {
    if (line.excluded) continue
    const kind = line.kind ?? 'IVA'
    const key = `${kind} ${line.percent}`
    const group = groups.get(key) ?? { kind, percent: line.percent, base: 0, tax: 0 }
    group.base = round2(group.base + line.net)
    group.tax = round2(group.tax + line.tax)
    groups.set(key, group)
  }
  const net = round2(document.lines.reduce((s, l) => s + l.net, 0))
  const taxOf = (kind) => round2([...groups.values()].filter((g) => g.kind === kind).reduce((s, g) => s + g.tax, 0))
  const [iva, consumption] = [taxOf('IVA'), taxOf('INC')]
  const discount = round2(document.discount ?? 0)
  return {
    groups: [...groups.values()], net, iva, consumption, discount,
    taxable: round2([...groups.values()].reduce((s, g) => s + g.base, 0)),
    withTax: round2(net + iva + consumption),
    total: round2(net + iva + consumption - discount)
  }
}

/** Numeración autorizada, software que envía y código QR. `company` es quien emite. */
export const dianExtension = ({ resolution, company, software, number, qr }) => el('sts:DianExtensions', [
  resolution && el('sts:InvoiceControl', [
    el('sts:InvoiceAuthorization', resolution.number),
    el('sts:AuthorizationPeriod', [el('cbc:StartDate', resolution.from), el('cbc:EndDate', resolution.to)]),
    el('sts:AuthorizedInvoices', [el('sts:Prefix', resolution.prefix), el('sts:From', String(resolution.first)), el('sts:To', String(resolution.last))])
  ]),
  el('sts:InvoiceSource', [el('cbc:IdentificationCode', {
    listAgencyID: '6', listAgencyName: 'United Nations Economic Commission for Europe',
    listSchemeURI: 'urn:oasis:names:specification:ubl:codelist:gc:CountryIdentificationCode-2.1'
  }, 'CO')]),
  el('sts:SoftwareProvider', [
    el('sts:ProviderID', { ...DIAN_AGENCY, schemeID: company.dv, schemeName: '31' }, company.id),
    el('sts:SoftwareID', DIAN_AGENCY, software.id)
  ]),
  el('sts:SoftwareSecurityCode', DIAN_AGENCY, softwareSecurityCode(software.id, software.pin, number)),
  el('sts:AuthorizationProvider', [el('sts:AuthorizationProviderID', { ...DIAN_AGENCY, schemeID: '4', schemeName: '31' }, '800197268')]),
  el('sts:QRCode', qr)
])

const pairs = (values) => Object.entries(values).flatMap(([name, value]) => [el('Name', name), el('Value', value)])

/** Lo que el tiquete lleva de más: quién hizo el programa, el comprador y la caja. */
const ticketExtensions = ({ maker, buyer, register }, net) => [
  el('FabricanteSoftware', [el('InformacionDelFabricanteDelSoftware', pairs({
    NombreApellido: maker.personName, RazonSocial: maker.companyName, NombreSoftware: maker.softwareName
  }))]),
  el('BeneficiosComprador', [el('InformacionBeneficiosComprador', pairs({ Codigo: buyer.code, NombresApellidos: buyer.name, Puntos: buyer.points }))]),
  el('PuntoVenta', [el('InformacionCajaVenta', pairs({
    PlacaCaja: register.plate, 'UbicaciónCaja': register.location, Cajero: register.cashier, TipoCaja: register.type, 'CódigoVenta': register.code, SubTotal: amount(net)
  }))])
]

/** Factura, tiquete POS o nota firmada, lista para enviar. Devuelve también su CUFE o CUDE. */
export function buildDocument(document, { software, signer }) {
  const { kind, environment, number, date, time, customer, resolution, reference } = document
  const isPos = Object.hasOwn(POS, kind)
  const names = { ...namesOf(kind), ...(document.contingency ? CONTINGENCY : {}) }
  const isNote = names.root !== 'Invoice'
  const cude = Boolean(names.cude)
  const scheme = cude ? 'CUDE-SHA384' : 'CUFE-SHA384'
  const totals = totalsOf(document)
  const supplier = { ...document.supplier, chargesConsumption: totals.groups.some((g) => g.kind === 'INC') }
  const summary = { number, date, time, net: totals.net, iva: totals.iva, consumption: totals.consumption, total: totals.total, supplierId: supplier.id, customerId: customer.id, environment }
  const uuid = uniqueCode({ ...summary, secret: cude ? software.pin : resolution.technicalKey })
  const qr = qrText({ ...summary, uuid, isNote: cude })

  const extension = dianExtension({ resolution: !isNote && resolution, company: supplier, software, number, qr })

  const body = [
    el('cbc:UBLVersionID', 'UBL 2.1'),
    el('cbc:CustomizationID', document.isAiu ? AIU_OPERATION : names.operation),
    el('cbc:ProfileID', names.profile),
    el('cbc:ProfileExecutionID', environmentCode(environment)),
    el('cbc:ID', number),
    el('cbc:UUID', { schemeID: environmentCode(environment), schemeName: scheme }, uuid),
    el('cbc:IssueDate', date),
    el('cbc:IssueTime', time),
    names.root === 'Invoice' && el('cbc:InvoiceTypeCode', names.type),
    names.root === 'CreditNote' && el('cbc:CreditNoteTypeCode', names.type),
    document.note && el('cbc:Note', document.note),
    el('cbc:DocumentCurrencyCode', 'COP'),
    el('cbc:LineCountNumeric', String(document.lines.length)),
    isNote && el('cac:DiscrepancyResponse', [
      el('cbc:ReferenceID', reference.number), el('cbc:ResponseCode', document.reasonCode), el('cbc:Description', document.reason)
    ]),
    isNote && el('cac:BillingReference', [el('cac:InvoiceDocumentReference', [
      el('cbc:ID', reference.number), el('cbc:UUID', isPos ? { schemeID: environmentCode(environment), schemeName: scheme } : { schemeName: 'CUFE-SHA384' }, reference.uuid), el('cbc:IssueDate', reference.date),
      isPos && el('cbc:DocumentTypeCode', '20')
    ])]),
    document.contingency && el('cac:AdditionalDocumentReference', [
      el('cbc:ID', { schemeName: scheme }, number), el('cbc:IssueDate', date), el('cbc:DocumentTypeCode', POS.POS_TICKET.type)
    ]),
    partyGroup('cac:AccountingSupplierParty', supplier, isNote ? number.replace(/\d+$/, '') : resolution.prefix),
    partyGroup('cac:AccountingCustomerParty', customer, null, isPos || !customer.isCompany),
    el('cac:PaymentMeans', [
      el('cbc:ID', document.isCredit ? '2' : '1'),
      el('cbc:PaymentMeansCode', document.paymentMethod),
      document.isCredit && el('cbc:PaymentDueDate', document.dueDate)
    ]),
    totals.discount > 0 && discountGroup('Descuento general', totals.discount, totals.net, '01'),
    // Un grupo por impuesto, con sus tarifas adentro (reglas FAS01a y FAS01b).
    ...['IVA', 'INC'].map((tax) => totals.groups.filter((g) => g.kind === tax)).filter((g) => g.length).map(taxTotal),
    el(`cac:${names.total}`, [
      money('cbc:LineExtensionAmount', totals.net),
      money('cbc:TaxExclusiveAmount', totals.taxable),
      money('cbc:TaxInclusiveAmount', totals.withTax),
      totals.discount > 0 && money('cbc:AllowanceTotalAmount', totals.discount),
      money('cbc:PayableAmount', totals.total)
    ]),
    ...document.lines.map((line, i) => lineGroup(kind, line, i))
  ].filter(Boolean)

  return { uuid, qr, total: totals.total, xml: signDocument({ root: names.root, extensions: [extension, ...(kind === 'POS_TICKET' ? ticketExtensions(document, totals.net) : [])], body, signer, signingTime: `${date}T${time}` }) }
}

/** Contenedor que recibe el cliente: el documento firmado y la respuesta de la DIAN. */
export function buildAttached({ id, environment, number, uuid, cude, date, time, issued, supplier, customer, xml, responseXml, validation }, signer) {
  const attachment = (content) => el('cac:Attachment', [el('cac:ExternalReference', [
    el('cbc:MimeCode', 'text/xml'), el('cbc:EncodingCode', 'UTF-8'), el('cbc:Description', content)
  ])])
  return signDocument({
    root: 'AttachedDocument', signer, signingTime: `${date}T${time}`,
    body: [
      el('cbc:UBLVersionID', 'UBL 2.1'),
      el('cbc:CustomizationID', 'Documentos adjuntos'),
      el('cbc:ProfileID', 'Factura Electrónica de Venta'),
      el('cbc:ProfileExecutionID', environmentCode(environment)),
      el('cbc:ID', id),
      el('cbc:IssueDate', date),
      el('cbc:IssueTime', time),
      el('cbc:DocumentType', 'Contenedor de Factura Electrónica'),
      el('cbc:ParentDocumentID', number),
      el('cac:SenderParty', [taxParty(supplier)]),
      el('cac:ReceiverParty', [taxParty(customer)]),
      attachment(xml),
      el('cac:ParentDocumentLineReference', [
        el('cbc:LineID', '1'),
        el('cac:DocumentReference', [
          el('cbc:ID', number),
          el('cbc:UUID', { schemeName: cude ? 'CUDE-SHA384' : 'CUFE-SHA384' }, uuid),
          el('cbc:IssueDate', issued),
          el('cbc:DocumentType', 'ApplicationResponse'),
          attachment(responseXml),
          el('cac:ResultOfVerification', [
            el('cbc:ValidatorID', 'Unidad Especial Dirección de Impuestos y Aduanas Nacionales'),
            el('cbc:ValidationResultCode', '02'),
            el('cbc:ValidationDate', validation.date),
            el('cbc:ValidationTime', validation.time)
          ])
        ])
      ])
    ]
  })
}
