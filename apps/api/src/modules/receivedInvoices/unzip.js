import zlib from 'node:zlib'

// Saca los XML del ZIP que mandan los proveedores, con topes: un archivo
// pequeño puede inflarse hasta llenar la memoria.
const MAX_FILES = 50
const MAX_SIZE = 10 * 1024 * 1024
const bad = () => new Error('No se pudo abrir el archivo comprimido. Ábrelo en tu computador y sube el que termina en .xml')

export function xmlFilesOf(zip) {
  let end = zip.length - 22
  while (end >= 0 && zip.length - end < 66000 && zip.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0 || zip.length - end >= 66000) throw bad()
  const count = zip.readUInt16LE(end + 10)
  let at = zip.readUInt32LE(end + 16)
  if (count > MAX_FILES) throw new Error('El archivo comprimido trae demasiados archivos')
  const files = []
  let total = 0
  try {
    for (let i = 0; i < count; i++) {
      if (zip.readUInt32LE(at) !== 0x02014b50) throw bad()
      const [flags, method] = [zip.readUInt16LE(at + 8), zip.readUInt16LE(at + 10)]
      const packed = zip.readUInt32LE(at + 20)
      const [nameLength, extra, comment] = [zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32)]
      const header = zip.readUInt32LE(at + 42)
      const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
      at += 46 + nameLength + extra + comment
      if (!/\.xml$/i.test(name)) continue
      if (flags & 1) throw new Error('El archivo comprimido tiene clave. Ábrelo en tu computador y sube el que termina en .xml')
      if (zip.readUInt32LE(header) !== 0x04034b50) throw bad()
      const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28)
      const data = zip.subarray(start, start + packed)
      const content = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: MAX_SIZE }) : null
      if (!content) throw bad()
      total += content.length
      if (total > MAX_SIZE * 2) throw new Error('El archivo comprimido es demasiado grande')
      files.push({ name, content })
    }
  } catch (error) {
    throw error.code || error instanceof RangeError ? bad() : error
  }
  return files
}
