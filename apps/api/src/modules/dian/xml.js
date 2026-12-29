// XML en su forma canónica (C14N): los atributos ordenados, sin etiquetas
// abreviadas y con los caracteres escapados como dice la norma. Al escribirlo
// así desde el comienzo, el texto que se envía es el mismo que se firma.
// Los caracteres de control no caben en un XML.
const clean = (value) => String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/\r\n?/g, '\n')
const text = (value) => clean(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const attribute = (value) => clean(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;')

class Raw { constructor(value) { this.value = value } }
export const raw = (value) => new Raw(value)

/** el('cbc:ID', { schemeID: '1' }, 'texto' | hijo | [hijos]). Lo vacío (null, false) no se escribe. */
export function el(name, attributes, children) {
  if (children === undefined && (attributes === null || typeof attributes !== 'object' || Array.isArray(attributes) || attributes instanceof Raw)) {
    children = attributes
    attributes = {}
  }
  if (children === null || children === undefined || children === false) return null
  const attrs = Object.keys(attributes).filter((k) => attributes[k] !== null && attributes[k] !== undefined).sort((a, b) => (a < b ? -1 : 1))
    .map((k) => ` ${k}="${attribute(attributes[k])}"`).join('')
  const content = (Array.isArray(children) ? children : [children]).filter((c) => c !== null && c !== undefined && c !== false)
    .map((c) => (c instanceof Raw ? c.value : text(c))).join('')
  return new Raw(`<${name}${attrs}>${content}</${name}>`)
}

const unescape = (value) => value
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, raw) => raw.replace(/&/g, '&amp;'))
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

const element = (name) => `<(?:[\\w.-]+:)?${name}(?:\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>)`

/** Lee de una respuesta el texto de una etiqueta, con cualquier prefijo. */
export function readTag(xml, name) {
  const found = new RegExp(element(name)).exec(xml)
  return found ? unescape(found[1] ?? '').trim() : null
}
export const readTags = (xml, name) => [...xml.matchAll(new RegExp(element(name), 'g'))].map((m) => unescape(m[1] ?? '').trim())
/** El contenido sin traducir, para seguir buscando adentro. */
export const readBlock = (xml, name) => new RegExp(element(name)).exec(xml)?.[1] ?? null
