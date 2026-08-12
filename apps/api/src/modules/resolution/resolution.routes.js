import express from "express";
import * as resolutionController from "./resolution.controller.js";
import { auth } from "../../middlewares/auth.middleware.js";
import { requireTenant } from "../../middlewares/tenant.middleware.js";
import { requireModule } from "../../lib/subscription.js"

const router = express.Router();

router.use(auth, requireTenant, requireModule("invoicing"));

router.post("/", resolutionController.create);
router.get("/", resolutionController.findAll);
router.get("/:id", resolutionController.findById);
router.put("/:id", resolutionController.update);
router.delete("/:id", resolutionController.remove);

export default router;
