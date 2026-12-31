// Lee un XML que llega de afuera. No interpreta DOCTYPE ni entidades propias:
// con ellos un archivo puede leer del servidor o crecer sin fin.
const MAX_NODES = 200000
const MAX_DEPTH = 100
const bad = () => new Error('El archivo está dañado o no es una factura electrónica')
const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const decode = (text) => text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
  if (name) return ENTITIES[name] ?? all
  const code = hex ? parseInt(hex, 16) : Number(dec)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
})
const local = (name) => name.slice(name.indexOf(':') + 1)

export class Node {
  constructor(name, attrs) { this.name = name; this.attrs = attrs; this.children = []; this.text = '' }
  /** El primer hijo que siga esa ruta: node.at('cac:Price/PriceAmount') sin prefijos. */
  at(path) { return path.split('/').reduce((node, name) => node?.children.find((c) => c.name === name), this) ?? null }
  all(name) { return this.children.filter((c) => c.name === name) }
  value(path) { return (path ? this.at(path) : this)?.text.trim() || null }
}

export function parseXml(source) {
  const xml = source.replace(/^\uFEFF/, '').trimStart()
  if (!xml.startsWith('<')) throw bad()
  if (/<!(DOCTYPE|ENTITY)/i.test(xml.slice(0, xml.search(/<[A-Za-z]/) + 1))) throw bad()
  const root = new Node('', {})
  const stack = [root]
  let at = 0
  let nodes = 0
  while (at < xml.length) {
    const open = xml.indexOf('<', at)
    const top = stack[stack.length - 1]
    if (open === -1) break
    if (open > at) top.text += decode(xml.slice(at, open))
    if (xml.startsWith('<![CDATA[', open)) {
      const end = xml.indexOf(']]>', open)
      if (end === -1) throw bad()
      top.text += xml.slice(open + 9, end)
      at = end + 3
    } else if (xml.startsWith('<!--', open)) {
      const end = xml.indexOf('-->', open)
      if (end === -1) throw bad()
      at = end + 3
    } else if (xml.startsWith('<?', open)) {
      const end = xml.indexOf('?>', open)
      if (end === -1) throw bad()
      at = end + 2
    } else if (xml.startsWith('<!', open)) throw bad()
    else {
      const tag = /<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/y
      tag.lastIndex = open
      const found = tag.exec(xml)
      if (!found) throw bad()
      const [, closing, name, attributes, empty] = found
      if (closing) {
        if (stack.length < 2 || top.name !== local(name)) throw bad()
        stack.pop()
      } else {
        if (++nodes > MAX_NODES || stack.length > MAX_DEPTH) throw bad()
        const attrs = {}
        for (const [, key, a, b] of attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[local(key)] = decode(a ?? b)
        const node = new Node(local(name), attrs)
        top.children.push(node)
        if (!empty) stack.push(node)
      }
      at = tag.lastIndex
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) throw bad()
  return root.children[0]
}
