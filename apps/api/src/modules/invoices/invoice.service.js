import { causeInvoiceSale } from '../../lib/accountingHooks.js'
import { consumeStock, reverseInvoiceStock } from '../../lib/stockConsumption.js'
import { parseQuantity } from '../../lib/quantity.js'
import { taxPercentOf } from '../../lib/tax.js'
import { resolutionText } from '../resolution/resolution.service.js'
import { releaseInvoiceDocuments } from '../salesDocuments/progress.js'
import { round2, voidEntriesOfDocument } from '../accounting/journalEntry.service.js'
import { withholdingAmounts, withholdingPercents } from '../../lib/withholdings.js'

// Estos los pone el programa al registrar pagos, notas o anular: escogerlos a
// mano dejaba facturas «pagadas» sin que el dinero quedara en ninguna parte.
const AUTOMATIC_STATUS = ['PAID', 'PARTIAL', 'CANCELLED']

// Ya existe ante la DIAN: solo se corrige con notas.
const isAtDian = (invoice) => ['PENDING', 'ACCEPTED', 'APPROVED', 'REGISTERED'].includes(invoice.dianStatus)

// Un precio o total en 0 (un obsequio) es un valor, no un campo vacío.
const isGiven = (value) => value !== undefined && value !== null && value !== ''

// `createInvoice` abre su propia transacción; `createInvoiceCore` es la
// misma lógica pero recibe un `tx` ya abierto, para poder componerla con
// otras operaciones (pagos, turno de caja) dentro de UNA sola transacción
// atómica — la usa el POS (pos.service.js) para que venta + pago + stock +
// causación contable vivan o mueran juntos.
// Lo que se escribe en la línea («Mantenimiento de marzo, sede norte») es lo
// que sale en la factura. Vacío: el nombre del catálogo.
const lineName = (item, product) => String(item.descripcion ?? '').trim().slice(0, 600) || product.name

// Cuánto del subtotal es de servicios. El descuento general se reparte entre todo.
function servicesPart(lines, subtotal) {
  const net = (list) => list.reduce((sum, l) => sum + l.subtotal - l.itemDesc, 0)
  const all = net(lines)
  return all > 0 ? round2(subtotal * net(lines.filter((l) => l.product.type === 'SERVICE')) / all) : 0
}

export async function createInvoice(db, data) {
  return db.$transaction(async (tx) => createInvoiceCore(tx, data))
}

