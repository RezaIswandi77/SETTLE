import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { parseCsv } from "./csv-parser.js";
import type { AdaptedRow } from "./domain.js";
import { mapPosRows } from "./pos-mapping.js";
import { adaptXenditTransactionsReport } from "./xendit-transactions-report.js";
import {
  uploadBody,
  findReconciliation,
  readUpload,
  readMetadata,
  readPosMapping,
  parseOptions,
  parserError,
  rawRowData,
  fingerprint,
  isUniqueError,
  batchSummary,
  fail,
} from "./shared.js";

export function registerPreviewRoutes(router: Router) {
  router.post("/preview", uploadBody, async (request, response, next) => {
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
        where: {
          reconciliationId: found.reconciliation.id,
          source: metadata.source,
          fileSha256,
          status: { in: ["PREVIEW_READY", "COMMITTED"] },
        },
        orderBy: { createdAt: "desc" },
      });

      if (duplicate && (duplicate.status === "COMMITTED" || duplicate.requestFingerprint === requestFingerprint)) {
        response.status(409).json({
          error: {
            code: "DUPLICATE_IMPORT_FILE",
            message: duplicate.status === "COMMITTED"
              ? "File ini sudah dikonfirmasi pada rekonsiliasi tersebut."
              : "Preview dengan file dan konfigurasi yang sama sudah tersedia. Gunakan batch tersebut atau ubah mapping sebelum membuat preview baru.",
          },
          existingBatch: batchSummary(duplicate),
        });
        return;
      }

      const rows = adapted.rows;
      const acceptedCount = rows.filter((row) => row.outcome === "accepted").length;
      const reviewCount = rows.filter((row) => row.outcome === "needs_review").length;
      const rejectedCount = rows.filter((row) => row.outcome === "rejected").length;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      // Index parsed records once. Calling Array.find for every adapted row made
      // this staging step quadratic for the allowed 10,000-row input.
      const parsedRowsByNumber = new Map(parsed.records.map((record) => [record.rowNumber, record]));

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
            mappingConfig: (mapping
              ? mapping
              : { adapter: "xendit-current-transactions-report", adapterVersion: "2026-07" }) as Prisma.InputJsonValue,
            rowCount: rows.length,
            acceptedCount,
            reviewCount,
            rejectedCount,
            expiresAt,
          },
        });

        await tx.importRow.createMany({
          data: rows.map((row: AdaptedRow) => {
            const parsedRow = parsedRowsByNumber.get(row.rowNumber);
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
        response.status(409).json({
          error: {
            code: "IMPORT_CONFLICT",
            message: "File atau idempotency key bertabrakan dengan import yang sudah tersimpan. Muat ulang daftar import sebelum mencoba kembali.",
          },
        });
        return;
      }

      next(error);
    }
  });
}
