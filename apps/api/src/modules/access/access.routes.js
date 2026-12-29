import express from 'express';
import { getRoles, getPermissions, createRole, updateRole, deleteRole } from './access.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { requireTenant } from '../../middlewares/tenant.middleware.js';
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'

const router = express.Router();

// Este router se monta en el prefijo genérico '/api' (para exponer /api/roles
// y /api/permissions), así que los middlewares van por ruta y no con
// router.use(): un router.use() sin path acá interceptaría CUALQUIER
// request bajo /api/*, no solo las de este módulo.
router.get('/roles', auth, requireTenant, hasAnyPermission('role.read', 'user.read'), getRoles);
router.get('/permissions', auth, requireTenant, hasAnyPermission('role.read', 'user.read'), getPermissions);

router.post('/roles', auth, requireTenant, hasPermission('role.create'), createRole);
router.put('/roles/:id', auth, requireTenant, hasPermission('role.update'), updateRole);
router.delete('/roles/:id', auth, requireTenant, hasPermission('role.delete'), deleteRole);

export default router;
