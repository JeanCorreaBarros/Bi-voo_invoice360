import { PrismaClient } from '../generated/tenant/index.js'

const toNumber = (field) => ({
  needs: { [field]: true },
  compute: (row) => (row[field] === null || row[field] === undefined ? row[field] : Number(row[field]))
})

// Único punto donde se crea el cliente de una empresa. Las cantidades de
// inventario son DECIMAL en la base y Prisma las entrega como objeto Decimal,
// con el que `a + b` concatena texto: aquí salen siempre como número, también
// en relaciones incluidas y dentro de transacciones. (Los aggregate/groupBy no
// pasan por aquí: a esos hay que aplicarles Number.)
export function createTenantClient(url) {
  return new PrismaClient(url ? { datasources: { db: { url } } } : undefined).$extends({
    result: {
      product: { stock: toNumber('stock'), minStock: toNumber('minStock'), maxStock: toNumber('maxStock') },
      kitComponent: { quantity: toNumber('quantity') },
      productBatch: { initialQuantity: toNumber('initialQuantity'), quantity: toNumber('quantity') },
      inventoryMovement: { quantity: toNumber('quantity') },
      stockTransfer: { quantity: toNumber('quantity') }
    }
  })
}
