import { Router } from 'express'
import { auth } from '../../middlewares/auth.middleware.js'
import { requireTenant } from '../../middlewares/tenant.middleware.js'
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import { requireModule } from '../../lib/subscription.js'
import { createBankAccount, listBankAccounts, updateBankAccount } from './bankAccount.service.js'

// Las mismas cuentas de Contabilidad → Bancos, para quien factura: dónde
// paga el cliente y a qué cuenta entró cada pago. No exige el módulo de
// tesorería ni permisos contables.
const router = Router()
router.use(auth, requireTenant, requireModule('invoicing'))

const handle = (action, status = 200) => async (req, res) => {
  try {
    res.status(status).json({ ok: true, data: await action(req) })
  } catch (error) {
    res.status(400).json({ ok: false, message: error.code === 'P2025' ? 'Esa cuenta no existe' : error.message })
  }
}

// La cuenta contable se administra en Contabilidad.
const withoutLedger = ({ accountId, ...body }) => body

router.get('/', hasAnyPermission('company.manage', 'payment.create'), handle((req) => listBankAccounts(req.db)))
router.post('/', hasPermission('company.manage'), handle((req) => createBankAccount(req.db, withoutLedger(req.body)), 201))
router.put('/:id', hasPermission('company.manage'), handle((req) => updateBankAccount(req.db, req.params.id, withoutLedger(req.body))))

export default router
