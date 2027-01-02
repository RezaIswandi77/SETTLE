import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { clearCookieOptions, cookieOptions, requireAuth } from "./middleware.js";
import { authLimiter } from "./protection.js";
import {
  createSessionToken,
  hashSessionToken,
  SESSION_COOKIE,
  SESSION_DURATION_MS,
} from "./security.js";

export const authRouter = Router();

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  // bcrypt only processes up to 72 UTF-8 bytes. Reject longer passwords rather
  // than silently treating different passwords as the same input.
  password: z.string().min(10).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password maksimal 72 byte UTF-8.",
  ),
});

authRouter.post("/register", authLimiter, async (request, response, next) => {
  try {
    const parsed = credentialsSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Email atau password tidak memenuhi ketentuan." },
      });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: parsed.data.email,
          passwordHash,
          memberships: {
            create: { workspace: { create: { name: "Workspace Saya" } } },
          },
        },
        include: { memberships: { include: { workspace: true } } },
      });

      await tx.session.create({
        data: {
          tokenHash: hashSessionToken(token),
          userId: created.id,
          expiresAt,
        },
      });
      return created;
    });

    const membership = user.memberships[0];
    if (!membership) {
      throw new Error("Workspace registration invariant violated.");
    }

    response.cookie(SESSION_COOKIE, token, cookieOptions());
    response.status(201).json({
      user: { id: user.id, email: user.email },
      workspace: { id: membership.workspace.id, name: membership.workspace.name },
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      response.status(409).json({
        error: { code: "EMAIL_ALREADY_REGISTERED", message: "Email sudah terdaftar." },
      });
      return;
    }
    next(error);
  }
});

authRouter.post("/login", authLimiter, async (request, response, next) => {
  try {
    const parsed = credentialsSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Email atau password tidak valid." },
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    const valid = user ? await bcrypt.compare(parsed.data.password, user.passwordHash) : false;

    if (!user || !valid) {
      response.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Email atau password salah." },
      });
      return;
    }

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      include: { workspace: true },
    });

    if (!membership) {
      response.status(403).json({
        error: { code: "WORKSPACE_REQUIRED", message: "Akun belum memiliki workspace." },
      });
      return;
    }

    const token = createSessionToken();
    await prisma.session.create({
      data: {
        tokenHash: hashSessionToken(token),
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
      },
    });

    response.cookie(SESSION_COOKIE, token, cookieOptions());
    response.json({
      user: { id: user.id, email: user.email },
      workspace: { id: membership.workspace.id, name: membership.workspace.name },
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/logout", async (request, response, next) => {
  try {
    const token = request.cookies?.[SESSION_COOKIE];
    if (typeof token === "string") {
      await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
    }
    response.clearCookie(SESSION_COOKIE, clearCookieOptions());
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

authRouter.get("/me", requireAuth, async (request, response, next) => {
  try {
    const auth = request.auth;
    if (!auth) {
      response.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Silakan masuk terlebih dahulu." },
      });
      return;
    }

    const [user, workspace] = await Promise.all([
      prisma.user.findUnique({
        where: { id: auth.userId },
        select: { id: true, email: true },
      }),
      prisma.workspace.findUnique({
        where: { id: auth.workspaceId },
        select: { id: true, name: true },
      }),
    ]);

    if (!user || !workspace) {
      response.status(401).json({
        error: { code: "SESSION_INVALID", message: "Sesi tidak valid." },
      });
      return;
    }

    response.json({ user, workspace });
  } catch (error) {
    next(error);
  }
});
