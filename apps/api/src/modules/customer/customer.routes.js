import express from "express";
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import * as customerController from "./customer.controller.js";
import { auth } from "../../middlewares/auth.middleware.js";
import { requireTenant } from "../../middlewares/tenant.middleware.js";

const router = express.Router();

router.use(auth, requireTenant);

router.post("/", hasAnyPermission('customer.manage', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'pos.sell'), customerController.create);
router.get("/", hasAnyPermission('customer.read', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'deliveryNote.manage', 'pos.sell', 'receivable.read', 'accounting.entry.read'), customerController.findAll);
router.get("/requirements", hasAnyPermission('customer.read', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'deliveryNote.manage', 'pos.sell', 'receivable.read', 'accounting.entry.read'), customerController.requirements);
router.get("/credit", hasAnyPermission('customer.read', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'deliveryNote.manage', 'receivable.read'), customerController.credit);
router.get("/:id", hasAnyPermission('customer.read', 'invoice.create', 'invoice.update', 'salesDocument.manage', 'deliveryNote.manage', 'pos.sell', 'receivable.read', 'accounting.entry.read'), customerController.findById);
router.put("/:id", hasPermission('customer.manage'), customerController.update);
router.delete("/:id", hasPermission('customer.manage'), customerController.deleteCustomer);

router.patch("/:id/deactivate", hasPermission('customer.manage'), customerController.deactivate);
router.patch("/:id/activate", hasPermission('customer.manage'), customerController.activate);

export default router;