// `alreadyDelivered`: la mercancía salió antes con remisiones, así que esta
// factura no toca inventario. Va aparte de `data` porque `data` llega del navegador.
export async function createInvoiceCore(tx, data, { alreadyDelivered = false } = {}) {
    let totalBeforeTax = 0
    let totalTax = 0
    let totalAfterTax = 0

    const productsCache = []

    // 0️⃣ VALIDAR USUARIO (la conexión ya está scopeada a esta empresa)
    const user = await tx.user.findUnique({
      where: { id: data.userId }
    })

    if (!user)
      throw new Error("Usuario no existe")

    if (data.sellerId) {
      const seller = await tx.user.findUnique({
        where: { id: data.sellerId }
      })

      if (!seller)
        throw new Error("El vendedor no existe")
    }

    // 1️⃣ VALIDAR ITEMS Y CALCULAR
    for (const item of data.items) {

      const product = await tx.product.findUnique({
        where: { id: item.productId }
      })

      if (!product)
        throw new Error(`Producto no existe`)

      // Usar orderItemQuantity si existe, sino quantity
      const quantity = parseQuantity(item.orderItemQuantity || item.quantity, { product })

      // Un KIT no lleva stock propio (se arma de sus componentes al
      // vender, ver stockConsumption.js), así que su disponibilidad no se
      // valida aquí contra `product.stock` — consumeStock() valida cada
      // componente por separado más abajo.
      if (!alreadyDelivered && product.type !== "SERVICE" && product.type !== "KIT") {
        if (product.stock < quantity)
          throw new Error(`Stock insuficiente para ${product.name}`)
      }

      // ✅ Usar valores del payload si vienen, sino recalcular
      const price = Number(isGiven(item.orderItemPrice) ? item.orderItemPrice : product.price)
      const subtotal = price * quantity
      const itemDesc = Number(item.orderItemDesc ?? 0)
      const iva = item.orderItemIva !== undefined ? Number(item.orderItemIva) : round2((subtotal - itemDesc) * taxPercentOf(product, item.taxPercent) / 100)
      const total = Number(isGiven(item.orderItemFinalAmount) ? item.orderItemFinalAmount : subtotal + iva - itemDesc)

      // ✅ VALIDAR DATOS ENVIADOS vs CALCULADOS
      if (isGiven(item.orderItemFinalAmount)) {
        const expectedTotal = subtotal + iva - itemDesc
        const diff = Math.abs(expectedTotal - total)
        if (diff > 0.01) {
          throw new Error(
            `Item ${item.itemName}: Total incorrecto. Enviaste ${total}, esperado ${expectedTotal.toFixed(2)}`
          )
        }
      }

      totalBeforeTax += subtotal
      totalTax += iva
      totalAfterTax += total

      productsCache.push({
        product,
        name: lineName(item, product),
        quantity: quantity,
        price: price,
        subtotal,
        iva,
        itemDesc,
        total
      })
    }

    // ===============================
    // 🔹 DESCUENTOS Y RETENCIONES
    // ===============================

    const globalDiscount = Number(data.globalDiscount || 0)

    // Base después de descuento
    const taxableBase = totalBeforeTax - globalDiscount
    const totalItemDesc = productsCache.reduce((sum, item) => sum + item.itemDesc, 0)

    const percents = withholdingPercents(data)
    const withheld = withholdingAmounts(percents, { base: taxableBase - totalItemDesc, tax: totalTax })

    // Lo que el cliente paga de verdad
    const grandTotal = round2(totalAfterTax - globalDiscount - withheld.total)

    // ===============================
    // 2️⃣ GENERAR CONSECUTIVO
    // ===============================

    const { number: nextNumber, resolution } = await takeNextNumber(tx, data.orderPrefix)

    // ===============================
    // 3️⃣ CALCULAR FECHA VENCIMIENTO
    // ===============================

    const orderDateObj = data.orderDate ? new Date(data.orderDate) : new Date()
    const plazoPagoValue = parseInt(data.plazoPago || "0")
    let calculatedDueDate = null

    if (plazoPagoValue > 0) {
      calculatedDueDate = new Date(orderDateObj)
      calculatedDueDate.setDate(calculatedDueDate.getDate() + plazoPagoValue)
    }

    // ===============================
    // 4️⃣ CREAR FACTURA
    // ===============================

    const invoice = await tx.invoice.create({
      data: {
        status: data.status && !AUTOMATIC_STATUS.includes(data.status) ? data.status : "PENDING",
        dianStatus: "NOT_SENT",

        orderId: nextNumber,
        orderPrefix: data.orderPrefix,

        orderReceiverName: data.orderReceiverName,
        orderReceiverNit: data.orderReceiverNit,
        orderReceiverAddress: data.orderReceiverAddress,
        orderReceiverPhone: data.orderReceiverPhone || "",
        orderReceiverEmail: data.orderReceiverEmail || "",
        sellerId: data.sellerId || null,

        userId: data.userId,

        // Marca la factura como generada por el POS (turno de caja).
        posSessionId: data.posSessionId || null,
        fromDeliveryNotes: alreadyDelivered,

        // 🔹 INFORMACIÓN ADICIONAL
        orderDate: orderDateObj,
        note: data.note || null,
        orderResolution: resolution.resolutionNumber,
        resolutionInfo: resolutionText(resolution),
        paymentForms: data.paymentForms || 0,
        paymentMethods: data.paymentMethods || 0,
        plazoPago: data.plazoPago || "0",
        vencimiento: data.vencimiento || "0",
        orderTaxPer: data.orderTaxPer || "19",
        ciiu: data.ciiu || null,
        autoretencion: data.autoretencion || 0,

        // 🔹 TOTALES
        orderSubtotalBeforeTax: totalBeforeTax,
        orderTotalBeforeTax: taxableBase,
        orderTotalTax: totalTax,

        orderTotalDesc: globalDiscount,

        retencion: String(percents.retefuente),
        reteica: percents.reteica,
        reteiva: percents.reteiva,
        withheldAmount: withheld.total,

        orderTotalAfterTax: totalAfterTax,
        orderTotalAmountDue: grandTotal,

        orderAmountPaid: 0, // lo suben los pagos (payment.service)
        dueDate: calculatedDueDate
      }
    })

    // ===============================
    // 5️⃣ CREAR DETALLE
    // ===============================


    await tx.invoiceDetail.createMany({
      data: productsCache.map(item => ({
        invoiceId: invoice.id,
        orderPrefix: invoice.orderPrefix,
        productId: item.product.id,

        itemCode: item.product.sku,
        reference: item.product.reference || "",
        itemName: item.name,
        descripcion: item.product.description || "",

        orderItemQuantity: item.quantity,
        orderItemPrice: item.price,
        orderItemIva: item.iva,
        orderItemDesc: item.itemDesc,
        orderItemFinalAmount: item.total
      }))
    })

    // ===============================
    // 6️⃣ DESCONTAR STOCK + MOVIMIENTO
    // ===============================

    // Si el llamador especifica una bodega (p. ej. PosSettings.warehouseId
    // en una venta del POS) se descuenta de ahí; si no, de la bodega
    // marcada como predeterminada.
    const defaultWarehouse = data.warehouseId
      ? { id: data.warehouseId }
      : await tx.warehouse.findFirst({ where: { isDefault: true } })

    for (const item of alreadyDelivered ? [] : productsCache) {
      await consumeStock(tx, {
        productId: item.product.id,
        quantity: item.quantity,
        type: "SALE",
        reference: "INVOICE",
        referenceId: invoice.id,
        warehouseId: defaultWarehouse?.id,
        userId: data.userId
      })
    }

    // ===============================
    // 6️⃣.5 CAUSACIÓN CONTABLE AUTOMÁTICA (si el evento está activo)
    // ===============================

    const costOfGoods = productsCache
      .filter((item) => item.product.type !== "SERVICE")
      .reduce((sum, item) => sum + Number(item.product.cost || 0) * item.quantity, 0)

    await causeInvoiceSale(tx, {
      invoiceId: invoice.id,
      date: orderDateObj,
      userId: data.userId,
      subtotal: round2(taxableBase - totalItemDesc),
      services: servicesPart(productsCache, round2(taxableBase - totalItemDesc)),
      tax: totalTax,
      withheld,
      costOfGoods
    })

    // ===============================
    // 6️⃣ RETORNAR FACTURA COMPLETA
    // ===============================

    const fullInvoice = await tx.invoice.findUnique({
      where: { id: invoice.id },
      include: {
        details: {
          include: {
            product: true
          }
        }
      }
    })

    return fullInvoice
}

