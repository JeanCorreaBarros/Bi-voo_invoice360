import * as service from "./inventory.service.js"

export const kardex = async (req, res) => {

  try {

    const { productId } = req.params

    const data = await service.getKardex(req.db, productId)

    res.json({
      ok: true,
      data
    })

  } catch (error) {

    res.status(500).json({
      ok: false,
      message: error.message
    })

  }

}

export const kardexAll = async (req, res) => {

  try {

    const { page, limit, search, type, productId } = req.query

    const data = await service.getKardexAll(req.db, { page, limit, search, type, productId })

    res.json({
      ok: true,
      ...data
    })

  } catch (error) {

    res.status(500).json({
      ok: false,
      message: error.message
    })

  }

}


export const stock = async (req, res) => {

  try {

    const { search } = req.query

    const data = await service.getStock(req.db, { search })

    res.json({
      ok: true,
      data
    })

  } catch (error) {

    res.status(500).json({
      ok: false,
      message: error.message
    })

  }

}

export const dashboard = async (req, res) => {

  try {

    const data = await service.getDashboard(req.db)

    res.json({
      ok: true,
      data
    })

  } catch (error) {

    res.status(500).json({
      ok: false,
      message: error.message
    })

  }

}

export const kardexDifferences = async (req, res) => {
  try {
    res.json({ ok: true, data: await service.getKardexDifferences(req.db) })
  } catch (error) {
    res.status(500).json({ ok: false, message: error.message })
  }
}

export const fixKardex = async (req, res) => {
  try {
    const data = await service.fixKardexDifferences(req.db, req.body?.products, req.user.id)
    await req.db.auditLog.create({
      data: { userId: req.user.id, action: "FIX_KARDEX", module: "INVENTORY", after: { products: req.body.products }, ip: req.ip }
    }).catch(error => console.error("Audit error:", error))
    res.json({ ok: true, data })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message })
  }
}
