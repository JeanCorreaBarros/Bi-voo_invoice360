import crypto from 'node:crypto'
import { environmentCode, portalUrl } from './codes.js'
import { signDocument } from './sign.js'
import { DIAN_AGENCY, dianExtension } from './ubl.js'
import { el } from './xml.js'

// Avisos del comprador sobre una factura electrónica (numerales 6.5.4 y 6.5.5
// del Anexo Técnico 1.9): un ApplicationResponse firmado por la empresa.
export const EVENTS = {
  '030': 'Acuse de recibo de Factura Electrónica de Venta',
  '031': 'Reclamo de la Factura Electrónica de Venta',
  '032': 'Recibo del bien y/o prestación del servicio',
  '033': 'Aceptación expresa'
}
export const CLAIMS = { '01': 'Documento con inconsistencias', '02': 'Mercancía no entregada', '03': 'Mercancía entregada parcialmente', '04': 'Servicio no prestado' }
const NEEDS_PERSON = ['030', '032']

/** CUDE de un aviso (numeral 11.5). */
export const eventCode = ({ number, date, time, senderId, receiverId, code, reference, documentType, pin }) =>
  crypto.createHash('sha384').update(`${number}${date}${time}${senderId}${receiverId}${code}${reference}${documentType}${pin}`, 'utf8').digest('hex')

const party = (name, p) => el(name, [el('cac:PartyTaxScheme', [
  el('cbc:RegistrationName', p.name),
  el('cbc:CompanyID', { ...DIAN_AGENCY, schemeID: p.dv, schemeName: p.documentType, schemeVersionID: p.isCompany ? '1' : '2' }, p.id),
  el('cac:TaxScheme', [el('cbc:ID', '01'), el('cbc:Name', 'IVA')])
])])

export function buildEvent({ code, claimCode, number, date, time, environment, invoice, person }, { supplier: company, software, signer }) {
  const seller = invoice.supplier
  const cude = eventCode({ number, date, time, senderId: company.id, receiverId: seller.id, code, reference: invoice.number, documentType: invoice.type, pin: software.pin })
  const mode = environmentCode(environment)
  const body = [
    el('cbc:UBLVersionID', 'UBL 2.1'),
    el('cbc:CustomizationID', '1'),
    el('cbc:ProfileID', 'DIAN 2.1: ApplicationResponse de la Factura Electrónica de Venta'),
    el('cbc:ProfileExecutionID', mode),
    el('cbc:ID', number),
    el('cbc:UUID', { schemeID: mode, schemeName: 'CUDE-SHA384' }, cude),
    el('cbc:IssueDate', date),
    el('cbc:IssueTime', time),
    party('cac:SenderParty', company),
    party('cac:ReceiverParty', seller),
    el('cac:DocumentResponse', [
      el('cac:Response', [
        el('cbc:ResponseCode', code === '031' ? { listID: claimCode, name: CLAIMS[claimCode] } : {}, code),
        el('cbc:Description', EVENTS[code])
      ]),
      el('cac:DocumentReference', [
        el('cbc:ID', invoice.number),
        el('cbc:UUID', { schemeName: 'CUFE-SHA384' }, invoice.cufe),
        el('cbc:DocumentTypeCode', invoice.type)
      ]),
      NEEDS_PERSON.includes(code) && el('cac:IssuerParty', [el('cac:Person', [
        el('cbc:ID', person.documentType === '31' ? { schemeID: person.dv, schemeName: '31' } : { schemeName: person.documentType }, person.document),
        el('cbc:FirstName', person.firstName),
        el('cbc:FamilyName', person.lastName),
        person.job && el('cbc:JobTitle', person.job),
        person.area && el('cbc:OrganizationDepartment', person.area)
      ])])
    ])
  ]
  const extension = dianExtension({ company, software, number, qr: portalUrl(environment, invoice.cufe) })
  return { cude, xml: signDocument({ root: 'ApplicationResponse', extensions: [extension], body, signer, signingTime: `${date}T${time}` }) }
}
