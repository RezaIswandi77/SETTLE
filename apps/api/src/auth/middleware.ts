import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { hashSessionToken, SESSION_COOKIE } from "./security.js";
declare global {
  namespace Express {
    interface Request { auth?: { userId: string; workspaceId: string } }
  }
}
export function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}
export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  try {
    const token = request.cookies?.[SESSION_COOKIE];
    if (typeof token !== "string" || token.length < 32) {
      response.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Silakan masuk terlebih dahulu." } });
      return;
    }
    const session = await prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: { user: { include: { memberships: { select: { workspaceId: true }, take: 1 } } } },
    });
    if (!session || session.expiresAt <= new Date()) {
      if (session) await prisma.session.delete({ where: { id: session.id } });
      response.clearCookie(SESSION_COOKIE, cookieOptions());
      response.status(401).json({ error: { code: "SESSION_EXPIRED", message: "Sesi berakhir. Silakan masuk kembali." } });
      return;
    }
    const membership = session.user.memberships[0];
    if (!membership) {
      response.status(403).json({ error: { code: "WORKSPACE_REQUIRED", message: "Akun belum memiliki workspace." } });
      return;
    }
    request.auth = { userId: session.userId, workspaceId: membership.workspaceId };
    next();
  } catch (error) { next(error); }
}
