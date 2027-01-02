import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getReconciliationContext } from "../workspaces/authorization.js";

export const investigationRouter = Router({ mergeParams: true });

const resolutionCodes = [
  "DATA_ENTRY_ERROR",
  "MISSING_PROVIDER_RECORD",
  "DUPLICATE_SOURCE_RECORD",
  "AMOUNT_DIFFERENCE_CONFIRMED",
  "PROVIDER_DELAY",
  "REFUND_OR_REVERSAL",
  "OTHER",
] as const;

const createSchema = z.object({ matchResultId: z.string().min(1) }).strict();
const statusSchema = z.object({ status: z.enum(["OPEN", "UNDER_INVESTIGATION"]) }).strict();
const noteSchema = z.object({ note: z.string().trim().min(1).max(2000) }).strict();
const resolveSchema = z.object({
  resolutionCode: z.enum(resolutionCodes),
  note: z.string().trim().min(10).max(2000),
}).strict();

function sendError(response: Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === code;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

investigationRouter.post("/", async (request, response, next) => {
  try {
    const context = await getReconciliationContext(request, response);
    if (!context) return;

    const body = createSchema.safeParse(request.body);
    if (!body.success) {
      sendError(response, 400, "INVESTIGATION_INPUT_INVALID", "matchResultId wajib diisi.");
      return;
    }

    const match = await prisma.matchResult.findFirst({
      where: { id: body.data.matchResultId, reconciliationId: context.reconciliation.id },
      select: { id: true, status: true, matchingRunId: true },
    });

    if (!match) {
      sendError(response, 404, "MATCH_RESULT_NOT_FOUND", "Hasil matching tidak ditemukan.");
      return;
    }

    if (match.status === "MATCHED") {
      sendError(response, 409, "MATCHED_RESULT_NOT_INVESTIGATABLE", "Hasil MATCHED tidak memerlukan investigasi.");
      return;
    }

    const created = await prisma.$transaction(async (tx) => {
      const item = await tx.investigationCase.create({
        data: { reconciliationId: context.reconciliation.id, matchResultId: match.id },
        select: { id: true, reconciliationId: true, matchResultId: true, status: true, createdAt: true },
      });

      await tx.investigationEvent.create({
        data: {
          investigationCaseId: item.id,
          actorUserId: context.scope.userId,
          eventType: "CREATED",
          toStatus: "OPEN",
          metadata: {
            matchStatus: match.status,
            matchingRunId: match.matchingRunId,
          } as Prisma.InputJsonValue,
        },
      });

      return item;
    });

    response.status(201).json({ data: created });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      sendError(response, 409, "INVESTIGATION_ALREADY_EXISTS", "Kasus investigasi untuk hasil matching ini sudah ada.");
      return;
    }
    next(error);
  }
});

investigationRouter.get("/", async (request, response, next) => {
  try {
    const context = await getReconciliationContext(request, response);
    if (!context) return;

    const query = z.object({
      status: z.enum(["OPEN", "UNDER_INVESTIGATION", "RESOLVED"]).optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(50),
    }).strict().safeParse(request.query);

    if (!query.success) {
      sendError(response, 400, "INVESTIGATION_QUERY_INVALID", "Filter atau pagination tidak valid.");
      return;
    }

    const { status, page, pageSize } = query.data;
    const where = {
      reconciliationId: context.reconciliation.id,
      ...(status ? { status } : {}),
    };

    const [total, data] = await prisma.$transaction([
      prisma.investigationCase.count({ where }),
      prisma.investigationCase.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          matchResultId: true,
          status: true,
          resolutionCode: true,
          resolutionNote: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    response.json({
      data,
      pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) },
    });
  } catch (error) {
    next(error);
  }
});

investigationRouter.get("/:caseId", async (request, response, next) => {
  try {
    const context = await getReconciliationContext(request, response);
    if (!context) return;

    const item = await prisma.investigationCase.findFirst({
      where: { id: request.params.caseId, reconciliationId: context.reconciliation.id },
      include: {
        events: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: { actor: { select: { id: true, email: true } } },
        },
        matchResult: {
          select: {
            status: true,
            ruleVersion: true,
            evidence: true,
            posTransactionId: true,
            xenditTransactionId: true,
          },
        },
      },
    });

    if (!item) {
      sendError(response, 404, "INVESTIGATION_NOT_FOUND", "Kasus investigasi tidak ditemukan.");
      return;
    }

    response.json({ data: item });
  } catch (error) {
    next(error);
  }
});

