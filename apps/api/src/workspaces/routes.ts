import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "./scope.js";

export const reconciliationRouter = Router();
const createSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();
reconciliationRouter.use(requireAuth);

reconciliationRouter.get("/", async (request, response, next) => {
  try {
    const scope = getWorkspaceScope(request, response);
    if (!scope) return;
    const data = await prisma.reconciliation.findMany({
      where: { workspaceId: scope.workspaceId },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
    });
    response.json({ data });
  } catch (error) { next(error); }
});

reconciliationRouter.post("/", async (request, response, next) => {
  try {
    const scope = getWorkspaceScope(request, response);
    if (!scope) return;
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Nama rekonsiliasi tidak valid." } });
      return;
    }
    const data = await prisma.reconciliation.create({
      data: { name: parsed.data.name, workspaceId: scope.workspaceId },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
    });
    response.status(201).json({ data });
  } catch (error) { next(error); }
});

reconciliationRouter.get("/:id", async (request, response, next) => {
  try {
    const scope = getWorkspaceScope(request, response);
    if (!scope) return;
    const data = await prisma.reconciliation.findFirst({
      where: { id: request.params.id, workspaceId: scope.workspaceId },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
    });
    if (!data) {
      response.status(404).json({ error: { code: "NOT_FOUND", message: "Rekonsiliasi tidak ditemukan." } });
      return;
    }
    response.json({ data });
  } catch (error) { next(error); }
});
