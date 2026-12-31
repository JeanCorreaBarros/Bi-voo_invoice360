import crypto from 'node:crypto'
import { el, raw, readBlock, readTag, readTags } from './xml.js'

const URLS = {
  TEST: 'https://vpfe-hab.dian.gov.co/WcfDianCustomerServices.svc',
  PRODUCTION: 'https://vpfe.dian.gov.co/WcfDianCustomerServices.svc'
}
// Solo para las pruebas del programa: nunca se define en un servidor real.
const urlOf = (environment) => process.env.DIAN_TEST_URL || URLS[environment]

const SOAP = 'http://www.w3.org/2003/05/soap-envelope'
const WSA = 'http://www.w3.org/2005/08/addressing'
const WSU = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd'
const WSSE = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd'
const TOKEN = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3'
const BASE64 = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary'
const DS = 'http://www.w3.org/2000/09/xmldsig#'
const EXCLUSIVE = 'http://www.w3.org/2001/10/xml-exc-c14n#'

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('base64')

/** Mensaje con la firma que pide el servicio: va firmado el destino (wsa:To). */
export function buildEnvelope({ url, method, params, signer, now = new Date() }) {
  const id = crypto.randomUUID()
  // La forma canónica exclusiva de cada parte declara solo los prefijos que usa.
  const to = `<wsa:To xmlns:wsa="${WSA}" xmlns:wsu="${WSU}" wsu:Id="id-${id}">${url}</wsa:To>`
  const signedInfo = el('ds:SignedInfo', { 'xmlns:ds': DS }, [
    el('ds:CanonicalizationMethod', { Algorithm: EXCLUSIVE }, ''),
    el('ds:SignatureMethod', { Algorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256' }, ''),
    el('ds:Reference', { URI: `#id-${id}` }, [
      el('ds:Transforms', [el('ds:Transform', { Algorithm: EXCLUSIVE }, '')]),
      el('ds:DigestMethod', { Algorithm: 'http://www.w3.org/2001/04/xmlenc#sha256' }, ''),
      el('ds:DigestValue', sha256(to))
    ])
  ])
  const signature = crypto.sign('sha256', Buffer.from(signedInfo.value), signer.key).toString('base64')
  const header = el('soap:Header', { 'xmlns:wsa': WSA }, [
    el('wsse:Security', { 'xmlns:wsse': WSSE, 'xmlns:wsu': WSU }, [
      el('wsu:Timestamp', { 'wsu:Id': `TS-${id}` }, [
        el('wsu:Created', now.toISOString()), el('wsu:Expires', new Date(now.getTime() + 60000 * 5).toISOString())
      ]),
      el('wsse:BinarySecurityToken', { EncodingType: BASE64, ValueType: TOKEN, 'wsu:Id': `X509-${id}` }, signer.certificates[0].base64),
      el('ds:Signature', { 'xmlns:ds': DS, Id: `SIG-${id}` }, [
        signedInfo,
        el('ds:SignatureValue', signature),
        el('ds:KeyInfo', [el('wsse:SecurityTokenReference', [el('wsse:Reference', { URI: `#X509-${id}`, ValueType: TOKEN }, '')])])
      ])
    ]),
    el('wsa:Action', `http://wcf.dian.colombia/IWcfDianCustomerServices/${method}`),
    raw(to)
  ])
  const body = el('soap:Body', [el(`wcf:${method}`, Object.entries(params).map(([name, value]) => el(`wcf:${name}`, value)))])
  return el('soap:Envelope', { 'xmlns:soap': SOAP, 'xmlns:wcf': 'http://wcf.dian.colombia' }, [header, body]).value
}

/** Sin respuesta: no se sabe si la DIAN lo recibió. */
export class DianUnavailable extends Error {}

async function call(environment, method, params, signer, { timeout = 60000 } = {}) {
  const url = urlOf(environment)
  let text
  let status
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': `application/soap+xml;charset=UTF-8;action="http://wcf.dian.colombia/IWcfDianCustomerServices/${method}"` },
      body: buildEnvelope({ url, method, params, signer }),
      signal: AbortSignal.timeout(timeout)
    })
    status = res.status
    text = await res.text()
  } catch (error) {
    console.error(`[dian] ${method}: sin respuesta`, error.cause?.code ?? error.name)
    throw new DianUnavailable('La DIAN no respondió. Consulta el estado en unos minutos')
  }
  const result = readBlock(text, `${method}Result`)
  if (result !== null) return result

  const fault = readTags(text, 'Text')[0] ?? ''
  console.error(`[dian] ${method}: respuesta ${status}`, fault.slice(0, 300))
  if (/security|InvalidSecurity|FailedAuthentication/i.test(text)) {
    throw new Error('La DIAN no aceptó el certificado. Revisa que sea el mismo de la empresa, que esté vigente y que la hora del servidor sea correcta')
  }
  throw new DianUnavailable('El servicio de la DIAN está presentando fallas. Intenta en unos minutos')
}

