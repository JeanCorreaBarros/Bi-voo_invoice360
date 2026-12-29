import { toBusinessDay } from '../../lib/dates.js'
import { hasFraction } from '../../lib/quantity.js'
import { round2, getLastActiveClose } from '../accounting/journalEntry.service.js'
import { SECTIONS, SECTION_BY_KEY, normalizeText } from './sections.js'
import { convert, formatMoney, MAX_MONEY, nitBase, splitInvoiceNumber } from './values.js'

const PRODUCT_TYPES = { producto: 'PRODUCT', servicio: 'SERVICE', 'materia prima': 'RAW_MATERIAL', 'producto terminado': 'FINISHED_PRODUCT' }
const BANK_TYPES = { ahorros: 'AHORROS', ahorro: 'AHORROS', corriente: 'CORRIENTE' }
const YES_NO = { si: true, s: true, x: true, no: false, n: false }
const CLASSES = {
  1: ['ASSET', 'DEBIT'], 2: ['LIABILITY', 'CREDIT'], 3: ['EQUITY', 'CREDIT'], 4: ['INCOME', 'CREDIT'],
  5: ['EXPENSE', 'DEBIT'], 6: ['COST', 'DEBIT'], 7: ['COST', 'DEBIT']
}
const DETAIL_NAMES = { receivables: 'Por cobrar', payables: 'Por pagar', inventory: 'Inventario', banks: 'Bancos', assets: 'Activos fijos' }

async function loadContext(db, rows) {
  const skus = [...new Set(rows.inventory.map((r) => r.sku).filter(Boolean))]
  const [accounts, settings, customers, suppliers, products, warehouses, banks, assets, resolutions, invoices, purchases, lastClose, posted] =
    await Promise.all([
      db.account.findMany(),
      db.accountingSettings.findFirst(),
      db.customer.findMany({ select: { id: true, nit: true, name: true, active: true } }),
      db.supplier.findMany({ select: { id: true, nit: true, name: true, active: true } }),
      db.product.findMany({
        where: { sku: { in: skus } },
        select: {
          id: true, sku: true, name: true, type: true, stock: true, cost: true, active: true, allowsDecimals: true, tracksBatches: true,
          _count: { select: { movements: true } }
        }
      }),
      db.warehouse.findMany(),
      db.bankAccount.findMany(),
      db.fixedAsset.findMany({ select: { code: true } }),
      db.resolution.findMany(),
      rows.receivables.length ? db.invoice.findMany({ select: { orderPrefix: true, orderId: true } }) : [],
      rows.payables.length ? db.purchase.findMany({ where: { status: { not: 'CANCELLED' } }, select: { supplierNit: true, invoiceNumber: true } }) : [],
      getLastActiveClose(db),
      db.openingBalance.count({ where: { status: 'POSTED' } })
    ])
  return {
    accountByCode: new Map(accounts.map((a) => [a.code, a])),
    accountById: new Map(accounts.map((a) => [a.id, a])),
    settings: settings ?? {},
    customerByNit: new Map(customers.filter((c) => c.nit).map((c) => [nitBase(c.nit), c])),
    supplierByNit: new Map(suppliers.filter((c) => c.nit).map((c) => [nitBase(c.nit), c])),
    productBySku: new Map(products.map((p) => [p.sku, p])),
    warehouseByName: new Map(warehouses.map((w) => [normalizeText(w.name), w])),
    defaultWarehouse: warehouses.find((w) => w.isDefault) ?? null,
    bankByNumber: new Map(banks.map((b) => [b.accountNumber.replace(/[\s.]/g, ''), b])),
    assetCodes: new Set(assets.map((a) => a.code)),
    resolutionByPrefix: new Map(resolutions.map((r) => [r.prefix, r])),
    invoiceKeys: new Set(invoices.map((i) => `${i.orderPrefix}|${i.orderId}`)),
    purchaseKeys: new Set(purchases.map((p) => `${nitBase(p.supplierNit)}|${normalizeText(p.invoiceNumber)}`)),
    lastClose,
    posted
  }
}

/**
 * Revisa el borrador completo contra la empresa y arma el plan de carga.
 * No escribe nada. `errors` impide confirmar; `warnings` son cosas que la
 * persona debe aceptar antes de confirmar.
 */
