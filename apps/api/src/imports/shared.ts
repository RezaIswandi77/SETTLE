import { createHash } from "node:crypto";
import express from "express";
import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getWorkspaceScope } from "../workspaces/scope.js";
import { parseCsv, type CsvDelimiter, type CsvHeaderMode } from "./csv-parser.js";
import type { ImportSource } from "./domain.js";
import type { PosMappingConfig } from "./pos-mapping.js";

export const uploadBody = express.raw({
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

export type UploadMetadata = {
  source: ImportSource;
  delimiter: CsvDelimiter;
  header: CsvHeaderMode;
  fileName: string;
};

export function fail(response: Response, status: number, code: string, message: string) {
  response.status(status).json({ error: { code, message } });
}

export function readUpload(request: Request, response: Response): Buffer | null {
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

export function readMetadata(request: Request, response: Response): UploadMetadata | null {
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

export function readPosMapping(request: Request, response: Response): PosMappingConfig | null {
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

export function parseOptions(metadata: UploadMetadata) {
  return { delimiter: metadata.delimiter, header: metadata.header, limits: { maxFileBytes: 10 * 1024 * 1024, maxRows: 10_000 } };
}

export async function findReconciliation(request: Request, response: Response) {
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

export function parserError(result: Exclude<Awaited<ReturnType<typeof parseCsv>>, { status: "success" | "success_with_warnings" }>) {
  return { code: result.error.code, message: result.error.message, rowNumber: result.error.rowNumber ?? null };
}

export function rawRowData(headers: string[] | null, row: { values: string[] }) {
  const keys = headers ?? row.values.map((_value, index) => `column_${index + 1}`);
  return Object.fromEntries(keys.map((key, index) => [key, row.values[index] ?? ""]));
}

export function fingerprint(source: ImportSource, fileHash: string, metadata: UploadMetadata, mapping: PosMappingConfig | null) {
  return createHash("sha256").update(JSON.stringify({
    source, fileHash, delimiter: metadata.delimiter, header: metadata.header, mapping,
  })).digest("hex");
}

export function isUniqueError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export function batchSummary(batch: {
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