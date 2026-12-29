import express from "express";
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import * as supplierController from "./supplier.controller.js";
import { auth } from "../../middlewares/auth.middleware.js";
import { requireTenant } from "../../middlewares/tenant.middleware.js";
import { requireModule } from "../../lib/subscription.js"

const router = express.Router();

router.use(auth, requireTenant, requireModule("purchases"));

router.post("/", hasPermission('supplier.manage'), supplierController.create);
router.get("/", hasAnyPermission('supplier.read', 'purchase.read', 'purchase.manage', 'accounting.entry.read'), supplierController.findAll);
router.get("/:id", hasAnyPermission('supplier.read', 'purchase.read', 'purchase.manage', 'accounting.entry.read'), supplierController.findById);
router.put("/:id", hasPermission('supplier.manage'), supplierController.update);
router.delete("/:id", hasPermission('supplier.manage'), supplierController.deleteSupplier);

export default router;
