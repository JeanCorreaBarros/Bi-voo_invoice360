import { toBusinessDay, toEntryDate } from '../../lib/dates.js'
import { getOrCreateDefaultWarehouse } from '../warehouses/warehouse.service.js'
import { assertPeriodOpen, createJournalEntryInTx } from '../accounting/journalEntry.service.js'
import { SECTIONS, MAX_ROWS, emptyData } from './sections.js'
import { isBlank, nitBase } from './values.js'
import { buildPlan } from './validate.js'

// Una carga puede traer miles de filas: más tiempo que los 5 s por defecto.
const TX_OPTIONS = { maxWait: 15000, timeout: 180000 }

const LIST_FIELDS = {
  id: true, status: true, cutoffDate: true, fileName: true, summary: true, createdByName: true, createdAt: true,
  updatedAt: true, postedAt: true, postedByName: true, undoneAt: true, undoneByName: true
}

// Una sola confirmación o anulación de saldos a la vez por empresa.
const lockModule = (tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(360360)`

async function userName(db, userId) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { name: true } })
  return user?.name ?? null
}

// Deja solo las secciones y columnas conocidas, sin filas vacías.
function cleanData(data) {
  const clean = emptyData()
  for (const section of SECTIONS) {
    const rows = Array.isArray(data?.[section.key]) ? data[section.key] : []
    if (rows.length > MAX_ROWS) throw new Error(`"${section.title}" tiene más de ${MAX_ROWS} filas`)
    for (const raw of rows) {
      const row = {}
      for (const { key } of section.columns) {
        const value = raw?.[key]
        if (isBlank(value) || !['string', 'number'].includes(typeof value)) continue
        row[key] = typeof value === 'string' ? value.trim().slice(0, 500) : value
      }
      if (Object.keys(row).length > 0) clean[section.key].push(row)
    }
  }
  return clean
}

export async function listOpeningBalances(db) {
  return db.openingBalance.findMany({ select: LIST_FIELDS, orderBy: { id: 'desc' } })
}

async function findDraft(db, id) {
  const record = await db.openingBalance.findUnique({ where: { id: Number(id) } })
  if (!record) throw new Error('Carga de saldos no encontrada')
  if (record.status !== 'DRAFT') throw new Error('Esta carga ya no es un borrador')
  return record
}

export async function getOpeningBalance(db, id) {
  const record = await db.openingBalance.findUnique({ where: { id: Number(id) }, select: { ...LIST_FIELDS, data: true } })
  if (!record) throw new Error('Carga de saldos no encontrada')
  return record
}

export async function createDraft(db, { cutoffDate, data, fileName }, userId) {
  const created = await db.openingBalance.create({
    data: {
      cutoffDate: toEntryDate(cutoffDate),
      data: cleanData(data),
      fileName: fileName?.slice(0, 200) || null,
      createdById: userId,
      createdByName: await userName(db, userId)
    }
  })
  return getOpeningBalance(db, created.id)
}

export async function updateDraft(db, id, { cutoffDate, data, fileName }) {
  await findDraft(db, id)
  // Condicionado al estado: si alguien confirmó mientras tanto, no se pisa.
  const { count } = await db.openingBalance.updateMany({
    where: { id: Number(id), status: 'DRAFT' },
    data: {
      ...(cutoffDate ? { cutoffDate: toEntryDate(cutoffDate) } : {}),
      ...(data ? { data: cleanData(data) } : {}),
      ...(fileName ? { fileName: String(fileName).slice(0, 200) } : {})
    }
  })
  if (count === 0) throw new Error('Esta carga ya no es un borrador')
  return getOpeningBalance(db, id)
}

export async function deleteDraft(db, id) {
  const record = await findDraft(db, id)
  await db.openingBalance.deleteMany({ where: { id: record.id, status: 'DRAFT' } })
  return record
}

export async function duplicateAsDraft(db, id, userId) {
  const record = await getOpeningBalance(db, id)
  return createDraft(db, { cutoffDate: toBusinessDay(record.cutoffDate), data: record.data, fileName: record.fileName }, userId)
}

export async function reviewDraft(db, id) {
  const record = await findDraft(db, id)
  const { errors, warnings, summary } = await buildPlan(db, record)
  return { errors: errors.slice(0, 500), errorCount: errors.length, warnings, summary }
}

const chunk = (list, size = 1000) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

async function insertAll(model, rows, select) {
  const out = []
  for (const part of chunk(rows)) out.push(...(await model.createManyAndReturn({ data: part, select })))
  return out
}

// ===================================================
// CONFIRMAR: crea todo en una sola transacción
// ===================================================
export async function postOpeningBalance(db, id, { acceptedWarnings = [] }, userId) {
  return db.$transaction(async (tx) => {
    await lockModule(tx)
    const record = await findDraft(tx, id)
    const { plan, ctx, errors, warnings, summary } = await buildPlan(tx, record)

    if (errors.length > 0) throw new Error(`Hay ${errors.length} error(es) por corregir. ${errors[0].message}`)
    if (warnings.some((w) => !acceptedWarnings.includes(w))) {
      throw new Error('Hay advertencias nuevas por revisar: vuelve a revisar los saldos antes de confirmar')
    }

    const openingBalanceId = record.id
    const date = toEntryDate(plan.day)
    const changes = {
      accounts: [], customers: [], suppliers: [], warehouses: [], products: [], productUpdates: [], batches: [],
      movements: [], banks: [], bankUpdates: [], assets: [], resolutions: [], resolutionUpdates: []
    }

    // Cuentas nuevas
    const accountIds = new Map([...ctx.accountByCode].map(([code, a]) => [code, a.id]))
    for (const account of plan.newAccounts) {
      const created = await tx.account.create({ data: account })
      accountIds.set(created.code, created.id)
      changes.accounts.push(created.id)
    }

    // Clientes y proveedores
    for (const [people, model, key] of [[plan.customers, tx.customer, 'customers'], [plan.suppliers, tx.supplier, 'suppliers']]) {
      const missing = [...people.values()].filter((p) => !p.id)
      const created = await insertAll(model, missing.map((p) => ({
        name: p.name, nit: p.nit, phone: p.phone, email: p.email, address: p.address
      })), { id: true, nit: true })
      const idByNit = new Map(created.map((c) => [c.nit, c.id]))
      for (const p of missing) p.id = idByNit.get(p.nit)
      changes[key] = created.map((c) => c.id)
    }

    // Cartera: facturas del programa anterior, con una línea descriptiva y sin
    // producto (no mueven inventario ni cuentan como ventas).
    const invoices = await insertAll(tx.invoice, plan.invoices.map((i) => {
      const person = plan.customers.get(i.base)
      return {
        openingBalanceId, userId, status: 'PENDING', dianStatus: 'NOT_SENT',
        orderPrefix: i.prefix, orderId: i.number,
        orderReceiverName: person.name.slice(0, 250), orderReceiverNit: person.nit,
        orderReceiverAddress: i.address ?? '', orderReceiverPhone: (i.phone ?? '').slice(0, 50), orderReceiverEmail: (i.email ?? '').slice(0, 250),
        orderDate: toEntryDate(i.date), dueDate: i.dueDate ? toEntryDate(i.dueDate) : null,
        orderSubtotalBeforeTax: i.balance, orderTotalBeforeTax: i.balance, orderTotalTax: 0,
        orderTotalAfterTax: i.balance, orderTotalAmountDue: i.balance, orderAmountPaid: 0,
        note: `Saldo inicial al ${plan.day}. Factura ${i.original} del programa anterior.`
      }
    }), { id: true, orderPrefix: true, orderTotalAfterTax: true })
    for (const part of chunk(invoices)) {
      await tx.invoiceDetail.createMany({
        data: part.map((i) => ({
          invoiceId: i.id, orderPrefix: i.orderPrefix, itemName: 'Saldo inicial del programa anterior',
          orderItemQuantity: 1, orderItemPrice: i.orderTotalAfterTax, orderItemIva: 0, orderItemDesc: 0, orderItemFinalAmount: i.orderTotalAfterTax
        }))
      })
    }

    // Cuentas por pagar
    for (const part of chunk(plan.purchases)) {
      await tx.purchase.createMany({
        data: part.map((p) => {
          const person = plan.suppliers.get(p.base)
          return {
            openingBalanceId, status: 'ACTIVE', supplierName: person.name, supplierNit: person.nit, invoiceNumber: p.number,
            date: toEntryDate(p.date), dueDate: p.dueDate ? toEntryDate(p.dueDate) : null, subtotal: p.balance, tax: 0, total: p.balance
          }
        })
      })
    }

    // Bodegas, productos, lotes y existencias
    const warehouseIds = new Map()
    if (plan.movements.some((m) => !m.warehouseId && !m.warehouseKey)) {
      const before = ctx.defaultWarehouse
      const warehouse = await getOrCreateDefaultWarehouse(tx)
      if (!before) changes.warehouses.push(warehouse.id)
      warehouseIds.set('', warehouse.id)
    }
    for (const [key, name] of plan.warehouses) {
      const created = await tx.warehouse.create({ data: { name } })
      warehouseIds.set(key, created.id)
      changes.warehouses.push(created.id)
    }

    const products = [...plan.products.values()]
    const createdProducts = await insertAll(tx.product, products.filter((p) => !p.id).map((p) => ({
      sku: p.sku, name: p.name, type: p.type, unit: p.unit ?? 'UND', category: p.category, price: p.price ?? 0, cost: p.cost ?? 0,
      stock: p.stock, allowsDecimals: p.allowsDecimals, tracksBatches: p.tracksBatches
    })), { id: true, sku: true })
    const productIds = new Map(createdProducts.map((p) => [p.sku, p.id]))
    changes.products = createdProducts.map((p) => p.id)
    for (const p of products.filter((x) => x.id)) {
      productIds.set(p.sku, p.id)
      const after = {
        ...(p.cost !== null && p.cost !== Number(p.before.cost ?? 0) ? { cost: p.cost } : {}),
        ...(p.tracksBatches && !p.before.tracksBatches ? { tracksBatches: true } : {})
      }
      if (p.stock > 0 || Object.keys(after).length > 0) {
        await tx.product.update({ where: { id: p.id }, data: { ...after, stock: { increment: p.stock } } })
        changes.productUpdates.push({ id: p.id, stock: p.stock, before: p.before, after })
      }
    }

    const batches = await insertAll(tx.productBatch, products.flatMap((p) => [...p.batches.values()].map((b) => ({
      productId: productIds.get(p.sku), batchNumber: b.number, initialQuantity: b.quantity, quantity: b.quantity,
      expiryDate: b.expiryDate ? new Date(b.expiryDate) : null
    }))), { id: true, productId: true, batchNumber: true })
    const batchIds = new Map(batches.map((b) => [`${b.productId}|${b.batchNumber}`, b.id]))
    changes.batches = batches.map((b) => b.id)

    const movements = await insertAll(tx.inventoryMovement, plan.movements.map((m) => ({
      productId: productIds.get(m.sku), type: 'IN', quantity: m.quantity, reference: 'OPENING_BALANCE', referenceId: openingBalanceId,
      reason: `Saldo inicial al ${plan.day}`, warehouseId: m.warehouseId ?? warehouseIds.get(m.warehouseKey),
      batchId: m.batch ? batchIds.get(`${productIds.get(m.sku)}|${m.batch}`) : null, userId, createdAt: date
    })), { id: true })
    changes.movements = movements.map((m) => m.id)

    // Bancos
    for (const bank of plan.banks) {
      const accountId = accountIds.get(bank.code)
      if (!bank.id) {
        const created = await tx.bankAccount.create({
          data: { bankName: bank.bankName, accountNumber: bank.accountNumber, accountType: bank.accountType, accountId }
        })
        changes.banks.push(created.id)
      } else {
        const { count } = await tx.bankAccount.updateMany({ where: { id: bank.id, accountId: null }, data: { accountId } })
        if (count > 0) changes.bankUpdates.push({ id: bank.id, accountId })
      }
    }

    // Activos fijos
    const assets = await insertAll(tx.fixedAsset, plan.assets.map((a) => ({
      code: a.code, name: a.name, accountId: accountIds.get(a.accountCode), purchaseDate: toEntryDate(a.purchaseDate), purchaseCost: a.cost,
      usefulLifeMonths: a.lifeMonths, accumulatedDepreciation: a.accumulated
    })), { id: true, accumulatedDepreciation: true })
    changes.assets = assets.map((a) => ({ id: a.id, accumulated: Number(a.accumulatedDepreciation) }))

    // Consecutivos
    for (const { id: resolutionId, prefix, before, ...values } of plan.numbering) {
      if (resolutionId) {
        await tx.resolution.update({ where: { id: resolutionId }, data: values })
        changes.resolutionUpdates.push({ id: resolutionId, before, after: values })
      } else {
        const created = await tx.resolution.create({ data: { prefix, ...values } })
        changes.resolutions.push({ id: created.id, currentNumber: values.currentNumber })
      }
    }

    // Comprobante de apertura
    let journalEntryId = null
    if (plan.lines.length > 0) {
      const entry = await createJournalEntryInTx(tx, {
        type: 'DIARIO', date: plan.day, description: `Saldos iniciales al ${plan.day}`, source: 'OPENING', sourceId: String(openingBalanceId),
        createdBy: userId,
        lines: plan.lines.map((l) => {
          const customer = l.customer ? plan.customers.get(l.customer) : null
          const supplier = l.supplier ? plan.suppliers.get(l.supplier) : null
          return {
            accountId: accountIds.get(l.code), debit: Math.max(l.net, 0), credit: Math.max(-l.net, 0), description: l.description,
            customerId: customer?.id, supplierId: supplier?.id, otherThirdPartyName: l.thirdName, otherThirdPartyNit: l.nit
          }
        })
      })
      journalEntryId = entry.id
    }

    return tx.openingBalance.update({
      where: { id: record.id },
      data: { status: 'POSTED', postedAt: new Date(), postedByName: await userName(tx, userId), summary, changes, journalEntryId },
      select: LIST_FIELDS
    })
  }, TX_OPTIONS)
}

// ===================================================
// DESHACER: deja la empresa como estaba antes de la carga
// ===================================================
export async function undoOpeningBalance(db, id, userId) {
  return db.$transaction(async (tx) => {
    await lockModule(tx)
    const record = await tx.openingBalance.findUnique({ where: { id: Number(id) } })
    if (!record) throw new Error('Carga de saldos no encontrada')
    if (record.status !== 'POSTED') throw new Error('Solo se puede deshacer una carga confirmada')

    const c = record.changes
    const own = { openingBalanceId: record.id }
    // Bloquea la cartera de la carga: un pago simultáneo espera a que termine.
    await tx.$queryRaw`SELECT id FROM invoices WHERE "openingBalanceId" = ${record.id} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE "openingBalanceId" = ${record.id} FOR UPDATE`

    // ── Lo que ya se usó impide deshacer ──
    const reasons = []
    const [payments, creditNotes, debitNotes, purchasePayments] = await Promise.all([
      tx.payment.count({ where: { invoice: own } }),
      tx.creditNote.count({ where: { invoice: own } }),
      tx.debitNote.count({ where: { invoice: own } }),
      tx.purchasePayment.count({ where: { purchase: own, voidedAt: null } })
    ])
    if (payments) reasons.push(`${payments} pago(s) de clientes sobre las facturas cargadas`)
    if (creditNotes + debitNotes) reasons.push(`${creditNotes + debitNotes} nota(s) sobre las facturas cargadas`)
    if (purchasePayments) reasons.push(`${purchasePayments} pago(s) a proveedores sobre las facturas cargadas`)

    const touched = [...c.products, ...c.productUpdates.filter((p) => p.stock > 0).map((p) => p.id)]
    const mine = new Set(c.movements)
    const moved = (await tx.inventoryMovement.findMany({
      where: { productId: { in: touched } }, select: { id: true, product: { select: { sku: true } } }
    })).filter((m) => !mine.has(m.id))
    const used = await tx.product.findMany({
      where: {
        id: { in: c.products },
        OR: [
          { invoicesDetails: { some: {} } }, { purchaseDetails: { some: {} } }, { creditNoteDetails: { some: {} } },
          { debitNoteDetails: { some: {} } }, { supportDocumentDetails: { some: {} } }, { components: { some: {} } },
          { partOfKits: { some: {} } }, { variants: { some: {} } }, { stockTransfers: { some: {} } }, { priceHistory: { some: {} } }
        ]
      },
      select: { sku: true }
    })
    const skus = [...new Set([...moved.map((m) => m.product.sku), ...used.map((p) => p.sku)])]
    if (skus.length) reasons.push(`${skus.length} producto(s) con movimientos posteriores (${skus.slice(0, 5).join(', ')}${skus.length > 5 ? '…' : ''})`)

    const assets = await tx.fixedAsset.findMany({ where: { id: { in: c.assets.map((a) => a.id) } } })
    const loaded = new Map(c.assets.map((a) => [a.id, a.accumulated]))
    const depreciated = assets.filter((a) => a.lastDepreciatedAt || Number(a.accumulatedDepreciation) !== loaded.get(a.id))
    if (depreciated.length) reasons.push(`${depreciated.length} activo(s) fijo(s) ya depreciados`)

    if (reasons.length) throw new Error(`No se puede deshacer porque ya hay: ${reasons.join('; ')}`)

    const entry = record.journalEntryId ? await tx.journalEntry.findUnique({ where: { id: record.journalEntryId } }) : null
    if (entry) await assertPeriodOpen(tx, entry.date)

    // ── Documentos, existencias y comprobante ──
    await tx.invoiceDetail.deleteMany({ where: { invoice: own } })
    await tx.invoice.deleteMany({ where: own })
    await tx.purchasePayment.deleteMany({ where: { purchase: own } }) // solo quedan los anulados
    await tx.purchase.deleteMany({ where: own })
    await tx.inventoryMovement.deleteMany({ where: { id: { in: c.movements } } })
    await tx.productBatch.deleteMany({ where: { id: { in: c.batches } } })
    await tx.product.deleteMany({ where: { id: { in: c.products } } })
    for (const p of c.productUpdates) {
      const current = await tx.product.findUnique({ where: { id: p.id } })
      if (!current) continue
      await tx.product.update({
        where: { id: p.id },
        data: {
          stock: { decrement: p.stock },
          // Si alguien cambió el costo después de la carga, se respeta.
          ...(p.after.cost !== undefined && current.cost === p.after.cost ? { cost: p.before.cost } : {}),
          ...(p.after.tracksBatches ? { tracksBatches: p.before.tracksBatches } : {})
        }
      })
    }
    await tx.fixedAsset.deleteMany({ where: { id: { in: c.assets.map((a) => a.id) } } })
    if (entry) {
      await tx.journalEntryLine.deleteMany({ where: { journalEntryId: entry.id } })
      await tx.journalEntry.delete({ where: { id: entry.id } })
    }

    // ── Catálogos creados: se retiran salvo que ya se estén usando ──
    const kept = []
    for (const r of c.resolutionUpdates) {
      const current = await tx.resolution.findUnique({ where: { id: r.id } })
      if (current && current.currentNumber === r.after.currentNumber) await tx.resolution.update({ where: { id: r.id }, data: r.before })
      else kept.push(`consecutivo ${current?.prefix ?? ''}`)
    }
    for (const r of c.resolutions) {
      const { count } = await tx.resolution.deleteMany({ where: { id: r.id, currentNumber: r.currentNumber, posSettings: { none: {} } } })
      if (!count) kept.push('un consecutivo')
    }

    for (const b of c.bankUpdates) await tx.bankAccount.updateMany({ where: b, data: { accountId: null } })
    const banks = await tx.bankAccount.deleteMany({ where: { id: { in: c.banks }, reconciliations: { none: {} } } })
    if (banks.count < c.banks.length) kept.push(`${c.banks.length - banks.count} cuenta(s) bancaria(s)`)

    const warehouses = await tx.warehouse.deleteMany({
      where: { id: { in: c.warehouses }, movements: { none: {} }, transfersFrom: { none: {} }, transfersTo: { none: {} }, posSettings: { none: {} } }
    })
    if (warehouses.count < c.warehouses.length) kept.push(`${c.warehouses.length - warehouses.count} bodega(s)`)

    // Facturas y compras guardan el NIT como texto, sin relación con la ficha.
    const usedBy = (nits) => new Set(nits.map((r) => nitBase(Object.values(r)[0])))
    if (c.customers.length) {
      const inUse = usedBy([
        ...(await tx.invoice.findMany({ select: { orderReceiverNit: true }, distinct: ['orderReceiverNit'] })),
        ...(await tx.recurringInvoiceTemplate.findMany({ select: { orderReceiverNit: true }, distinct: ['orderReceiverNit'] })),
        ...(await tx.scheduledInvoice.findMany({ select: { orderReceiverNit: true }, distinct: ['orderReceiverNit'] }))
      ])
      const list = await tx.customer.findMany({ where: { id: { in: c.customers }, journalEntryLines: { none: {} } } })
      const { count } = await tx.customer.deleteMany({ where: { id: { in: list.filter((x) => !inUse.has(nitBase(x.nit))).map((x) => x.id) } } })
      if (count < c.customers.length) kept.push(`${c.customers.length - count} cliente(s)`)
    }
    if (c.suppliers.length) {
      const inUse = usedBy([
        ...(await tx.purchase.findMany({ select: { supplierNit: true }, distinct: ['supplierNit'] })),
        ...(await tx.supportDocument.findMany({ select: { supplierNit: true }, distinct: ['supplierNit'] }))
      ])
      const list = await tx.supplier.findMany({ where: { id: { in: c.suppliers }, journalEntryLines: { none: {} } } })
      const { count } = await tx.supplier.deleteMany({ where: { id: { in: list.filter((x) => !inUse.has(nitBase(x.nit))).map((x) => x.id) } } })
      if (count < c.suppliers.length) kept.push(`${c.suppliers.length - count} proveedor(es)`)
    }

    if (c.accounts.length) {
      const [settings, bankRefs, assetRefs, taxRefs] = await Promise.all([
        tx.accountingSettings.findFirst(),
        tx.bankAccount.findMany({ select: { accountId: true } }),
        tx.fixedAsset.findMany({ select: { accountId: true } }),
        tx.taxRate.findMany({ select: { accountId: true } })
      ])
      const referenced = new Set([...Object.values(settings ?? {}), ...[...bankRefs, ...assetRefs, ...taxRefs].map((r) => r.accountId)])
      const { count } = await tx.account.deleteMany({
        where: { id: { in: c.accounts.filter((a) => !referenced.has(a)) }, lines: { none: {} }, budgets: { none: {} }, children: { none: {} } }
      })
      if (count < c.accounts.length) kept.push(`${c.accounts.length - count} cuenta(s) contable(s)`)
    }

    const updated = await tx.openingBalance.update({
      where: { id: record.id },
      data: { status: 'UNDONE', undoneAt: new Date(), undoneByName: await userName(tx, userId), journalEntryId: null },
      select: LIST_FIELDS
    })
    return { record: updated, kept }
  }, TX_OPTIONS)
}

export async function templateContext(db) {
  const [accounts, warehouses] = await Promise.all([
    db.account.findMany({ where: { active: true, allowsEntries: true }, orderBy: { code: 'asc' }, select: { code: true, name: true } }),
    db.warehouse.findMany({ where: { active: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }], select: { name: true } })
  ])
  return { accounts, warehouses }
}

// Cuentas de más de 6 cifras que la empresa ya usa: al importar no se unen.
export async function accountCodes(db) {
  return new Set((await db.account.findMany({ where: { allowsEntries: true, active: true }, select: { code: true } })).map((a) => a.code))
}
