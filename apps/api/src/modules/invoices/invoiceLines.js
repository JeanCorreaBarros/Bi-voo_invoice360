import { applyAiu, readAiu, withholdingBase } from '../../lib/aiu.js'
import { customerPricing } from '../../lib/priceList.js'
import { parseQuantity } from '../../lib/quantity.js'
import { consumptionOf, lineTax, taxOf } from '../../lib/tax.js'
import { withholdingAmounts } from '../../lib/withholdings.js'
import { round2 } from '../accounting/journalEntry.service.js'

// Un precio o total en 0 (un obsequio) es un valor, no un campo vacío.
const isGiven = (value) => value !== undefined && value !== null && value !== ''

// Lo que se escribe en la línea («Mantenimiento de marzo, sede norte») es lo
// que sale en la factura. Vacío: el nombre del catálogo.
const lineName = (item, product) => String(item.descripcion ?? '').trim().slice(0, 600) || product.name

// Quien manda el impuesto en pesos puede no decir cuál es: se reconoce por el
// valor si coincide con el del producto, y si no, cuenta como IVA.
function taxOfLine(product, item, net) {
  if (item.orderItemIva === undefined) {
    const tax = taxOf(product, item)
    return { ...tax, iva: lineTax(net, tax.taxPercent) }
  }
  const iva = Number(item.orderItemIva)
  if (!Number.isFinite(iva) || iva < 0) throw new Error(`El impuesto de «${product.name}» no es válido`)
  const said = isGiven(item.taxPercent) || item.taxKind
  const tax = taxOf(product, item)
  const matches = Math.abs(lineTax(net, tax.taxPercent) - iva) <= 1
  if (said && !matches) throw new Error(`El impuesto de «${product.name}» no corresponde a su tarifa del ${tax.taxPercent} %`)
  return matches ? { ...tax, iva } : { taxKind: 'IVA', taxPercent: null, iva }
}

/**
 * Las líneas de una factura con su impuesto. `savedAiu`: el AIU ya viene en
 * renglones (de una cotización o de la misma factura) y no se vuelve a calcular.
 */
export async function buildInvoiceLines(tx, data, { alreadyDelivered = false, savedAiu = null } = {}) {
  const aiu = savedAiu ? null : readAiu(data.aiu)
  if (aiu && Number(data.globalDiscount || 0) > 0) throw new Error('En una factura con AIU el descuento va en cada línea')

  // Sin precio en la línea, el de la lista del cliente.
  const priceFor = await customerPricing(tx, { customerId: data.priceCustomerId, nit: data.orderReceiverNit })

  let lines = []
  for (const item of data.items) {
    const product = await tx.product.findUnique({ where: { id: item.productId } })
    if (!product) throw new Error('Producto no existe')
    if (product.aiuConcept && !savedAiu) throw new Error('Los renglones del AIU los calcula el programa: marca «Contrato con AIU»')

    // Usar orderItemQuantity si existe, sino quantity
    const quantity = parseQuantity(item.orderItemQuantity || item.quantity, { product })

    // Un KIT no lleva stock propio (se arma de sus componentes al vender, ver
    // stockConsumption.js): consumeStock() valida cada componente más adelante.
    if (!alreadyDelivered && product.type !== 'SERVICE' && product.type !== 'KIT' && product.stock < quantity) {
      throw new Error(`Stock insuficiente para ${product.name}`)
    }

    const price = Number(isGiven(item.orderItemPrice) ? item.orderItemPrice : await priceFor(product))
    const itemDesc = Number(item.orderItemDesc ?? 0)
    const line = { product, name: lineName(item, product), quantity, price, itemDesc }
    if (aiu) {
      lines.push(line)
      continue
    }

    const subtotal = price * quantity
    let tax = taxOfLine(product, item, subtotal - itemDesc)
    if (savedAiu && tax.iva === 0) tax = { taxKind: 'NONE', taxPercent: 0, iva: 0 }
    const expected = subtotal + tax.iva - itemDesc
    const total = Number(isGiven(item.orderItemFinalAmount) ? item.orderItemFinalAmount : expected)
    if (Math.abs(expected - total) > 0.01) {
      throw new Error(`Item ${item.itemName}: Total incorrecto. Enviaste ${total}, esperado ${expected.toFixed(2)}`)
    }
    lines.push({ ...line, ...tax, subtotal, total })
  }

  if (aiu) {
    const applied = await applyAiu(tx, lines.map((l) => ({ quantity: l.quantity, price: l.price, discount: l.itemDesc })), aiu)
    // El costo directo no hace parte de la base gravable.
    const priced = [
      ...lines.map((l, i) => ({ ...l, price: applied.direct[i].price, itemDesc: applied.direct[i].discount, taxKind: 'NONE', taxPercent: 0, iva: 0 })),
      ...applied.extras.map(({ tax, discount, ...e }) => ({ ...e, itemDesc: discount, iva: tax }))
    ]
    lines = priced.map((l) => ({ ...l, subtotal: l.price * l.quantity, total: round2(l.price * l.quantity - l.itemDesc + l.iva) }))
    return { lines, aiu: applied.aiu }
  }

  // Una nota crédito devuelve por producto: con los dos impuestos no sabría cuál.
  const kinds = new Map()
  for (const { product, taxKind } of lines) {
    if (taxKind === 'NONE') continue
    if ((kinds.get(product.id) ?? taxKind) !== taxKind) throw new Error(`«${product.name}» no puede llevar IVA y consumo en la misma factura`)
    kinds.set(product.id, taxKind)
  }
  const base = round2(lines.filter((l) => l.product.aiuConcept).reduce((sum, l) => sum + l.subtotal - l.itemDesc, 0))
  return { lines, aiu: savedAiu && { ...savedAiu, base } }
}

