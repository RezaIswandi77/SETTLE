import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { hashSessionToken, SESSION_COOKIE } from "./security.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string; workspaceId: string };
    }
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

export function clearCookieOptions() {
  const { maxAge, ...options } = cookieOptions();
  void maxAge;
  return options;
}

/**
 * Cookie-authenticated state-changing requests must originate from the
 * configured frontend origin. This is defense-in-depth alongside SameSite.
 */
export function requireTrustedOrigin(request: Request, response: Response, next: NextFunction) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    next();
    return;
  }

  const configuredOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";
  const requestOrigin = request.get("origin");

  if (!requestOrigin || requestOrigin !== configuredOrigin) {
    response.status(403).json({
      error: { code: "UNTRUSTED_ORIGIN", message: "Asal permintaan tidak diizinkan." },
    });
    return;
  }

  next();
}

export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  try {
    const token = request.cookies?.[SESSION_COOKIE];
    if (typeof token !== "string" || token.length < 32) {
      response.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Silakan masuk terlebih dahulu." },
      });
      return;
    }

    const session = await prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      include: {
        user: {
          include: {
            memberships: {
              select: { workspaceId: true, createdAt: true },
              orderBy: { createdAt: "asc" },
              take: 1,
            },
          },
        },
      },
    });

    if (!session || session.expiresAt <= new Date()) {
      if (session) {
        await prisma.session.deleteMany({ where: { id: session.id } });
      }
      response.clearCookie(SESSION_COOKIE, clearCookieOptions());
      response.status(401).json({
        error: { code: "SESSION_EXPIRED", message: "Sesi berakhir. Silakan masuk kembali." },
      });
      return;
    }

    const membership = session.user.memberships[0];
    if (!membership) {
      response.status(403).json({
        error: { code: "WORKSPACE_REQUIRED", message: "Akun belum memiliki workspace." },
      });
      return;
    }

    request.auth = { userId: session.userId, workspaceId: membership.workspaceId };
    next();
  } catch (error) {
    next(error);
  }
}