investigationRouter.post("/:caseId/notes", async (request, response, next) => {
  try {
    const context = await getReconciliationContext(request, response);
    if (!context) return;

    const body = noteSchema.safeParse(request.body);
    if (!body.success) {
      sendError(response, 400, "INVESTIGATION_NOTE_INVALID", "Catatan harus berisi 1–2.000 karakter.");
      return;
    }

    // The conditional update and event insert share one transaction. A concurrent
    // resolution either happens before this check (and blocks the note) or after
    // the note event commits; a note cannot be appended after RESOLVED.
    const result = await prisma.$transaction(async (tx) => {
      const changed = await tx.investigationCase.updateMany({
        where: {
          id: request.params.caseId,
          reconciliationId: context.reconciliation.id,
          status: { in: ["OPEN", "UNDER_INVESTIGATION"] },
        },
        data: { updatedAt: new Date() },
      });

      if (changed.count !== 1) {
        const existing = await tx.investigationCase.findFirst({
          where: { id: request.params.caseId, reconciliationId: context.reconciliation.id },
          select: { id: true },
        });
        return existing ? { kind: "not_writable" as const } : { kind: "not_found" as const };
      }

      const event = await tx.investigationEvent.create({
        data: {
          investigationCaseId: request.params.caseId,
          actorUserId: context.scope.userId,
          eventType: "NOTE_ADDED",
          note: body.data.note,
        },
      });

      return { kind: "created" as const, event };
    });

    if (result.kind === "not_found") {
      sendError(response, 404, "INVESTIGATION_NOT_FOUND", "Kasus investigasi tidak ditemukan.");
      return;
    }

    if (result.kind === "not_writable") {
      sendError(response, 409, "INVESTIGATION_ALREADY_RESOLVED", "Kasus yang sudah diselesaikan tidak menerima catatan baru.");
      return;
    }

    response.status(201).json({ data: result.event });
  } catch (error) {
    next(error);
  }
});

investigationRouter.patch("/:caseId/status", async (request, response, next) => {
  try {
    const context = await getReconciliationContext(request, response);
    if (!context) return;

    const body = statusSchema.safeParse(request.body);
    if (!body.success) {
      sendError(response, 400, "INVESTIGATION_STATUS_INVALID", "Status hanya dapat diubah ke OPEN atau UNDER_INVESTIGATION.");
      return;
    }

    const item = await prisma.investigationCase.findFirst({
      where: { id: request.params.caseId, reconciliationId: context.reconciliation.id },
      select: { id: true, status: true },
    });

    if (!item) {
      sendError(response, 404, "INVESTIGATION_NOT_FOUND", "Kasus investigasi tidak ditemukan.");
      return;
    }

    if (item.status === "RESOLVED") {
      sendError(response, 409, "INVESTIGATION_ALREADY_RESOLVED", "Kasus yang sudah resolved tidak dapat diubah.");
      return;
    }

    if (item.status === body.data.status) {
      response.json({ data: item, replayed: true });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.investigationCase.updateMany({
        where: { id: item.id, status: item.status },
        data: { status: body.data.status },
      });

      if (changed.count !== 1) {
        throw Object.assign(new Error("Status investigasi berubah secara bersamaan."), {
          code: "INVESTIGATION_CONFLICT",
        });
      }

      const result = await tx.investigationCase.findUniqueOrThrow({ where: { id: item.id } });
      await tx.investigationEvent.create({
        data: {
          investigationCaseId: item.id,
          actorUserId: context.scope.userId,
          eventType: "STATUS_CHANGED",
          fromStatus: item.status,
          toStatus: body.data.status,
        },
      });

      return result;
    });

    response.json({ data: updated });
  } catch (error) {
    if (hasErrorCode(error, "INVESTIGATION_CONFLICT")) {
      sendError(response, 409, "INVESTIGATION_CONFLICT", "Status berubah secara bersamaan. Muat ulang kasus.");
      return;
    }
    next(error);
  }
});

investigationRouter.post("/:caseId/resolve", async (request, response, next) => {
  try {
    const context = await getReconciliationContext(request, response);
    if (!context) return;

    const body = resolveSchema.safeParse(request.body);
    if (!body.success) {
      sendError(response, 400, "RESOLUTION_INVALID", "Resolution code dan penjelasan 10–2.000 karakter wajib diisi.");
      return;
    }

    const item = await prisma.investigationCase.findFirst({
      where: { id: request.params.caseId, reconciliationId: context.reconciliation.id },
      select: { id: true, status: true },
    });

    if (!item) {
      sendError(response, 404, "INVESTIGATION_NOT_FOUND", "Kasus investigasi tidak ditemukan.");
      return;
    }

    if (item.status === "RESOLVED") {
      sendError(response, 409, "INVESTIGATION_ALREADY_RESOLVED", "Kasus sudah diselesaikan.");
      return;
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.investigationCase.updateMany({
        where: { id: item.id, status: item.status },
        data: {
          status: "RESOLVED",
          resolutionCode: body.data.resolutionCode,
          resolutionNote: body.data.note,
          resolvedAt: now,
          resolvedByUserId: context.scope.userId,
        },
      });

      if (changed.count !== 1) {
        throw Object.assign(new Error("Status investigasi berubah secara bersamaan."), {
          code: "INVESTIGATION_CONFLICT",
        });
      }

      const result = await tx.investigationCase.findUniqueOrThrow({ where: { id: item.id } });
      await tx.investigationEvent.create({
        data: {
          investigationCaseId: item.id,
          actorUserId: context.scope.userId,
          eventType: "RESOLVED",
          fromStatus: item.status,
          toStatus: "RESOLVED",
          note: body.data.note,
          resolutionCode: body.data.resolutionCode,
        },
      });

      return result;
    });

    response.json({ data: updated });
  } catch (error) {
    if (hasErrorCode(error, "INVESTIGATION_CONFLICT")) {
      sendError(response, 409, "INVESTIGATION_CONFLICT", "Status berubah secara bersamaan. Muat ulang kasus.");
      return;
    }
    next(error);
  }
});
