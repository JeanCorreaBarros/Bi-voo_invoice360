import crypto from 'node:crypto'
import forge from 'node-forge'

// "CN=...,O=..." como lo pide la firma: del más específico al más general.
const ATTRIBUTES = { CN: 'CN', C: 'C', L: 'L', S: 'ST', ST: 'ST', O: 'O', OU: 'OU', STREET: 'STREET' }
export function distinguishedName(entity) {
  return [...entity.attributes].reverse().map((a) => {
    const value = /[,+"\\<>;]/.test(a.value) ? a.value.replace(/([,+"\\<>;])/g, '\\$1') : a.value
    return `${ATTRIBUTES[a.shortName] ?? a.type}=${value}`
  }).join(',')
}

const field = (entity, name) => entity.getField(name)?.value ?? ''
const sameName = (a, b) => a.hash === b.hash

/** Ordena la cadena: primero el certificado de la empresa y luego quien lo firmó. */
function buildChain(own, all) {
  const chain = [own]
  while (chain.length < 6) {
    const last = chain.at(-1)
    if (sameName(last.issuer, last.subject)) break
    const next = all.find((c) => sameName(c.subject, last.issuer) && !chain.includes(c))
    if (!next) break
    chain.push(next)
  }
  return chain
}

/** Abre un .p12/.pfx. Devuelve la llave y la cadena, o un error que se entiende. */
export function openCertificate(file, password) {
  let p12
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(file.toString('binary'))), false, password)
  } catch (error) {
    if (/password|MAC/i.test(error.message)) throw new Error('La contraseña no abre ese archivo. Es la que te entregó tu proveedor con el certificado (o la que pusiste al descargarlo)')
    throw new Error('Ese archivo no es un certificado .p12 o .pfx. Si tu certificado viene en una memoria (token), no se puede sacar de ahí: pide a tu proveedor la versión en archivo')
  }
  const { pkcs8ShroudedKeyBag, keyBag, certBag } = forge.pki.oids
  const bags = (type) => p12.getBags({ bagType: type })[type] ?? []
  const key = [...bags(pkcs8ShroudedKeyBag), ...bags(keyBag)].find((b) => b.key)?.key
  const certificates = bags(certBag).map((b) => b.cert).filter(Boolean)
  if (!key) throw new Error('El archivo no trae la llave para firmar. Pide a tu proveedor el certificado en formato .p12 o .pfx')

  const own = certificates.find((c) => c.publicKey.n && c.publicKey.n.equals(key.n) && c.publicKey.e.equals(key.e))
  if (!own) throw new Error('El archivo trae una llave pero no su certificado. Descárgalo de nuevo')
  return { keyPem: forge.pki.privateKeyToPem(key), chain: buildChain(own, certificates) }
}

/** Datos que se le muestran a la empresa para que confirme que es el suyo. */
export function describe(chain, nit) {
  const [own] = chain
  const digits = String(nit ?? '').replace(/\D/g, '')
  const values = own.subject.attributes.map((a) => String(a.value ?? ''))
  const alt = own.getExtension('subjectAltName')?.altNames ?? []
  return {
    certOwner: field(own.subject, 'O') || field(own.subject, 'CN'),
    certIssuer: field(own.issuer, 'CN') || field(own.issuer, 'O'),
    certSerial: BigInt(`0x${own.serialNumber}`).toString().slice(0, 60),
    // Cada entidad pone el NIT en un campo distinto: basta con que aparezca en alguno.
    certNitMatches: digits.length >= 6 && [...values, ...alt.map((a) => String(a.value ?? ''))].some((v) => v.replace(/[.\s-]/g, '').includes(digits)),
    certValidFrom: own.validity.notBefore,
    certValidTo: own.validity.notAfter,
    certChain: chain.map((c) => forge.pki.certificateToPem(c)).join('')
  }
}

/** Lo que necesita la firma, a partir de lo guardado. */
export function loadSigner(keyPem, chainPem) {
  const pems = chainPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
  return {
    key: crypto.createPrivateKey(keyPem),
    certificates: pems.map((pem) => {
      const der = new crypto.X509Certificate(pem).raw
      const cert = forge.pki.certificateFromPem(pem)
      return {
        base64: der.toString('base64'),
        digest: crypto.createHash('sha256').update(der).digest('base64'),
        issuer: distinguishedName(cert.issuer),
        serial: BigInt(`0x${cert.serialNumber}`).toString()
      }
    })
  }
}
