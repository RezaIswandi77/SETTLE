import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

test("PostgreSQL import schema preserves canonical money and enforces staging integrity", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const workspaceId = `it_ws_${suffix}`;
  const reconciliationId = `it_rec_${suffix}`;
  const otherReconciliationId = `it_rec_other_${suffix}`;
  const batchId = `it_batch_${suffix}`;

  try {
    const role = await prisma.$queryRawUnsafe("SELECT rolsuper, has_table_privilege(current_user, 'public.\"InvestigationEvent\"', 'TRUNCATE') AS can_truncate FROM pg_roles WHERE rolname = current_user");
    assert.equal(role[0]?.rolsuper, false, "API database role must not be a PostgreSQL superuser");
    assert.equal(role[0]?.can_truncate, false, "API database role must not have TRUNCATE privilege");
    assert.equal(role[0]?.can_truncate, false, "API database role must not have TRUNCATE privilege");
    await prisma.workspace.create({ data: { id: workspaceId, name: "Import schema integration test" } });
    await prisma.reconciliation.createMany({
      data: [
        { id: reconciliationId, workspaceId, name: "Primary" },
        { id: otherReconciliationId, workspaceId, name: "Other" },
      ],
    });

    await prisma.importBatch.create({
      data: {
        id: batchId,
        reconciliationId,
        source: "XENDIT",
        status: "PREVIEW_READY",
        originalFileName: "synthetic.csv",
        fileSha256: "a".repeat(64),
        idempotencyKey: `key-${suffix}`,
        requestFingerprint: "fingerprint-v1",
        rowCount: 1,
        acceptedCount: 1,
        reviewCount: 0,
        rejectedCount: 0,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await prisma.importRow.create({
      data: {
        importBatchId: batchId,
        rowNumber: 2,
        outcome: "ACCEPTED",
        rawData: { Amount: "1234.560" },
        canonicalData: { amount: { currency: "IDR", amount: "1234.560", rawAmount: "1234.560" } },
        diagnostics: [],
      },
    });

    const transaction = await prisma.transaction.create({
      data: {
        reconciliationId,
        importBatchId: batchId,
        source: "XENDIT",
        providerTransactionId: "xnd_test_001",
        transactionKind: "PAYMENT",
        transactionStatus: "SUCCESSFUL",
        settlementStatus: "PENDING",
        amountCurrency: "IDR",
        amountDecimal: "1234.560",
        amountRaw: "1234.560",
        convertedCurrency: "USD",
        convertedDecimal: "0.078",
        convertedRaw: "0.078",
        feeDecimal: "12.345",
        feeRaw: "12.345",
        feeVatDecimal: "1.234",
        feeVatRaw: "1.234",
        withholdingTaxCurrency: "IDR",
        withholdingTaxDecimal: "0.123",
        withholdingTaxRaw: "0.123",
        netAmountCurrency: "IDR",
        netAmountDecimal: "1220.858",
        netAmountRaw: "1220.858",
        sourceCreatedAt: "2027-01-02 10:11:12",
        sourceTimezone: "Asia/Jakarta",
        rawData: { Amount: "1234.560" },
      },
    });

    assert.equal(transaction.amountDecimal, "1234.560");
    assert.equal(transaction.convertedDecimal, "0.078");
    assert.equal(transaction.feeDecimal, "12.345");
    assert.equal(transaction.feeVatDecimal, "1.234");
    assert.equal(transaction.withholdingTaxDecimal, "0.123");
    assert.equal(transaction.netAmountDecimal, "1220.858");
    assert.equal(transaction.sourceCreatedAt, "2027-01-02 10:11:12");

    await assert.rejects(
      prisma.importRow.create({
        data: {
          importBatchId: batchId,
          rowNumber: 2,
          outcome: "REJECTED",
          rawData: {},
          diagnostics: [],
        },
      }),
      (error) => error.code === "P2002",
    );

    await assert.rejects(
      prisma.importBatch.create({
        data: {
          reconciliationId,
          source: "XENDIT",
          status: "RECEIVED",
          originalFileName: "different.csv",
          fileSha256: "b".repeat(64),
          idempotencyKey: `key-${suffix}`,
          requestFingerprint: "different-fingerprint",
        },
      }),
      (error) => error.code === "P2002",
    );

    await prisma.importBatch.create({
      data: {
        reconciliationId,
        source: "XENDIT",
        status: "RECEIVED",
        originalFileName: "retry-preview.csv",
        fileSha256: "a".repeat(64),
        idempotencyKey: `retry-key-${suffix}`,
        requestFingerprint: "corrected-mapping-fingerprint",
      },
    });

    await prisma.importBatch.update({ where: { id: batchId }, data: { status: "COMMITTED", committedAt: new Date() } });

    await assert.rejects(
      prisma.importBatch.create({
        data: {
          reconciliationId,
          source: "XENDIT",
          status: "COMMITTED",
          originalFileName: "duplicate-committed-file.csv",
          fileSha256: "a".repeat(64),
          idempotencyKey: `committed-duplicate-${suffix}`,
          requestFingerprint: "duplicate-commit",
        },
      }),
      (error) => error.code === "P2002",
    );

    await assert.rejects(
      prisma.importBatch.create({
        data: {
          reconciliationId,
          source: "XENDIT",
          status: "RECEIVED",
          originalFileName: "bad-counts.csv",
          fileSha256: "c".repeat(64),
          rowCount: 2,
          acceptedCount: 1,
          reviewCount: 0,
          rejectedCount: 0,
        },
      }),
      (error) => error.message.includes("ImportBatch_counter_sum_check"),
    );

    await assert.rejects(
      prisma.transaction.create({
        data: {
          reconciliationId,
          importBatchId: batchId,
          source: "XENDIT",
          amountDecimal: "12.3.4",
          rawData: {},
        },
      }),
      (error) => error.message.includes("Transaction_amount_decimal_format_check"),
    );

    await assert.rejects(
      prisma.transaction.create({
        data: {
          reconciliationId: otherReconciliationId,
          importBatchId: batchId,
          source: "XENDIT",
          rawData: {},
        },
      }),
      (error) => error.code === "P2003" || error.message.includes("Transaction_importBatchId_reconciliationId_fkey"),
    );

    const matchingRun = await prisma.matchingRun.create({
      data: { reconciliationId, ruleVersion: "test-v1", posTransactionCount: 1, xenditTransactionCount: 1,
        matchedCount: 0, unmatchedCount: 2, discrepancyCount: 0, ambiguousCount: 0, completedAt: new Date() },
    });
    await assert.rejects(
      prisma.matchResult.create({
        data: { reconciliationId: otherReconciliationId, matchingRunId: matchingRun.id,
          matchingRunReconciliationId: reconciliationId, status: "UNMATCHED", ruleVersion: "test-v1", evidence: {} },
      }),
      (error) => error.code === "P2004" || error.message.includes("MatchResult_matchingRun_tenant_check"),
    );

    const matchingRun = await prisma.matchingRun.create({ data: { reconciliationId, ruleVersion: "test-v1", posTransactionCount: 1, xenditTransactionCount: 1, matchedCount: 0, unmatchedCount: 2, discrepancyCount: 0, ambiguousCount: 0, completedAt: new Date() } });
    await assert.rejects(prisma.matchResult.create({ data: { reconciliationId: otherReconciliationId, matchingRunId: matchingRun.id, matchingRunReconciliationId: reconciliationId, status: "UNMATCHED", ruleVersion: "test-v1", evidence: {} } }), (error) => error.code === "P2004" || error.message.includes("MatchResult_matchingRun_tenant_check"));
  } finally {
    await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  }
});

test.after(async () => {
  await prisma.$disconnect();
});
