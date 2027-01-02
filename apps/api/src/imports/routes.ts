import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import express, { Router, type Request, type Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "../workspaces/scope.js";
import { parseCsv, type CsvDelimiter, type CsvHeaderMode } from "./csv-parser.js";
import type { AdaptedRow, ImportSource } from "./domain.js";
import { mapPosRows, type PosMappingConfig } from "./pos-mapping.js";
import { adaptXenditTransactionsReport } from "./xendit-transactions-report.js";

export const importRouter = Router({ mergeParams: true });
// Authentication is enforced by the parent reconciliation router before this nested router is reached.

const uploadBody = express.raw({
  type: ["text/csv", "application/octet-stream"],
  limit: "10mb",
});

const mappingSchema = z.object({
  mappingVersion: z.string().trim().min(1).max(100),
  columns: z.object({
    sourceRecordId: z.string().max(256).optional(),
    reference: z.string().max(256).optional(),
    transactionKind: z.string().max(256).optional(),
    transactionStatus: z.string().max(256).optional(),
    amount: z.string().max(256).optional(),
    currency: z.string().max(256).optional(),
    createdAt: z.string().max(256).optional(),
    paymentAt: z.string().max(256).optional(),
  }).strict(),
  valueMaps: z.object({
    transactionKind: z.record(z.string(), z.string()),
    transactionStatus: z.record(z.string(), z.string()).optional(),
  }).strict(),
  decimal: z.object({
    decimalSeparator: z.enum([".", ","]),
    groupSeparator: z.enum([",", ".", " ", "_"]).optional(),
  }).strict(),
  sourceTimezone: z.string().trim().min(1).max(100).optional(),
}).strict();

type UploadMetadata = {
  source: ImportSource;
  delimiter: CsvDelimiter;
  header: CsvHeaderMode;
  fileName: string;
};

function fail(response: Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

function readUpload(request: Request, response: Response): Buffer | null {
  if (!Buffer.isBuffer(request.body)) {
    fail(response, 415, "CSV_CONTENT_TYPE_REQUIRED", "Kirim file sebagai text/csv atau application/octet-stream.");
    return null;
  }
  if (request.body.length === 0) {
    fail(response, 400, "EMPTY_FILE", "File CSV kosong.");
    return null;
  }
  return request.body;
}

function readMetadata(request: Request, response: Response): UploadMetadata | null {
  const source = request.get("x-import-source");
  const delimiterValue = request.get("x-csv-delimiter");
  const headerValue = request.get("x-csv-header");
  const encodedFileName = request.get("x-import-file-name") ?? "import.csv";
  let rawFileName = encodedFileName;
  try { rawFileName = decodeURIComponent(encodedFileName); } catch { /* Keep the original value; it is sanitized below. */ }
  if (source !== "POS" && source !== "XENDIT") {
    fail(response, 400, "IMPORT_SOURCE_INVALID", "Sumber import harus POS atau XENDIT.");
    return null;
  }
  const delimiter = delimiterValue === "tab" ? "\t" : delimiterValue;
  if (delimiter !== "," && delimiter !== ";" && delimiter !== "\t" && delimiter !== "|") {
    fail(response, 400, "CSV_DELIMITER_REQUIRED", "Delimiter harus ditentukan: comma, semicolon, tab, atau pipe.");
    return null;
  }
  if (headerValue !== "present" && headerValue !== "absent") {
    fail(response, 400, "CSV_HEADER_MODE_REQUIRED", "Mode header harus ditentukan secara eksplisit.");
    return null;
  }
  if (source === "XENDIT" && headerValue !== "present") {
    fail(response, 400, "XENDIT_HEADER_REQUIRED", "Laporan Xendit harus menggunakan header.");
    return null;
  }
  const fileName = rawFileName.replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(0, 255) || "import.csv";
  return { source, delimiter, header: headerValue, fileName };
}

function readPosMapping(request: Request, response: Response): PosMappingConfig | null {
  const encoded = request.get("x-pos-mapping");
  if (!encoded) {
    fail(response, 400, "POS_MAPPING_REQUIRED", "Konfigurasi pemetaan POS harus dikirim sebelum preview.");
    return null;
  }
  try {
    const parsed = mappingSchema.safeParse(JSON.parse(decodeURIComponent(encoded)));
    if (!parsed.success) {
      fail(response, 400, "POS_MAPPING_INVALID", "Konfigurasi pemetaan POS tidak valid.");
      return null;
    }
    return parsed.data as PosMappingConfig;
  } catch {
    fail(response, 400, "POS_MAPPING_INVALID", "Konfigurasi pemetaan POS tidak dapat dibaca.");
    return null;
  }
}

function parseOptions(metadata: UploadMetadata) {
  return { delimiter: metadata.delimiter, header: metadata.header, limits: { maxFileBytes: 10 * 1024 * 1024, maxRows: 10_000 } };
}

async function findReconciliation(request: Request, response: Response) {
  const scope = getWorkspaceScope(request, response);
  if (!scope) return null;
  const reconciliationId = request.params.reconciliationId;
  if (!reconciliationId) {
    fail(response, 400, "RECONCILIATION_REQUIRED", "ID rekonsiliasi tidak tersedia.");
    return null;
  }
  const reconciliation = await prisma.reconciliation.findFirst({
    where: { id: reconciliationId, workspaceId: scope.workspaceId },
    select: { id: true },
  });
  if (!reconciliation) {
    fail(response, 404, "RECONCILIATION_NOT_FOUND", "Rekonsiliasi tidak ditemukan.");
    return null;
  }
  return { scope, reconciliation };
}

function parserError(result: Exclude<Awaited<ReturnType<typeof parseCsv>>, { status: "success" | "success_with_warnings" }>) {
  return { code: result.error.code, message: result.error.message, rowNumber: result.error.rowNumber ?? null };
}

function rawRowData(headers: string[] | null, row: { values: string[] }) {
  const keys = headers ?? row.values.map((_value, index) => `column_${index + 1}`);
  return Object.fromEntries(keys.map((key, index) => [key, row.values[index] ?? ""]));
}

function fingerprint(source: ImportSource, fileHash: string, metadata: UploadMetadata, mapping: PosMappingConfig | null) {
  return createHash("sha256").update(JSON.stringify({
    source, fileHash, delimiter: metadata.delimiter, header: metadata.header, mapping,
  })).digest("hex");
}

function isUniqueError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function batchSummary(batch: {
  id: string; source: string; status: string; originalFileName: string; rowCount: number;
  acceptedCount: number; reviewCount: number; rejectedCount: number; expiresAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: batch.id, source: batch.source, status: batch.status, originalFileName: batch.originalFileName,
    rowCount: batch.rowCount, acceptedCount: batch.acceptedCount, reviewCount: batch.reviewCount,
    rejectedCount: batch.rejectedCount, expiresAt: batch.expiresAt, createdAt: batch.createdAt,
  };
}

importRouter.post("/inspect", uploadBody, async (request, response, next) => {
  try {
    if (!await findReconciliation(request, response)) return;
    const bytes = readUpload(request, response);
    if (!bytes) return;
    const metadata = readMetadata(request, response);
    if (!metadata) return;
    const parsed = await parseCsv(Readable.from([bytes]), parseOptions(metadata));
    if (parsed.status !== "success" && parsed.status !== "success_with_warnings") {
      response.status(422).json({ error: parserError(parsed), detection: parsed.detection });
      return;
    }
    response.json({
      data: {
        headers: parsed.headers,
        sampleRows: parsed.records.slice(0, 5).map((row) => ({ rowNumber: row.rowNumber, values: row.values })),
        rowCount: parsed.records.length,
        bytesRead: parsed.bytesRead,
        detection: parsed.detection,
        diagnostics: parsed.diagnostics,
      },
    });
  } catch (error) { next(error); }
});

importRouter.post("/preview", uploadBody, async (request, response, next) => {
  try {
    const found = await findReconciliation(request, response);
    if (!found) return;
    const bytes = readUpload(request, response);
    if (!bytes) return;
    const metadata = readMetadata(request, response);
    if (!metadata) return;
    const idempotencyKey = request.get("idempotency-key");
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      fail(response, 400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key wajib diisi (8–128 karakter).");
      return;
    }

    const mapping = metadata.source === "POS" ? readPosMapping(request, response) : null;
    if (metadata.source === "POS" && !mapping) return;
    const parsed = await parseCsv(Readable.from([bytes]), parseOptions(metadata));
    if (parsed.status !== "success" && parsed.status !== "success_with_warnings") {
      response.status(422).json({ error: parserError(parsed), detection: parsed.detection });
      return;
    }

    const adapted = metadata.source === "POS"
      ? mapPosRows(parsed.headers, parsed.records, mapping!)
      : adaptXenditTransactionsReport(parsed.headers, parsed.records);
    if (adapted.status !== "success") {
      response.status(422).json({
        error: { code: "IMPORT_ADAPTER_REJECTED", message: "Struktur file atau konfigurasi mapping tidak dapat diproses." },
        diagnostics: adapted.diagnostics,
      });
      return;
    }

    const fileSha256 = createHash("sha256").update(bytes).digest("hex");
    const requestFingerprint = fingerprint(metadata.source, fileSha256, metadata, mapping);
    const existingByKey = await prisma.importBatch.findUnique({
      where: { reconciliationId_idempotencyKey: { reconciliationId: found.reconciliation.id, idempotencyKey } },
    });
    if (existingByKey) {
      if (existingByKey.requestFingerprint !== requestFingerprint) {
        fail(response, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key sudah digunakan untuk permintaan dengan konfigurasi berbeda.");
        return;
      }
      response.status(200).json({ data: batchSummary(existingByKey), replayed: true });
      return;
    }
    const duplicate = await prisma.importBatch.findFirst({
      where: { reconciliationId: found.reconciliation.id, source: metadata.source, fileSha256, status: { in: ["PREVIEW_READY", "COMMITTED"] } },
      orderBy: { createdAt: "desc" },
    });
    if (duplicate && (duplicate.status === "COMMITTED" || duplicate.requestFingerprint === requestFingerprint)) {
      response.status(409).json({
        error: { code: "DUPLICATE_IMPORT_FILE", message: duplicate.status === "COMMITTED"
          ? "File ini sudah dikonfirmasi pada rekonsiliasi tersebut."
          : "Preview dengan file dan konfigurasi yang sama sudah tersedia. Gunakan batch tersebut atau ubah mapping sebelum membuat preview baru." },
        existingBatch: batchSummary(duplicate),
      });
      return;
    }

    const rows = adapted.rows;
    const acceptedCount = rows.filter((row) => row.outcome === "accepted").length;
    const reviewCount = rows.filter((row) => row.outcome === "needs_review").length;
    const rejectedCount = rows.filter((row) => row.outcome === "rejected").length;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const batch = await prisma.$transaction(async (tx) => {
      const created = await tx.importBatch.create({
        data: {
          reconciliationId: found.reconciliation.id,
          source: metadata.source,
          status: "PREVIEW_READY",
          originalFileName: metadata.fileName,
          fileSha256,
          idempotencyKey,
          requestFingerprint,
          mappingVersion: mapping?.mappingVersion ?? null,
          mappingConfig: (mapping ? mapping : { adapter: "xendit-current-transactions-report", adapterVersion: "2026-07" }) as Prisma.InputJsonValue,
          rowCount: rows.length,
          acceptedCount,
          reviewCount,
          rejectedCount,
          expiresAt,
        },
      });
      await tx.importRow.createMany({
        data: rows.map((row: AdaptedRow) => {
          const parsedRow = parsed.records.find((record) => record.rowNumber === row.rowNumber);
          const rawData = rawRowData(parsed.headers, { values: parsedRow?.values ?? [] });
          return {
            id: randomUUID(),
            importBatchId: created.id,
            rowNumber: row.rowNumber,
            outcome: row.outcome.toUpperCase() as "ACCEPTED" | "NEEDS_REVIEW" | "REJECTED",
            rawData: rawData as Prisma.InputJsonValue,
            canonicalData: row.transaction ? row.transaction as unknown as Prisma.InputJsonValue : Prisma.DbNull,
            diagnostics: row.diagnostics as unknown as Prisma.InputJsonValue,
          };
        }),
      });
      return created;
    });

    response.status(201).json({
      data: batchSummary(batch),
      detection: parsed.detection,
      parserDiagnostics: parsed.diagnostics,
    });
  } catch (error) {
    if (isUniqueError(error)) {
      response.status(409).json({ error: { code: "IMPORT_CONFLICT", message: "File atau idempotency key bertabrakan dengan import yang sudah tersimpan. Muat ulang daftar import sebelum mencoba kembali." } });
      return;
    }
    next(error);
  }
});


importRouter.get("/", async (request, response, next) => {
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

importRouter.get("/:batchId", async (request, response, next) => {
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

importRouter.get("/:batchId/rows", async (request, response, next) => {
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
importRouter.post("/:batchId/confirm", async (request, response, next) => {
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