export async function updateInvoice(db, id, data) {
  return db.$transaction(async (tx) => {

    // 1️⃣ BUSCAR FACTURA EXISTENTE
    const existing = await tx.invoice.findUnique({
      where: { id },
      include: { details: true }
    })

    if (!existing)
      throw new Error("Factura no existe")

    if (existing.openingBalanceId)
      throw new Error("Es un saldo inicial del programa anterior: se corrige deshaciendo la carga en Saldos Iniciales")

    const statusOnly = data.status !== undefined && !(data.items?.length > 0)
    if (isAtDian(existing) && !(statusOnly && Object.keys(data).every((key) => ['status', 'userId'].includes(key))))
      throw new Error(existing.dianStatus === "PENDING"
        ? "La DIAN todavía no contesta por esta factura. Consulta su estado antes de cambiarla"
        : "Esta factura ya está registrada ante la DIAN: se corrige con una nota crédito o débito")

    if (statusOnly && ["PAID", "PARTIAL"].includes(data.status))
      throw new Error("Para marcarla como pagada usa Registrar Pago: así el dinero queda en caja o bancos")

    const received = await tx.payment.aggregate({ where: { invoiceId: id }, _sum: { amount: true } })
    const paid = Number(received._sum.amount || 0)

    // ❌ factura pagada. Si se marcó a mano y no tiene pagos, se puede devolver
    // a pendiente para registrar el pago que falta.
    if (existing.status === "PAID" && !(statusOnly && paid === 0))
      throw new Error("No se puede modificar una factura pagada")

    // ❌ factura anulada
    if (existing.status === "CANCELLED")
      throw new Error("No se puede modificar una factura cancelada")

    if (paid > 0)
      throw new Error("No se puede modificar una factura con pagos registrados")

    const notes = await tx.creditNote.count({ where: { invoiceId: id } })
      + await tx.debitNote.count({ where: { invoiceId: id } })
    if (notes > 0 && data.items?.length > 0)
      throw new Error("No se puede modificar una factura con notas crédito o débito")

    if (existing.fromDeliveryNotes && data.items?.length > 0)
      throw new Error("Esta factura viene de remisiones y la mercancía ya se entregó: para cambiar los productos, anúlala y vuelve a facturar la remisión")

    // 1️⃣.5 VALIDAR USUARIO (si viene en los datos)
    if (data.userId) {
      const userCheck = await tx.user.findUnique({
        where: { id: data.userId }
      })

      if (!userCheck)
        throw new Error("Usuario no existe")
    }

    // Anular tiene su propio camino (cancelInvoice): devuelve inventario,
    // anula el comprobante y exige el permiso invoice.cancel.
    if (data.status === "CANCELLED")
      throw new Error("Para anular la factura usa la opción Anular")

    // =====================================
    // 🔹 CASO ESPECIAL: SOLO ACTUALIZAR STATUS (Y CAMPOS SIMPLES)
    // =====================================

    if (!data.items || data.items.length === 0) {
      // Actualización simple sin recalcular items
      const updateData = {}

      // Campos que se pueden actualizar sin items
      if (data.status !== undefined) updateData.status = data.status
      if (data.orderReceiverName !== undefined) updateData.orderReceiverName = data.orderReceiverName
      if (data.orderReceiverNit !== undefined) updateData.orderReceiverNit = data.orderReceiverNit
      if (data.orderReceiverAddress !== undefined) updateData.orderReceiverAddress = data.orderReceiverAddress
      if (data.orderReceiverPhone !== undefined) updateData.orderReceiverPhone = data.orderReceiverPhone
      if (data.orderReceiverEmail !== undefined) updateData.orderReceiverEmail = data.orderReceiverEmail
      if (data.sellerId !== undefined) updateData.sellerId = data.sellerId
      if (data.note !== undefined) updateData.note = data.note
      if (data.paymentForms !== undefined) updateData.paymentForms = data.paymentForms
      if (data.paymentMethods !== undefined) updateData.paymentMethods = data.paymentMethods
      if (data.orderDate !== undefined) updateData.orderDate = new Date(data.orderDate)
      if (data.userId !== undefined) updateData.userId = data.userId

      updateData.updatedAt = new Date()

      return await tx.invoice.update({
        where: { id },
        data: updateData,
        include: {
          details: {
            include: { product: true }
          }
        }
      })
    }

    // =====================================
    // 2️⃣ DEVOLVER STOCK ANTERIOR
    // =====================================

    await reverseInvoiceStock(tx, { invoice: existing, userId: data.userId })

    // =====================================
    // 3️⃣ BORRAR DETALLES ANTERIORES
    // =====================================

    await tx.invoiceDetail.deleteMany({
      where: { invoiceId: id }
    })

    // =====================================
    // 4️⃣ RECALCULAR TODO
    // =====================================

    let totalBeforeTax = 0
    let totalTax = 0
    let totalAfterTax = 0

    const productsCache = []

    for (const item of data.items) {

      const product = await tx.product.findUnique({
        where: { id: item.productId }
      })

      if (!product)
        throw new Error("Producto no existe")

      // Usar orderItemQuantity si existe, sino quantity
      const quantity = parseQuantity(item.orderItemQuantity || item.quantity, { product })

      // Un KIT no lleva stock propio (se arma de sus componentes al
      // vender, ver stockConsumption.js), así que su disponibilidad no se
      // valida aquí contra `product.stock` — consumeStock() valida cada
      // componente por separado más abajo.
      if (product.type !== "SERVICE" && product.type !== "KIT") {
        if (product.stock < quantity)
          throw new Error(`Stock insuficiente para ${product.name}`)
      }

      // ✅ Usar valores del payload si vienen, sino recalcular
      const price = Number(isGiven(item.orderItemPrice) ? item.orderItemPrice : product.price)
      const subtotal = price * quantity
      const itemDesc = Number(item.orderItemDesc ?? 0)
      const iva = item.orderItemIva !== undefined ? Number(item.orderItemIva) : round2((subtotal - itemDesc) * taxPercentOf(product, item.taxPercent) / 100)
      const total = Number(isGiven(item.orderItemFinalAmount) ? item.orderItemFinalAmount : subtotal + iva - itemDesc)

      // ✅ VALIDAR DATOS ENVIADOS vs CALCULADOS
      if (isGiven(item.orderItemFinalAmount)) {
        const expectedTotal = subtotal + iva - itemDesc
        const diff = Math.abs(expectedTotal - total)
        if (diff > 0.01) {
          throw new Error(
            `Item ${item.itemName}: Total incorrecto. Enviaste ${total}, esperado ${expectedTotal.toFixed(2)}`
          )
        }
      }

      totalBeforeTax += subtotal
      totalTax += iva
      totalAfterTax += total

      productsCache.push({
        product,
        name: lineName(item, product),
        quantity: quantity,
        price: price,
        subtotal,
        iva,
        itemDesc,
        total
      })
    }

    // 🔹 DESCUENTOS Y RETENCIONES
    const globalDiscount = Number(data.globalDiscount ?? existing.orderTotalDesc)
    // Base después de descuento
    const taxableBase = totalBeforeTax - globalDiscount
    const totalItemDesc = productsCache.reduce((sum, item) => sum + item.itemDesc, 0)

    const percents = withholdingPercents(data, existing)
    const withheld = withholdingAmounts(percents, { base: taxableBase - totalItemDesc, tax: totalTax })

    // Lo que el cliente paga de verdad
    const grandTotal = round2(totalAfterTax - globalDiscount - withheld.total)

    // =====================================
    // 5️⃣ CALCULAR FECHA VENCIMIENTO
    // =====================================

    const updateOrderDate = data.orderDate ? new Date(data.orderDate) : existing.orderDate
    const updatePlazoPago = data.plazoPago !== undefined ? data.plazoPago : existing.plazoPago
    const updatePlazoPagoValue = parseInt(updatePlazoPago || "0")
    let updateCalculatedDueDate = undefined

    if (updatePlazoPagoValue > 0) {
      updateCalculatedDueDate = new Date(updateOrderDate)
      updateCalculatedDueDate.setDate(updateCalculatedDueDate.getDate() + updatePlazoPagoValue)
    } else {
      updateCalculatedDueDate = null
    }

    // =====================================
    // 6️⃣ ACTUALIZAR CABECERA
    // =====================================

    const updatedInvoice = await tx.invoice.update({
      where: { id },
      data: {

        orderReceiverName: data.orderReceiverName,
        orderReceiverNit: data.orderReceiverNit,
        orderReceiverAddress: data.orderReceiverAddress,
        orderReceiverPhone: data.orderReceiverPhone || "",
        orderReceiverEmail: data.orderReceiverEmail || "",
        sellerId: data.sellerId || null,

        orderSubtotalBeforeTax: totalBeforeTax,
        orderTotalBeforeTax: taxableBase,
        orderTotalTax: totalTax,

        orderTotalDesc: globalDiscount,

        retencion: String(percents.retefuente),
        reteica: percents.reteica,
        reteiva: percents.reteiva,
        withheldAmount: withheld.total,

        orderTotalAfterTax: totalAfterTax,
        orderTotalAmountDue: grandTotal,

        orderAmountPaid: 0, // lo suben los pagos (payment.service)

        // 🔹 INFORMACIÓN ADICIONAL
        orderDate: data.orderDate ? new Date(data.orderDate) : undefined,
        note: data.note !== undefined ? data.note : undefined,
        paymentForms: data.paymentForms !== undefined ? data.paymentForms : undefined,
        paymentMethods: data.paymentMethods !== undefined ? data.paymentMethods : undefined,
        plazoPago: data.plazoPago !== undefined ? data.plazoPago : undefined,
        vencimiento: data.vencimiento !== undefined ? data.vencimiento : undefined,
        orderTaxPer: data.orderTaxPer !== undefined ? data.orderTaxPer : undefined,
        ciiu: data.ciiu !== undefined ? data.ciiu : undefined,
        autoretencion: data.autoretencion !== undefined ? data.autoretencion : undefined,
        dueDate: updateCalculatedDueDate,

        updatedAt: new Date()
      }
    })

    // =====================================
    // 7️⃣ CREAR NUEVOS DETALLES
    // =====================================

    await tx.invoiceDetail.createMany({
      data: productsCache.map(item => ({
        invoiceId: id,
        orderPrefix: existing.orderPrefix,
        productId: item.product.id,

        itemCode: item.product.sku,
        reference: item.product.reference || "",
        itemName: item.name,
        descripcion: item.product.description || "",

        orderItemQuantity: item.quantity,
        orderItemPrice: item.price,
        orderItemIva: item.iva,
        orderItemDesc: item.itemDesc,
        orderItemFinalAmount: item.total
      }))
    })

    // =====================================
    // 8️⃣ DESCONTAR STOCK NUEVO
    // =====================================

    const defaultWarehouseUpdate = await tx.warehouse.findFirst({ where: { isDefault: true } })

    for (const item of productsCache) {
      await consumeStock(tx, {
        productId: item.product.id,
        quantity: item.quantity,
        type: "SALE",
        reference: "INVOICE-UPDATE",
        referenceId: id,
        warehouseId: defaultWarehouseUpdate?.id,
        userId: data.userId
      })
    }

    // El comprobante automático se reemplaza por uno con los valores nuevos. Si
    // la factura no tenía (la automatización estaba apagada), sigue sin tener.
    if (await voidEntriesOfDocument(tx, { source: "INVOICE", sourceId: id }) > 0) {
      const entry = await causeInvoiceSale(tx, {
        invoiceId: id,
        date: updateOrderDate,
        userId: data.userId,
        subtotal: round2(taxableBase - totalItemDesc),
        services: servicesPart(productsCache, round2(taxableBase - totalItemDesc)),
        tax: totalTax,
        withheld,
        costOfGoods: productsCache
          .filter((item) => item.product.type !== "SERVICE")
          .reduce((sum, item) => sum + Number(item.product.cost || 0) * item.quantity, 0),
        replacing: true
      })
      if (!entry) throw new Error("Completa las cuentas en Contabilidad → Configuración Contable antes de editar esta factura")
    }

    // =====================================
    // 8️⃣ RETORNAR COMPLETA
    // =====================================

    return await tx.invoice.findUnique({
      where: { id },
      include: {
        details: {
          include: { product: true }
        }
      }
    })
  })
}