// Cuánto del subtotal es de servicios. El descuento general se reparte entre todo.
function servicesPart(lines, subtotal) {
  const net = (list) => list.reduce((sum, l) => sum + l.subtotal - l.itemDesc, 0)
  const all = net(lines)
  return all > 0 ? round2(subtotal * net(lines.filter((l) => l.product.type === 'SERVICE')) / all) : 0
}

/** Los totales de la factura: columnas que se guardan y valores del comprobante. */
export function invoiceTotals(lines, { globalDiscount, percents, aiu }) {
  const sum = (pick) => lines.reduce((total, l) => total + pick(l), 0)
  const beforeTax = sum((l) => l.subtotal)
  const tax = sum((l) => l.iva)
  const afterTax = sum((l) => l.total)
  const consumption = consumptionOf(lines.map((l) => ({ taxKind: l.taxKind, tax: l.iva })))
  const net = beforeTax - globalDiscount - sum((l) => l.itemDesc)
  // El reteIVA es solo sobre el IVA.
  const withheld = withholdingAmounts(percents, { base: withholdingBase(aiu, net), tax: tax - consumption })
  return {
    columns: {
      orderSubtotalBeforeTax: beforeTax,
      orderTotalBeforeTax: beforeTax - globalDiscount,
      orderTotalTax: tax,
      consumptionTax: consumption,
      ...(aiu ? { aiu } : {}),
      orderTotalDesc: globalDiscount,
      retencion: String(percents.retefuente),
      reteica: percents.reteica,
      reteiva: percents.reteiva,
      withheldAmount: withheld.total,
      orderTotalAfterTax: afterTax,
      // Lo que el cliente paga de verdad
      orderTotalAmountDue: round2(afterTax - globalDiscount - withheld.total)
    },
    entry: {
      subtotal: round2(net), services: servicesPart(lines, round2(net)), tax, consumption, withheld,
      costOfGoods: lines
        .filter((l) => l.product.type !== 'SERVICE')
        .reduce((total, l) => total + Number(l.product.cost || 0) * l.quantity, 0)
    }
  }
}

export const detailRows = (lines, invoiceId, orderPrefix) => lines.map((l) => ({
  invoiceId,
  orderPrefix,
  productId: l.product.id,

  itemCode: l.product.sku,
  reference: l.product.reference || '',
  itemName: l.name,
  descripcion: l.product.description || '',

  orderItemQuantity: l.quantity,
  orderItemPrice: l.price,
  orderItemIva: l.iva,
  taxKind: l.taxKind,
  taxPercent: l.taxPercent,
  orderItemDesc: l.itemDesc,
  orderItemFinalAmount: l.total
}))
