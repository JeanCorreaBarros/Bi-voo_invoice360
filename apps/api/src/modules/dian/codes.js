import crypto from 'node:crypto'

const sha384 = (text) => crypto.createHash('sha384').update(text, 'utf8').digest('hex')
export const amount = (value) => (Math.round((Number(value) + Number.EPSILON) * 100) / 100).toFixed(2)
export const round2 = (value) => Number(amount(value))

// 1 = producción, 2 = pruebas
export const environmentCode = (environment) => (environment === 'PRODUCTION' ? '1' : '2')

/**
 * CUFE de una factura (con la clave técnica de la numeración) o CUDE de una
 * nota (con el PIN del software). `date` y `time` son los del documento.
 */
export const uniqueCode = ({ number, date, time, net, iva, consumption = 0, total, supplierId, customerId, secret, environment }) =>
  sha384(`${number}${date}${time}${amount(net)}01${amount(iva)}04${amount(consumption)}030.00${amount(total)}${supplierId}${customerId}${secret}${environmentCode(environment)}`)

export const softwareSecurityCode = (softwareId, pin, number) => sha384(`${softwareId}${pin}${number}`)

export const portalUrl = (environment, uuid) =>
  `https://catalogo-vpfe${environment === 'PRODUCTION' ? '' : '-hab'}.dian.gov.co/document/searchqr?documentkey=${uuid}`

export const qrText = ({ number, date, time, net, iva, consumption = 0, total, supplierId, customerId, uuid, environment, isNote }) => [
  `NumFac: ${number}`, `FecFac: ${date}`, `HorFac: ${time}`, `NitFac: ${supplierId}`, `DocAdq: ${customerId}`,
  `ValFac: ${amount(net)}`, `ValIva: ${amount(iva)}`, `ValOtroIm: ${amount(consumption)}`, `ValTolFac: ${amount(total)}`,
  `${isNote ? 'CUDE' : 'CUFE'}: ${uuid}`, `QRCode: ${portalUrl(environment, uuid)}`
].join('\n')

/** CUDS del documento soporte y su nota: primero el vendedor, después la empresa (numeral 14.1 del anexo). */
export const supportCode = ({ number, date, time, net, iva, total, vendorId, companyId, pin, environment }) =>
  sha384(`${number}${date}${time}${amount(net)}01${amount(iva)}${amount(total)}${vendorId}${companyId}${pin}${environmentCode(environment)}`)

export const supportQrText = ({ number, date, time, net, iva, total, vendorId, companyId, uuid, environment, isNote }) => {
  const kind = isNote ? 'NAS' : 'DS'
  return [
    `Num${kind}: ${number}`, `Fec${kind}: ${date}`, `Hor${kind}: ${time}`, `NumSNO: ${vendorId}`, `DocAdq: ${companyId}`,
    `Val${kind}: ${amount(net)}`, `ValIva: ${amount(iva)}`, `ValTol${kind}: ${amount(total)}`, `CUDS: ${uuid}`, `QRCode: ${portalUrl(environment, uuid)}`
  ].join('\n')
}