export async function getInvoices(db, query) {
  const page = Number(query.page) || 1
  const limit = Number(query.limit) || 10
  const skip = (page - 1) * limit

  const where = {}

  if (query.status) {
    where.status = query.status
  }

  if (query.orderReceiverNit) {
    where.orderReceiverNit = {
      contains: query.orderReceiverNit,
      mode: 'insensitive'
    }
  }

  if (query.orderPrefix) {
    where.orderPrefix = query.orderPrefix
  }

  // Buscador: número (con o sin prefijo), nombre o documento del cliente.
  const search = String(query.search ?? '').trim()
  if (search) {
    const number = search.match(/^(.+?)[\s-]+(\d{1,9})$/) ?? search.match(/^(.*[a-z])?(\d{1,9})$/i)
    where.OR = [
      { orderReceiverName: { contains: search, mode: 'insensitive' } },
      { orderReceiverNit: { contains: search } },
      ...(number ? [{ orderId: Number(number[2]), ...(number[1] && { orderPrefix: { startsWith: number[1], mode: 'insensitive' } }) }] : [])
    ]
  }

  const [data, total] = await db.$transaction([
    db.invoice.findMany({
      where,
      skip,
      take: limit,
      orderBy: { id: 'desc' },
      include: {
        payments: { select: { amount: true } },
        details: {
          include: {
            product: true
          }
        }
      }
    }),
    db.invoice.count({ where })
  ])

  return {
    data,
    total,
    page,
    lastPage: Math.ceil(total / limit)
  }
}


