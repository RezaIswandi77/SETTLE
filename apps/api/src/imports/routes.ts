import { Router } from "express";
import { registerInspectionRoutes } from "./inspection.routes.js";
import { registerPreviewRoutes } from "./preview.routes.js";
import { registerBatchRoutes } from "./batch.routes.js";

export const importRouter = Router({ mergeParams: true });
// Authentication is enforced by the parent reconciliation router before this nested router is reached.
registerInspectionRoutes(importRouter);
registerPreviewRoutes(importRouter);
registerBatchRoutes(importRouter);
