import type { Request, Response } from "express";

export interface WorkspaceScope {
  userId: string;
  workspaceId: string;
}

/** Derive scope only from authenticated server-side session state. */
export function getWorkspaceScope(request: Request, response: Response): WorkspaceScope | null {
  if (!request.auth?.userId || !request.auth.workspaceId) {
    response.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Silakan masuk terlebih dahulu." },
    });
    return null;
  }
  return { userId: request.auth.userId, workspaceId: request.auth.workspaceId };
}
