import crypto from 'node:crypto'
import { el, raw } from './xml.js'

const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256'
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'
const XMLDSIG = 'http://www.w3.org/2000/09/xmldsig#'
const POLICY = {
  url: 'https://facturaelectronica.dian.gov.co/politicadefirma/v2/politicadefirmav2.pdf',
  digest: 'dMoMvtcG5aIzgYo0tIsSQeVJBDnUnfSOfBpxXrmor0Y=',
  description: 'Política de firma para facturas electrónicas de la República de Colombia.'
}

const NAMESPACES = {
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  ds: XMLDSIG,
  ext: 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
  sts: 'dian:gov:co:facturaelectronica:Structures-2-1',
  xades: 'http://uri.etsi.org/01903/v1.3.2#',
  xades141: 'http://uri.etsi.org/01903/v1.4.1#',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance'
}

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('base64')
const digest = (value) => [el('ds:DigestMethod', { Algorithm: SHA256 }, ''), el('ds:DigestValue', value)]

/**
 * Arma el documento con su firma (XAdES-EPES, la que exige la DIAN).
 * `root` es Invoice, CreditNote, DebitNote o AttachedDocument. La nómina no es
 * UBL: trae en `dialect` su propio espacio de nombres.
 */
export function signDocument({ root, extensions = [], body, signer, signingTime, dialect }) {
  const namespace = dialect?.namespace ?? `urn:oasis:names:specification:ubl:schema:xsd:${root}-2`
  const prefixes = Object.keys(NAMESPACES).filter((p) => !dialect || !['cac', 'cbc', 'sts'].includes(p))
  const declarations = ` xmlns="${namespace}"${prefixes.map((p) => ` xmlns:${p}="${NAMESPACES[p]}"`).join('')}`
  // En la forma canónica, los atributos sin prefijo van antes que los demás.
  const location = `${dialect?.attributes ?? ''} xsi:schemaLocation="${dialect?.location ?? `${namespace} http://docs.oasis-open.org/ubl/os-UBL-2.1/xsd/maindoc/UBL-${root}-2.1.xsd`}"`

  const compose = (signature) => {
    const extension = (content) => el('ext:UBLExtension', [el('ext:ExtensionContent', content)])
    const all = el('ext:UBLExtensions', [...extensions.map(extension), extension(signature)])
    return `<${root}${declarations}${location}>${all.value}${body.map((b) => b?.value ?? '').join('')}</${root}>`
  }
  // Al firmar una parte sola, la forma canónica le agrega los espacios de
  // nombres que hereda de la raíz.
  const standalone = (node) => node.value.replace(/^<[\w:]+/, (tag) => tag + declarations)

  const id = `xmldsig-${crypto.randomUUID()}`
  const keyInfo = el('ds:KeyInfo', { Id: `${id}-keyinfo` }, [
    el('ds:X509Data', [el('ds:X509Certificate', signer.certificates[0].base64)])
  ])
  const properties = el('xades:SignedProperties', { Id: `${id}-signedprops` }, [
    el('xades:SignedSignatureProperties', [
      el('xades:SigningTime', signingTime),
      el('xades:SigningCertificate', signer.certificates.map((c) => el('xades:Cert', [
        el('xades:CertDigest', digest(c.digest)),
        el('xades:IssuerSerial', [el('ds:X509IssuerName', c.issuer), el('ds:X509SerialNumber', c.serial)])
      ]))),
      el('xades:SignaturePolicyIdentifier', [el('xades:SignaturePolicyId', [
        el('xades:SigPolicyId', [el('xades:Identifier', POLICY.url), el('xades:Description', POLICY.description)]),
        el('xades:SigPolicyHash', digest(POLICY.digest))
      ])]),
      el('xades:SignerRole', [el('xades:ClaimedRoles', [el('xades:ClaimedRole', 'supplier')])])
    ])
  ])
  const signedInfo = el('ds:SignedInfo', [
    el('ds:CanonicalizationMethod', { Algorithm: C14N }, ''),
    el('ds:SignatureMethod', { Algorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256' }, ''),
    el('ds:Reference', { Id: `${id}-ref0`, URI: '' }, [
      el('ds:Transforms', [el('ds:Transform', { Algorithm: `${XMLDSIG}enveloped-signature` }, '')]),
      ...digest(sha256(compose('')))
    ]),
    el('ds:Reference', { URI: `#${id}-keyinfo` }, digest(sha256(standalone(keyInfo)))),
    el('ds:Reference', { Type: 'http://uri.etsi.org/01903#SignedProperties', URI: `#${id}-signedprops` }, digest(sha256(standalone(properties))))
  ])
  const signature = el('ds:Signature', { Id: id }, [
    signedInfo,
    el('ds:SignatureValue', { Id: `${id}-sigvalue` }, crypto.sign('sha256', Buffer.from(standalone(signedInfo)), signer.key).toString('base64')),
    keyInfo,
    el('ds:Object', [el('xades:QualifyingProperties', { Target: `#${id}` }, [properties])])
  ])
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n${compose(raw(signature.value))}`
}