/** Lo que contestó la DIAN sobre un documento. */
function parseResponse(block) {
  const errors = readTags(readBlock(block, 'ErrorMessage') ?? '', 'string')
  const bytes = readTag(block, 'XmlBase64Bytes')
  return {
    valid: readTag(block, 'IsValid') === 'true',
    code: readTag(block, 'StatusCode') ?? '',
    description: readTag(block, 'StatusDescription') ?? '',
    message: readTag(block, 'StatusMessage') ?? '',
    errors,
    key: readTag(block, 'XmlDocumentKey'),
    responseXml: bytes ? Buffer.from(bytes, 'base64').toString('utf8') : null
  }
}

export const sendBill = async (environment, { fileName, zip }, signer, options) =>
  parseResponse(await call(environment, 'SendBillSync', { fileName, contentFile: zip.toString('base64') }, signer, options))

/** Nómina electrónica y sus notas de ajuste. */
export const sendPayroll = async (environment, zip, signer) =>
  parseResponse(await call(environment, 'SendNominaSync', { contentFile: zip.toString('base64') }, signer))

/** Avisos del comprador sobre la factura que recibió (numeral 7.13 del anexo). */
export const sendEvent = async (environment, zip, signer) =>
  parseResponse(await call(environment, 'SendEventUpdateStatus', { contentFile: zip.toString('base64') }, signer))

export const getStatus = async (environment, uuid, signer) => parseResponse(await call(environment, 'GetStatus', { trackId: uuid }, signer))

/** Set de pruebas: la DIAN lo procesa después y entrega un número para consultar. */
export async function sendTestSet({ fileName, zip, testSetId }, signer) {
  const block = await call('TEST', 'SendTestSetAsync', { fileName, contentFile: zip.toString('base64'), testSetId }, signer)
  return { trackId: readTag(block, 'ZipKey') || null, errors: readTags(block, 'ProcessedMessage').filter(Boolean) }
}

export async function getStatusZip(trackId, signer) {
  const block = await call('TEST', 'GetStatusZip', { trackId }, signer)
  return parseResponse(readBlock(block, 'DianResponse') ?? block)
}

export async function getNumberingRange({ nit, softwareId }, signer) {
  const block = await call('PRODUCTION', 'GetNumberingRange', { accountCode: nit, accountCodeT: nit, softwareCode: softwareId }, signer)
  const ranges = [...block.matchAll(/<(?:\w+:)?NumberRangeResponse(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?NumberRangeResponse>/g)].map(([, r]) => ({
    resolutionNumber: readTag(r, 'ResolutionNumber'), resolutionDate: readTag(r, 'ResolutionDate'), prefix: readTag(r, 'Prefix') ?? '',
    fromNumber: Number(readTag(r, 'FromNumber')), toNumber: Number(readTag(r, 'ToNumber')),
    validFrom: readTag(r, 'ValidDateFrom'), validTo: readTag(r, 'ValidDateTo'), technicalKey: readTag(r, 'TechnicalKey')
  }))
  return { code: readTag(block, 'OperationCode'), description: readTag(block, 'OperationDescription'), ranges }
}
