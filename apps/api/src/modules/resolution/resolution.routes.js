import express from "express";
import { hasAnyPermission, hasPermission } from '../../middlewares/permission.middleware.js'
import * as resolutionController from "./resolution.controller.js";
import { auth } from "../../middlewares/auth.middleware.js";
import { requireTenant } from "../../middlewares/tenant.middleware.js";
import { requireAnyModule } from "../../lib/subscription.js"

const router = express.Router();

router.use(auth, requireTenant, requireAnyModule("invoicing", "pos"));

router.post("/", hasPermission('resolution.manage'), resolutionController.create);
router.get("/", hasAnyPermission('resolution.manage', 'invoice.create', 'pos.manage'), resolutionController.findAll);
router.get("/:id", hasAnyPermission('resolution.manage', 'invoice.create', 'pos.manage'), resolutionController.findById);
router.put("/:id", hasPermission('resolution.manage'), resolutionController.update);
router.delete("/:id", hasPermission('resolution.manage'), resolutionController.remove);

export default router;
