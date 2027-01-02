import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "./scope.js";

export interface ReconciliationContext {
  scope: { userId: string; workspaceId: string };
  reconciliation: { id: string };
}

/**
 * Resolve a reconciliation only inside the authenticated user's workspace.
 * Keep this check at the route boundary so every domain route uses the same
 * tenant-isolation rule and the same not-found response.
 */
export async function getReconciliationContext(
  request: Request,
  response: Response,
): Promise<ReconciliationContext | null> {
  const scope = getWorkspaceScope(request, response);
  if (!scope) return null;

  const reconciliationId = request.params.reconciliationId;
  if (!reconciliationId) {
    response.status(404).json({
      error: { code: "RECONCILIATION_NOT_FOUND", message: "Rekonsiliasi tidak ditemukan." },
    });
    return null;
  }

  const reconciliation = await prisma.reconciliation.findFirst({
    where: { id: reconciliationId, workspaceId: scope.workspaceId },
    select: { id: true },
  });

  if (!reconciliation) {
    response.status(404).json({
      error: { code: "RECONCILIATION_NOT_FOUND", message: "Rekonsiliasi tidak ditemukan." },
    });
    return null;
  }

  return { scope, reconciliation };
}
