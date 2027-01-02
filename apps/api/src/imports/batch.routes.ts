import type { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { findReconciliation, fail, batchSummary } from "./shared.js";

export function registerBatchRoutes(router: Router) {
router.get("/", async (request, response, next) => {
  try {
    const found = await findReconciliation(request, response);
    if (!found) return;
    await prisma.importBatch.updateMany({ where: { reconciliationId: found.reconciliation.id, status: "PREVIEW_READY", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
    const batches = await prisma.importBatch.findMany({
      where: { reconciliationId: found.reconciliation.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    response.json({ data: batches.map(batchSummary) });
  } catch (error) { next(error); }
});

router.get("/:batchId", async (request, response, next) => {
  try {
    const found = await findReconciliation(request, response);
    if (!found) return;
    await prisma.importBatch.updateMany({ where: { id: request.params.batchId, reconciliationId: found.reconciliation.id, status: "PREVIEW_READY", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
    const batch = await prisma.importBatch.findFirst({
      where: { id: request.params.batchId, reconciliationId: found.reconciliation.id },
    });
    if (!batch) {
      fail(response, 404, "IMPORT_BATCH_NOT_FOUND", "Batch import tidak ditemukan.");
      return;
    }
    response.json({ data: batchSummary(batch), mappingVersion: batch.mappingVersion, committedAt: batch.committedAt });
  } catch (error) { next(error); }
});

router.get("/:batchId/rows", async (request, response, next) => {
  try {
    const found = await findReconciliation(request, response);
    if (!found) return;
    const batch = await prisma.importBatch.findFirst({
      where: { id: request.params.batchId, reconciliationId: found.reconciliation.id },
      select: { id: true },
    });
    if (!batch) {
      fail(response, 404, "IMPORT_BATCH_NOT_FOUND", "Batch import tidak ditemukan.");
      return;
    }
    const page = Number(request.query.page ?? 1);
    const pageSize = Number(request.query.pageSize ?? 50);
    const outcome = request.query.outcome;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
        (outcome !== undefined && !["ACCEPTED", "NEEDS_REVIEW", "REJECTED"].includes(String(outcome)))) {
      fail(response, 400, "PAGINATION_INVALID", "Parameter pagination atau outcome tidak valid.");
      return;
    }
    const where = {
      importBatchId: batch.id,
      ...(outcome ? { outcome: String(outcome) as "ACCEPTED" | "NEEDS_REVIEW" | "REJECTED" } : {}),
    };
    const [total, rows] = await prisma.$transaction([
      prisma.importRow.count({ where }),
      prisma.importRow.findMany({
        where, orderBy: { rowNumber: "asc" }, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, rowNumber: true, outcome: true, rawData: true, canonicalData: true, diagnostics: true },
      }),
    ]);
    response.json({ data: rows, pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } });
  } catch (error) { next(error); }
});


/** Confirm a preview batch atomically. Only ACCEPTED rows are promoted. */
router.post("/:batchId/confirm", async (request, response, next) => {
  try {
    const found = await findReconciliation(request, response);
    if (!found) return;
    const batchId = request.params.batchId;
    const now = new Date();
    const existing = await prisma.importBatch.findFirst({
      where: { id: batchId, reconciliationId: found.reconciliation.id },
      select: { id: true, source: true, status: true, expiresAt: true, committedAt: true },
    });
    if (!existing) { fail(response, 404, "IMPORT_BATCH_NOT_FOUND", "Batch import tidak ditemukan."); return; }
    if (existing.status === "COMMITTED") {
      const count = await prisma.transaction.count({ where: { importBatchId: existing.id } });
      response.status(200).json({ data: { batchId: existing.id, status: "COMMITTED", persistedCount: count, committedAt: existing.committedAt }, replayed: true });
      return;
    }
    if (existing.status !== "PREVIEW_READY") {
      fail(response, 409, "IMPORT_BATCH_NOT_CONFIRMABLE", "Batch tidak berada pada status PREVIEW_READY.");
      return;
    }
    if (!existing.expiresAt || existing.expiresAt <= now) {
      await prisma.importBatch.updateMany({ where: { id: existing.id, reconciliationId: found.reconciliation.id, status: "PREVIEW_READY" }, data: { status: "EXPIRED" } });
      fail(response, 410, "IMPORT_PREVIEW_EXPIRED", "Preview telah kedaluwarsa. Buat preview baru untuk melanjutkan.");
      return;
    }
    const result = await prisma.$transaction(async (tx) => {
      const transition = await tx.importBatch.updateMany({
        where: { id: existing.id, reconciliationId: found.reconciliation.id, status: "PREVIEW_READY", expiresAt: { gt: now } },
        data: { status: "COMMITTED", committedAt: now },
      });
      if (transition.count === 0) {
        const current = await tx.importBatch.findFirst({ where: { id: existing.id, reconciliationId: found.reconciliation.id }, select: { status: true, committedAt: true } });
        if (current?.status === "COMMITTED") {
          const count = await tx.transaction.count({ where: { importBatchId: existing.id } });
          return { replayed: true, persistedCount: count, committedAt: current.committedAt };
        }
        if (current?.status === "PREVIEW_READY") {
          await tx.importBatch.updateMany({ where: { id: existing.id, status: "PREVIEW_READY", expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
        }
        throw Object.assign(new Error("Batch berubah status atau kedaluwarsa sebelum konfirmasi."), { code: "IMPORT_CONFIRMATION_CONFLICT" });
      }
      const acceptedRows = await tx.importRow.findMany({
        where: { importBatchId: existing.id, outcome: "ACCEPTED" },
        orderBy: { rowNumber: "asc" },
        select: { rowNumber: true, canonicalData: true },
      });
      if (acceptedRows.length === 0) throw Object.assign(new Error("Tidak ada baris ACCEPTED untuk disimpan."), { code: "NO_ACCEPTED_IMPORT_ROWS" });
      const transactions = acceptedRows.map((row) => {
        const value = row.canonicalData;
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Canonical data pada baris " + row.rowNumber + " tidak valid.");
        const data = value as Record<string, unknown>;
        if (data.source !== existing.source) throw new Error("Sumber canonical tidak cocok pada baris " + row.rowNumber + ".");
        const money = (key: string) => {
          const item = data[key];
          if (!item || typeof item !== "object" || Array.isArray(item)) return { currency: null, decimal: null, raw: null };
          const entry = item as Record<string, unknown>;
          return { currency: typeof entry.currency === "string" ? entry.currency : null, decimal: typeof entry.amount === "string" ? entry.amount : null, raw: typeof entry.rawAmount === "string" ? entry.rawAmount : null };
        };
        const amount = money("amount");
        if (!amount.currency || !amount.decimal || !/^-?[0-9]+(?:\.[0-9]+)?$/.test(amount.decimal)) throw new Error("Nominal canonical pada baris " + row.rowNumber + " tidak valid.");
        const valueText = (key: string) => typeof data[key] === "string" ? data[key] as string : null;
        return {
          reconciliationId: found.reconciliation.id, importBatchId: existing.id, source: existing.source,
          sourceRecordId: valueText("sourceRecordId"), reference: valueText("reference"),
          providerTransactionId: valueText("providerTransactionId"), providerProductId: valueText("providerProductId"),
          transactionKind: valueText("transactionKind"), transactionStatus: valueText("transactionStatus"), settlementStatus: valueText("settlementStatus"),
          amountCurrency: amount.currency, amountDecimal: amount.decimal, amountRaw: amount.raw,
          convertedCurrency: money("convertedAmount").currency, convertedDecimal: money("convertedAmount").decimal, convertedRaw: money("convertedAmount").raw,
          feeCurrency: money("fee").currency, feeDecimal: money("fee").decimal, feeRaw: money("fee").raw,
          feeVatCurrency: money("feeVat").currency, feeVatDecimal: money("feeVat").decimal, feeVatRaw: money("feeVat").raw,
          withholdingTaxCurrency: money("withholdingTax").currency, withholdingTaxDecimal: money("withholdingTax").decimal, withholdingTaxRaw: money("withholdingTax").raw,
          netAmountCurrency: money("netAmount").currency, netAmountDecimal: money("netAmount").decimal, netAmountRaw: money("netAmount").raw,
          sourceCreatedAt: valueText("createdAt"), sourcePaymentAt: valueText("paymentAt"),
          sourceSettlementAt: valueText("settlementAt"), sourceEstimatedSettlementAt: valueText("estimatedSettlementAt"),
          sourceTimezone: valueText("sourceTimezone"), rawData: (data.rawData ?? {}) as Prisma.InputJsonValue,
        };
      });
      await tx.transaction.createMany({ data: transactions });
      return { replayed: false, persistedCount: transactions.length, committedAt: now };
    });
    response.status(200).json({ data: { batchId: existing.id, status: "COMMITTED", persistedCount: result.persistedCount, committedAt: result.committedAt }, replayed: result.replayed });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error) {
      const code = String((error as { code: unknown }).code);
      if (code === "NO_ACCEPTED_IMPORT_ROWS") { fail(response, 422, code, error instanceof Error ? error.message : "Tidak ada baris yang dapat disimpan."); return; }
      if (code === "P2002") { fail(response, 409, "DUPLICATE_COMMITTED_IMPORT", "File ini sudah dikonfirmasi pada rekonsiliasi tersebut. Preview lain tidak dapat dikonfirmasi."); return; }
      if (code === "IMPORT_CONFIRMATION_CONFLICT") { fail(response, 409, code, error instanceof Error ? error.message : "Konfirmasi import bertabrakan."); return; }
    }
    next(error);
  }
});
}