export async function listSellers(db) {
  return db.user.findMany({
    where: { active: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' }
  })
}

export async function getInvoiceById(db, id) {
  const invoice = await db.invoice.findUnique({
    where: { id: Number(id) },
    include: {
      details: {
        include: {
          product: true
        }
      }
    }
  })

  if (!invoice) {
    throw new Error('Factura no encontrada')
  }

  return invoice
}

export async function getInvoiceByNumber(db, prefix, orderId) {
  const invoice = await db.invoice.findFirst({
    where: {
      orderPrefix: prefix,
      orderId: Number(orderId)
    },
    include: {
      details: {
        include: {
          product: true
        }
      }
    }
  })

  if (!invoice) {
    throw new Error('Factura no encontrada')
  }

  return invoice
}




async function takeNextNumber(tx, prefix) {

  // Quien factura a la vez espera su turno: sin esto los dos tomaban el mismo número.
  await tx.$queryRaw`SELECT id FROM resolutions WHERE prefix = ${prefix} FOR UPDATE`

  const resolution = await tx.resolution.findFirst({
    where: { prefix }
  })

  if (!resolution)
    throw new Error(`No existe resolución para prefijo ${prefix}`)

  if (!resolution.active)
    throw new Error(`La resolución ${prefix} está inactiva`)

  // Un rango que empieza en 5001 debe dar 5001 como primer número, no 1.
  const nextNumber = Math.max(resolution.currentNumber + 1, resolution.fromNumber)

  if (nextNumber > resolution.toNumber)
    throw new Error(`Se agotó el rango autorizado para ${prefix}`)

  // actualizar consecutivo
  await tx.resolution.update({
    where: { id: resolution.id },
    data: {
      currentNumber: nextNumber
    }
  })

  return { number: nextNumber, resolution }
}

export async function cancelInvoice(db, prefix, number, userId) {
  return db.$transaction(async (tx) => {

    const invoice = await tx.invoice.findFirst({
      where: {
        orderPrefix: prefix,
        orderId: Number(number)
      },
      include: {
        details: true,
        _count: { select: { payments: true, creditNotes: true } }
      }
    })

    if (!invoice) {
      throw new Error('Factura no encontrada')
    }

    if (invoice.openingBalanceId) {
      throw new Error("Es un saldo inicial del programa anterior: se corrige deshaciendo la carga en Saldos Iniciales")
    }

    // 🔴 Si ya fue validada por DIAN
    if (isAtDian(invoice)) {
      throw new Error(invoice.dianStatus === "PENDING"
        ? "La DIAN todavía no contesta por esta factura. Consulta su estado antes de anularla"
        : "Esta factura ya está registrada ante la DIAN. Debes hacer una nota crédito.")
    }

    // 🔴 Si ya está anulada
    if (invoice.status === "CANCELLED") {
      throw new Error("La factura ya está anulada")
    }

    // 🔴 Con dinero recibido o mercancía ya devuelta, anular dejaría la
    // cartera y el inventario descuadrados: eso se corrige con nota crédito.
    if (invoice._count.payments > 0) {
      throw new Error("La factura tiene pagos registrados. Debe generar Nota Crédito.")
    }
    if (invoice._count.creditNotes > 0) {
      throw new Error("La factura ya tiene notas crédito. Anula el saldo restante con otra Nota Crédito.")
    }

    // Se marca primero y de forma condicionada: si dos personas anulan a la
    // vez, solo una sigue y el inventario se devuelve una sola vez.
    const { count } = await tx.invoice.updateMany({
      where: { id: invoice.id, status: { not: "CANCELLED" } },
      data: { status: "CANCELLED", dianStatus: "VOIDED" }
    })
    if (count === 0) throw new Error("La factura ya está anulada")

    // Lo que salió con remisión sigue entregado: vuelve a quedar por facturar.
    if (!invoice.fromDeliveryNotes) await reverseInvoiceStock(tx, { invoice, userId })
    await releaseInvoiceDocuments(tx, invoice.id)
    await voidEntriesOfDocument(tx, { source: "INVOICE", sourceId: invoice.id })
    for (const note of await tx.debitNote.findMany({ where: { invoiceId: invoice.id }, select: { id: true } })) {
      await voidEntriesOfDocument(tx, { source: "DEBIT_NOTE", sourceId: note.id })
    }

    return {
      message: "Factura anulada correctamente",
      entity: { id: invoice.id, orderPrefix: prefix, orderId: invoice.orderId, status: "CANCELLED" },
      before: { status: invoice.status }
    }
  })
}


// Facturación masiva: crea muchas facturas independientes en una sola
// llamada. Cada una corre en su propia transacción vía createInvoice — un
// fallo (ej. resolución agotada, producto sin stock) no debe tumbar el
// resto del lote, así que se captura por ítem en vez de envolver todo en
// una transacción global.
export async function createBulkInvoices(db, invoicesData) {
  const results = []

  for (let i = 0; i < invoicesData.length; i++) {
    try {
      const invoice = await createInvoice(db, invoicesData[i])
      results.push({ index: i, ok: true, invoiceId: invoice.id, orderPrefix: invoice.orderPrefix, orderId: invoice.orderId })
    } catch (error) {
      results.push({ index: i, ok: false, message: error.message })
    }
  }

  return {
    total: invoicesData.length,
    successCount: results.filter((r) => r.ok).length,
    failureCount: results.filter((r) => !r.ok).length,
    results
  }
}