export async function buildPlan(db, { cutoffDate, data }) {
  const errors = []
  const warnings = []
  const day = toBusinessDay(cutoffDate)
  const fail = (section, index, column, message) =>
    errors.push({ section, row: index === null ? null : index + 1, column, message })

  // ── 1. Convertir cada celda según su columna ──
  const rows = {}
  for (const section of SECTIONS) {
    rows[section.key] = (data?.[section.key] ?? []).map((raw, index) => {
      const row = { index, bad: false }
      for (const column of section.columns) {
        try {
          row[column.key] = convert(column, raw?.[column.key])
        } catch (error) {
          row[column.key] = null
          row.bad = true
          fail(section.key, index, column.key, `${column.label} ${error.message}`)
        }
      }
      return row
    })
  }
  const ctx = await loadContext(db, rows)

  if (day > toBusinessDay()) fail(null, null, null, 'La fecha de corte no puede ser futura')
  if (ctx.lastClose && day <= ctx.lastClose.periodEnd.toISOString().slice(0, 10)) {
    fail(null, null, null, `El periodo contable está cerrado hasta el ${ctx.lastClose.periodEnd.toISOString().slice(0, 10)}: elige una fecha de corte posterior o reabre el cierre`)
  }

  const plan = {
    day, newAccounts: [], accountLines: [], customers: new Map(), suppliers: new Map(), invoices: [], purchases: [],
    warehouses: new Map(), products: new Map(), movements: [], banks: [], assets: [], numbering: []
  }

  // Cuenta existente que recibe movimientos, o null dejando el error anotado.
  const usableAccount = (section, index, column, code) => {
    const account = ctx.accountByCode.get(code) ?? plan.newAccounts.find((a) => a.code === code)
    if (!account) { fail(section, index, column, `La cuenta ${code} no existe en el plan de cuentas`); return null }
    if (account.allowsEntries === false) { fail(section, index, column, `La cuenta ${code} ${account.name} es de grupo: usa una de sus subcuentas`); return null }
    if (account.active === false) { fail(section, index, column, `La cuenta ${code} ${account.name} está inactiva`); return null }
    return account.code
  }
  const configured = (field, section, name) => {
    const account = ctx.accountById.get(ctx.settings[field])
    if (!account) { fail(section, null, null, `Falta configurar la cuenta de ${name} en Contabilidad → Configuración Contable`); return null }
    return usableAccount(section, null, null, account.code)
  }

  // Detalle por cuenta: lo que cada sección aporta al comprobante.
  const detail = new Map() // code -> { net, lines, sections }
  const addDetail = (section, code, net, line = {}) => {
    if (!code || !net) return
    const entry = detail.get(code) ?? { net: 0, lines: new Map(), sections: new Set() }
    entry.net = round2(entry.net + net)
    entry.sections.add(DETAIL_NAMES[section])
    const key = line.key ?? section
    const current = entry.lines.get(key) ?? { ...line, net: 0 }
    current.net = round2(current.net + net)
    entry.lines.set(key, current)
    detail.set(code, entry)
  }

  // ── 2. Cuentas contables ──
  const sheetNet = new Map()
  for (const row of rows.accounts) {
    if (row.bad) continue
    const debit = round2(row.debit ?? 0)
    const credit = round2(row.credit ?? 0)
    if (debit < 0 || credit < 0) { fail('accounts', row.index, debit < 0 ? 'debit' : 'credit', 'Un saldo negativo se escribe en positivo en la otra columna'); continue }
    if (debit > 0 && credit > 0) { fail('accounts', row.index, 'credit', 'Una cuenta tiene saldo débito o crédito, no los dos'); continue }
    if (debit === 0 && credit === 0) continue

    if (!ctx.accountByCode.has(row.code) && !plan.newAccounts.some((a) => a.code === row.code)) {
      const [type, nature] = CLASSES[row.code[0]] ?? []
      if (!/^\d+$/.test(row.code) || !type) { fail('accounts', row.index, 'code', `La cuenta ${row.code} no es de las clases 1 a 7 del PUC`); continue }
      if (!row.name) { fail('accounts', row.index, 'name', `La cuenta ${row.code} no existe en el plan de cuentas: escribe su nombre para crearla`); continue }
      if (row.code.length < 6) { fail('accounts', row.index, 'code', `La cuenta ${row.code} es de grupo: usa el código completo (6 cifras o más)`); continue }
      let parent = null
      for (let n = row.code.length - 1; n > 0 && !parent; n--) {
        const candidate = ctx.accountByCode.get(row.code.slice(0, n))
        if (candidate && candidate.allowsEntries === false) parent = candidate
      }
      plan.newAccounts.push({
        code: row.code, name: row.name, type: parent?.type ?? type, nature: parent?.nature ?? nature,
        level: (parent?.level ?? 0) + 1, parentId: parent?.id ?? null
      })
    }
    const code = usableAccount('accounts', row.index, 'code', row.code)
    if (!code) continue
    const net = round2(debit - credit)
    sheetNet.set(code, round2((sheetNet.get(code) ?? 0) + net))
    plan.accountLines.push({ code, net, nit: row.nit, thirdName: row.thirdName })
  }
  if (plan.newAccounts.length) {
    warnings.push(`Se crearán ${plan.newAccounts.length} cuenta(s) en el plan de cuentas: ${plan.newAccounts.slice(0, 8).map((a) => `${a.code} ${a.name}`).join(', ')}${plan.newAccounts.length > 8 ? '…' : ''}`)
  }

  // ── 3. Cartera y cuentas por pagar ──
  const receivableCode = rows.receivables.length ? configured('accountsReceivableAccountId', 'receivables', 'clientes') : null
  const payableCode = rows.payables.length ? configured('accountsPayableAccountId', 'payables', 'proveedores') : null

  const readDocuments = (section, onDocument, existing, people) => {
    for (const row of rows[section]) {
      if (row.bad) continue
      const balance = round2(row.balance)
      if (balance <= 0) { fail(section, row.index, 'balance', 'El saldo debe ser mayor a cero. Un anticipo o saldo a favor va en Cuentas contables'); continue }
      if (row.date > day) { fail(section, row.index, 'date', `La factura es posterior a la fecha de corte (${day})`); continue }
      if (row.dueDate && row.dueDate < row.date) { fail(section, row.index, 'dueDate', 'El vencimiento es anterior a la fecha de la factura'); continue }

      const base = nitBase(row.nit)
      const known = existing.get(base)
      if (!people.has(base)) {
        people.set(base, known
          ? { id: known.id, nit: known.nit, name: known.name }
          : { id: null, nit: row.nit, name: row.name, phone: row.phone, email: row.email, address: row.address })
        if (known?.active === false) warnings.push(`${known.name} (${known.nit}) está inactivo en tu lista; su saldo se cargará igual`)
      } else if (!people.get(base).id && normalizeText(people.get(base).name) !== normalizeText(row.name)) {
        fail(section, row.index, 'name', `El NIT ${row.nit} aparece con dos nombres: "${people.get(base).name}" y "${row.name}"`)
        continue
      }
      onDocument(row, balance, people.get(base), base)
    }
  }

  const maxByPrefix = new Map()
  readDocuments('receivables', (row, balance, person, base) => {
    const parsed = splitInvoiceNumber(row.number)
    if (!parsed) return fail('receivables', row.index, 'number', `"${row.number}" debe terminar en un número, por ejemplo FE-1520`)
    const key = `${parsed.prefix}|${parsed.number}`
    if (ctx.invoiceKeys.has(key)) return fail('receivables', row.index, 'number', `La factura ${parsed.prefix}-${parsed.number} ya existe o está repetida`)
    ctx.invoiceKeys.add(key)
    maxByPrefix.set(parsed.prefix, Math.max(maxByPrefix.get(parsed.prefix) ?? 0, parsed.number))
    plan.invoices.push({ ...parsed, original: row.number, date: row.date, dueDate: row.dueDate, balance, base, phone: row.phone, email: row.email, address: row.address })
    addDetail('receivables', receivableCode, balance, { key: `c${base}`, customer: base, description: `Saldo inicial ${person.name}` })
  }, ctx.customerByNit, plan.customers)

  readDocuments('payables', (row, balance, person, base) => {
    const key = `${base}|${normalizeText(row.number)}`
    if (ctx.purchaseKeys.has(key)) return fail('payables', row.index, 'number', `La factura ${row.number} de ${person.name} ya existe o está repetida`)
    ctx.purchaseKeys.add(key)
    plan.purchases.push({ number: row.number, date: row.date, dueDate: row.dueDate, balance, base })
    addDetail('payables', payableCode, -balance, { key: `p${base}`, supplier: base, description: `Saldo inicial ${person.name}` })
  }, ctx.supplierByNit, plan.suppliers)

  // ── 4. Inventario ──
  const inventoryCode = rows.inventory.some((r) => !r.accountCode && r.quantity > 0 && r.cost > 0)
    ? configured('inventoryAccountId', 'inventory', 'inventario') : null
  const locations = new Set()
  for (const row of rows.inventory) {
    if (row.bad) continue
    const bad = (column, message) => fail('inventory', row.index, column, message)
    const known = ctx.productBySku.get(row.sku)
    const quantity = row.quantity ?? 0
    if (quantity < 0) { bad('quantity', 'La cantidad no puede ser negativa'); continue }
    if ((row.cost ?? 0) < 0 || (row.price ?? 0) < 0) { bad(row.cost < 0 ? 'cost' : 'price', 'El valor no puede ser negativo'); continue }

    let type = 'PRODUCT'
    if (row.type) {
      type = PRODUCT_TYPES[normalizeText(row.type)]
      if (!type) { bad('type', `"${row.type}" no es un tipo válido: ${SECTION_BY_KEY.inventory.columns.find((c) => c.key === 'type').options.join(', ')}`); continue }
    }
    let allowsDecimals = null
    if (row.allowsDecimals) {
      allowsDecimals = YES_NO[normalizeText(row.allowsDecimals)]
      if (allowsDecimals === undefined) { bad('allowsDecimals', 'Escribe SI o NO'); continue }
    }

    if (known) {
      type = known.type
      if (!known.active) { bad('sku', `El producto ${known.sku} está inactivo: actívalo primero`); continue }
      if (type === 'KIT') { bad('sku', `${known.sku} es un kit: carga las existencias de sus componentes`); continue }
      if (quantity > 0 && (known.stock !== 0 || known._count.movements > 0)) {
        bad('sku', `El producto ${known.sku} ya tiene movimientos en Bi360: ajústalo por conteo en Inventario → Existencias`); continue
      }
      if (quantity > 0 && hasFraction(quantity) && !known.allowsDecimals && type !== 'SERVICE') {
        bad('quantity', `El producto ${known.sku} solo admite cantidades enteras: activa "Permite decimales" en su ficha`); continue
      }
    } else if (!row.name) { bad('name', `El producto ${row.sku} es nuevo: escribe su nombre`); continue }
    if (type === 'SERVICE' && quantity > 0) { bad('quantity', 'Un servicio no lleva existencias'); continue }
    if (!known && allowsDecimals === false && hasFraction(quantity)) { bad('quantity', 'Tiene decimales, pero en "Permite decimales" dice NO'); continue }

    const product = plan.products.get(row.sku) ?? {
      sku: row.sku, id: known?.id ?? null, before: known ? { cost: known.cost, tracksBatches: known.tracksBatches } : null,
      name: known?.name ?? row.name, type, unit: row.unit, category: row.category, price: row.price, cost: row.cost,
      allowsDecimals: Boolean(allowsDecimals), tracksBatches: false, stock: 0, batches: new Map()
    }
    if (!known && product.stock > 0 && normalizeText(product.name) !== normalizeText(row.name)) {
      bad('name', `El SKU ${row.sku} aparece con dos nombres: "${product.name}" y "${row.name}"`); continue
    }
    if (row.cost !== null && product.cost !== null && Number(product.cost) !== row.cost) {
      bad('cost', `El producto ${row.sku} aparece con dos costos distintos (${formatMoney(product.cost)} y ${formatMoney(row.cost)}): usa el costo promedio`); continue
    }
    product.cost ??= row.cost
    product.price ??= row.price
    if (!known && (hasFraction(quantity) || allowsDecimals)) product.allowsDecimals = true
    plan.products.set(row.sku, product)

    if (quantity === 0) continue
    if (row.cost === null && product.cost === null && !known?.cost) warnings.push(`El producto ${row.sku} tiene existencias sin costo: su inventario valdrá $0`)

    const warehouseKey = row.warehouse ? normalizeText(row.warehouse) : ''
    const warehouse = row.warehouse ? ctx.warehouseByName.get(warehouseKey) : ctx.defaultWarehouse
    if (warehouse?.active === false) { bad('warehouse', `La bodega ${warehouse.name} está inactiva`); continue }
    if (!warehouse && row.warehouse && !plan.warehouses.has(warehouseKey)) plan.warehouses.set(warehouseKey, row.warehouse)

    const location = `${row.sku}|${warehouse?.id ?? warehouseKey}|${normalizeText(row.batch)}`
    if (locations.has(location)) { bad('sku', `El producto ${row.sku} está repetido en la misma bodega y lote`); continue }
    locations.add(location)

    if (row.batch) {
      product.tracksBatches = true
      const batch = product.batches.get(row.batch) ?? { number: row.batch, expiryDate: row.expiryDate, quantity: 0 }
      if ((batch.expiryDate ?? null) !== (row.expiryDate ?? null)) { bad('expiryDate', `El lote ${row.batch} aparece con dos vencimientos`); continue }
      batch.quantity = round2(batch.quantity + quantity)
      product.batches.set(row.batch, batch)
    } else if (row.expiryDate) { bad('batch', 'Para guardar el vencimiento escribe el número de lote'); continue }

    product.stock = round2(product.stock + quantity)
    plan.movements.push({ sku: row.sku, quantity, warehouseId: warehouse?.id ?? null, warehouseKey, batch: row.batch })

    const unitCost = Number(row.cost ?? product.cost ?? known?.cost ?? 0)
    const value = round2(quantity * unitCost)
    if (value > MAX_MONEY) { bad('cost', 'El valor del inventario es demasiado grande'); continue }
    const code = row.accountCode ? usableAccount('inventory', row.index, 'accountCode', row.accountCode) : inventoryCode
    addDetail('inventory', code, value, { key: 'inventory', description: 'Saldo inicial de inventario' })
  }
  const costChanges = [...plan.products.values()].filter((p) => p.id && p.cost !== null && Number(p.before.cost ?? 0) !== p.cost)
  if (costChanges.length) {
    warnings.push(`Se cambiará el costo de ${costChanges.length} producto(s) que ya existen: ${costChanges.slice(0, 5).map((p) => `${p.sku} de ${formatMoney(p.before.cost ?? 0)} a ${formatMoney(p.cost)}`).join(', ')}${costChanges.length > 5 ? '…' : ''}`)
  }
  const autoDecimals = rows.inventory.filter((r) => !r.bad && !r.allowsDecimals && !ctx.productBySku.has(r.sku) && hasFraction(r.quantity ?? 0)).length
  if (autoDecimals) warnings.push(`${autoDecimals} producto(s) nuevos tienen cantidades con decimales: quedarán marcados como "Permite decimales"`)
  if (plan.warehouses.size) warnings.push(`Se crearán ${plan.warehouses.size} bodega(s): ${[...plan.warehouses.values()].join(', ')}`)

  // ── 5. Bancos ──
  const bankCode = rows.banks.some((r) => !r.accountCode) ? configured('bankAccountId', 'banks', 'bancos') : null
  const seenBanks = new Set()
  for (const row of rows.banks) {
    if (row.bad) continue
    const accountType = BANK_TYPES[normalizeText(row.accountType)]
    if (!accountType) { fail('banks', row.index, 'accountType', 'Escribe Ahorros o Corriente'); continue }
    if (seenBanks.has(row.accountNumber)) { fail('banks', row.index, 'accountNumber', `La cuenta ${row.accountNumber} está repetida`); continue }
    seenBanks.add(row.accountNumber)
    const known = ctx.bankByNumber.get(row.accountNumber)
    const knownCode = known?.accountId ? ctx.accountById.get(known.accountId)?.code : null
    if (knownCode && row.accountCode && knownCode !== row.accountCode) { fail('banks', row.index, 'accountCode', `Esta cuenta bancaria ya está asociada a la cuenta contable ${knownCode}`); continue }
    const code = row.accountCode || knownCode
      ? usableAccount('banks', row.index, 'accountCode', row.accountCode ?? knownCode) : bankCode
    if (!code) continue
    plan.banks.push({ id: known?.id ?? null, bankName: row.bankName, accountNumber: row.accountNumber, accountType, code })
    addDetail('banks', code, round2(row.balance), { key: `b${row.accountNumber}`, description: `Saldo inicial ${row.bankName} ${row.accountNumber}` })
  }

  // ── 6. Activos fijos ──
  const accumulatedCode = rows.assets.some((r) => r.accumulated > 0)
    ? configured('accumulatedDepreciationAccountId', 'assets', 'depreciación acumulada') : null
  for (const row of rows.assets) {
    if (row.bad) continue
    const cost = round2(row.cost)
    const accumulated = round2(row.accumulated ?? 0)
    if (ctx.assetCodes.has(row.code)) { fail('assets', row.index, 'code', `El activo ${row.code} ya existe o está repetido`); continue }
    ctx.assetCodes.add(row.code)
    if (cost <= 0) { fail('assets', row.index, 'cost', 'El costo debe ser mayor a cero'); continue }
    if (accumulated < 0 || accumulated > cost) { fail('assets', row.index, 'accumulated', 'La depreciación acumulada debe estar entre cero y el costo'); continue }
    if (row.lifeMonths < 1) { fail('assets', row.index, 'lifeMonths', 'La vida útil debe ser de al menos 1 mes'); continue }
    if (row.purchaseDate > day) { fail('assets', row.index, 'purchaseDate', 'La compra es posterior a la fecha de corte'); continue }
    const code = usableAccount('assets', row.index, 'accountCode', row.accountCode)
    if (!code) continue
    plan.assets.push({ code: row.code, name: row.name, accountCode: code, purchaseDate: row.purchaseDate, cost, accumulated, lifeMonths: row.lifeMonths })
    addDetail('assets', code, cost, { key: 'assets', description: 'Saldo inicial de activos fijos' })
    addDetail('assets', accumulatedCode, -accumulated, { key: 'accumulated', description: 'Depreciación acumulada inicial' })
  }

  // ── 7. Consecutivos ──
  const currentByPrefix = new Map([...ctx.resolutionByPrefix].map(([prefix, r]) => [prefix, r.currentNumber]))
  const seenPrefixes = new Set()
  for (const row of rows.numbering) {
    if (row.bad) continue
    const prefix = row.prefix.toUpperCase()
    const bad = (column, message) => fail('numbering', row.index, column, message)
    if (prefix.length > 10) { bad('prefix', 'El prefijo tiene máximo 10 caracteres'); continue }
    if (seenPrefixes.has(prefix)) { bad('prefix', `El prefijo ${prefix} está repetido`); continue }
    seenPrefixes.add(prefix)
    const known = ctx.resolutionByPrefix.get(prefix)
    const from = row.fromNumber ?? known?.fromNumber
    const to = row.toNumber ?? known?.toNumber
    if (from === undefined || to === undefined) { bad(from === undefined ? 'fromNumber' : 'toNumber', `El prefijo ${prefix} es nuevo: escribe el rango autorizado (desde y hasta)`); continue }
    if (to < from) { bad('toNumber', 'El rango autorizado está al revés'); continue }
    if (row.lastNumber > to) { bad('lastNumber', `El último número usado supera el rango autorizado (${to})`); continue }
    if (known && row.lastNumber < known.currentNumber) { bad('lastNumber', `En Bi360 el prefijo ${prefix} ya va en el número ${known.currentNumber}`); continue }
    // Con rango desde 1001 y sin facturas aún, la primera debe ser la 1001.
    const current = Math.max(row.lastNumber, from - 1)
    currentByPrefix.set(prefix, current)
    plan.numbering.push({ id: known?.id ?? null, prefix, currentNumber: current, fromNumber: from, toNumber: to,
      before: known ? { currentNumber: known.currentNumber, fromNumber: known.fromNumber, toNumber: known.toNumber } : null })
    if (known) warnings.push(`El prefijo ${prefix} pasará del número ${known.currentNumber} al ${current}: la próxima factura será ${prefix}-${current + 1}`)
  }
  for (const [prefix, max] of maxByPrefix) {
    if (currentByPrefix.has(prefix) && currentByPrefix.get(prefix) < max) {
      fail('numbering', null, null, `Cargas la factura ${prefix}-${max} como saldo por cobrar, pero el consecutivo de ${prefix} va en ${currentByPrefix.get(prefix)}: en Consecutivos pon ${max} o más para no repetir números`)
    }
  }

  // ── 8. Cruce de cuentas y cuadre ──
  for (const [code, entry] of detail) {
    if (!sheetNet.has(code)) continue
    const difference = round2(sheetNet.get(code) - entry.net)
    if (difference !== 0) {
      const name = ctx.accountByCode.get(code)?.name ?? plan.newAccounts.find((a) => a.code === code)?.name
      fail('accounts', null, null, `La cuenta ${code} ${name} tiene ${formatMoney(sheetNet.get(code))} en Cuentas contables, pero el detalle de ${[...entry.sections].join(' y ')} suma ${formatMoney(entry.net)}: diferencia ${formatMoney(difference)}`)
    }
  }
  for (const [field, section, what] of [
    ['accountsReceivableAccountId', 'receivables', 'no podrás cobrarla factura por factura'],
    ['accountsPayableAccountId', 'payables', 'no podrás pagarla factura por factura'],
    ['inventoryAccountId', 'inventory', 'los productos quedarán sin existencias']
  ]) {
    const account = ctx.accountById.get(ctx.settings[field])
    if (account && sheetNet.get(account.code) && !detail.has(account.code)) {
      warnings.push(`La cuenta ${account.code} ${account.name} tiene saldo, pero la sección ${DETAIL_NAMES[section]} no lo detalla: ${what}`)
    }
  }

  const lines = plan.accountLines.filter((l) => !detail.has(l.code)).map((l) => ({ ...l, description: 'Saldo inicial' }))
  for (const [code, entry] of detail) for (const line of entry.lines.values()) if (line.net) lines.push({ code, ...line })
  plan.lines = lines

  const debit = round2(lines.reduce((s, l) => s + Math.max(l.net, 0), 0))
  const credit = round2(lines.reduce((s, l) => s + Math.max(-l.net, 0), 0))
  const difference = round2(debit - credit)
  if (difference !== 0) {
    fail(null, null, null, `Los saldos no cuadran: débitos ${formatMoney(debit)}, créditos ${formatMoney(credit)}, diferencia ${formatMoney(Math.abs(difference))}`)
  }
  if (SECTIONS.every((s) => rows[s.key].length === 0) || (!lines.length && !plan.products.size && !plan.numbering.length && !errors.length)) {
    fail(null, null, null, 'No hay ningún saldo para cargar')
  }
  if (debit > MAX_MONEY) fail(null, null, null, 'El total supera el valor máximo permitido')

  // ── 9. Advertencias generales ──
  if (day.endsWith('-12-31') && lines.some((l) => /^[4-7]/.test(l.code))) {
    warnings.push('Hay saldos en cuentas de ingresos, costos o gastos con corte a 31 de diciembre: lo usual es llevarlos ya cerrados contra la utilidad del ejercicio')
  }
  if (ctx.posted > 0) warnings.push('Ya hay una carga de saldos iniciales confirmada: esta se sumará a la anterior')
  if (lines.length) {
    const previous = await db.journalEntry.count({ where: { status: 'POSTED', source: { not: 'OPENING' }, date: { lte: new Date(`${day}T23:59:59.999Z`) } } })
    if (previous > 0) warnings.push(`Ya hay ${previous} comprobante(s) con fecha hasta el ${day}: revisa que esos movimientos no estén incluidos también en los saldos`)
  }

  const sum = (list, f) => round2(list.reduce((s, x) => s + f(x), 0))
  const summary = {
    debit, credit, difference,
    accounts: plan.accountLines.length,
    receivables: { count: plan.invoices.length, total: sum(plan.invoices, (i) => i.balance), people: plan.customers.size },
    payables: { count: plan.purchases.length, total: sum(plan.purchases, (i) => i.balance), people: plan.suppliers.size },
    inventory: { count: plan.products.size, total: sum([...detail.values()].flatMap((d) => [...d.lines]).filter(([k]) => k === 'inventory'), ([, l]) => l.net) },
    banks: { count: plan.banks.length, total: sum(rows.banks.filter((r) => !r.bad), (r) => r.balance) },
    assets: { count: plan.assets.length, total: sum(plan.assets, (a) => a.cost - a.accumulated) },
    numbering: plan.numbering.length
  }
  return { plan, ctx, errors, warnings, summary }
}

