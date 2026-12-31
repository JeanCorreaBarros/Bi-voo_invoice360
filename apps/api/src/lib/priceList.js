import { isFinalConsumer, splitNit } from './parties.js'

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100

/**
 * El precio de un producto en una lista. Manda el precio escrito; si no hay,
 * el porcentaje sobre el precio general, redondeado como pidió la empresa.
 */
export function priceIn(list, written, general) {
  if (written !== undefined && written !== null) return Number(written)
  const percent = Number(list.percent)
  if (!percent) return general
  const price = general * (1 + percent / 100)
  // Un producto barato no puede quedar en 0 por redondear a miles.
  const rounded = list.rounding > 0 ? Math.round(price / list.rounding) * list.rounding : price
  return round2(rounded > 0 ? rounded : price)
}

const NO_LIST = async (product) => product.price

/** Cómo cobrarle a un cliente: devuelve una función producto → precio. */
export async function customerPricing(db, { customerId, nit }) {
  const select = { priceList: true }
  let customer = null
  if (customerId) customer = await db.customer.findUnique({ where: { id: String(customerId) }, select })
  else if (String(nit ?? '').trim() && !isFinalConsumer(nit)) customer = await db.customer.findFirst({ where: { active: true, nit: { in: nitVariants(nit) } }, select })
  const list = customer?.priceList
  if (!list?.active) return NO_LIST
  return async (product) => {
    const item = await db.priceListItem.findUnique({ where: { priceListId_productId: { priceListId: list.id, productId: product.id } } })
    return priceIn(list, item?.price, product.price)
  }
}

/** Un mismo documento escrito como «900123456», «900123456-8» o «900.123.456-8». */
export function nitVariants(nit) {
  const raw = String(nit).trim()
  const { number, dv } = splitNit(raw)
  const dotted = number.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const digits = dv ? [dv] : ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
  return [...new Set([raw, number, dotted, ...digits.flatMap((d) => [`${number}-${d}`, `${dotted}-${d}`])])].filter(Boolean)
}
