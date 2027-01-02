import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { prisma } from "../lib/prisma.js";
import { app } from "../app.js";

const trustedOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";
const cleanupPrisma = new PrismaClient({ datasources: { db: { url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgresql://invalid/invalid" } } });

async function cleanDatabase() {
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
  const safeHosts = new Set(["localhost", "127.0.0.1", "::1", "postgres"]);
  if (process.env.NODE_ENV !== "test" || !safeHosts.has(databaseUrl.hostname) || databaseUrl.pathname !== "/settle") {
    throw new Error("Integration tests require NODE_ENV=test and a dedicated local database named settle.");
  }
  // Test teardown uses the migration owner. The append-only TRUNCATE guard is disabled only for this isolated test database cleanup.
  await cleanupPrisma.$executeRawUnsafe('ALTER TABLE "InvestigationEvent" DISABLE TRIGGER "InvestigationEvent_append_only"');
  await cleanupPrisma.$executeRawUnsafe('ALTER TABLE "InvestigationEvent" DISABLE TRIGGER "InvestigationEvent_no_truncate"');
  try {
    await cleanupPrisma.$executeRawUnsafe('TRUNCATE TABLE "Workspace", "User" CASCADE');
  } finally {
    await cleanupPrisma.$executeRawUnsafe('ALTER TABLE "InvestigationEvent" ENABLE TRIGGER "InvestigationEvent_no_truncate"');
    await cleanupPrisma.$executeRawUnsafe('ALTER TABLE "InvestigationEvent" ENABLE TRIGGER "InvestigationEvent_append_only"');
  }
}

test("authentication lifecycle and workspace boundaries", async () => {
  await cleanDatabase();

  try {
    const firstAgent = request.agent(app);
    const firstEmail = `first-${randomUUID()}@example.test`;
    const firstPassword = "correct-horse-battery";

    const registered = await firstAgent
      .post("/api/auth/register")
      .set("Origin", trustedOrigin)
      .send({ email: firstEmail, password: firstPassword });

    assert.equal(registered.status, 201);
    assert.equal(registered.body.user.email, firstEmail);
    assert.ok(registered.body.workspace.id);
    assert.ok(String(registered.headers["set-cookie"] ?? "").includes("settle_session="));
    const firstWorkspaceId = registered.body.workspace.id as string;

    const me = await firstAgent.get("/api/auth/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, firstEmail);
    assert.equal(me.body.workspace.id, firstWorkspaceId);

    const duplicate = await request(app)
      .post("/api/auth/register")
      .set("Origin", trustedOrigin)
      .send({ email: firstEmail.toUpperCase(), password: firstPassword });
    assert.equal(duplicate.status, 409);

    const secondAgent = request.agent(app);
    const secondEmail = `second-${randomUUID()}@example.test`;
    const secondRegistered = await secondAgent
      .post("/api/auth/register")
      .set("Origin", trustedOrigin)
      .send({ email: secondEmail, password: firstPassword });

    assert.equal(secondRegistered.status, 201);
    const secondWorkspaceId = secondRegistered.body.workspace.id as string;
    assert.notEqual(secondWorkspaceId, firstWorkspaceId);

    const secondMe = await secondAgent.get("/api/auth/me");
    assert.equal(secondMe.status, 200);
    assert.equal(secondMe.body.workspace.id, secondWorkspaceId);

    const createdA = await firstAgent.post("/api/reconciliations")
      .set("Origin", trustedOrigin).send({ name: "Reconciliation A" });
    const createdB = await secondAgent.post("/api/reconciliations")
      .set("Origin", trustedOrigin).send({ name: "Reconciliation B" });
    assert.equal(createdA.status, 201);
    assert.equal(createdB.status, 201);
    const reconciliationAId = createdA.body.data.id as string;
    const reconciliationBId = createdB.body.data.id as string;

    const posCsv = [
      "payment_id,order_ref,payment_type,payment_status,paid_amount,currency,paid_at",
      '000123,ORDER-1001,Card Payment,Paid,"1.234,560",IDR,2026-12-30 17:01:15',
      "",
    ].join("\n");
    const importPath = `/api/reconciliations/${reconciliationAId}/imports`;
    const importHeaders = {
      Origin: trustedOrigin,
      "Content-Type": "text/csv",
      "X-Import-Source": "POS",
      "X-Csv-Delimiter": ",",
      "X-Csv-Header": "present",
      "X-Import-File-Name": "pos-payment.csv",
    };
    const inspected = await firstAgent.post(`${importPath}/inspect`)
      .set(importHeaders)
      .send(posCsv);
    assert.equal(inspected.status, 200);
    assert.deepEqual(inspected.body.data.headers, [
      "payment_id", "order_ref", "payment_type", "payment_status",
      "paid_amount", "currency", "paid_at",
    ]);

    const posMapping = {
      mappingVersion: "test-v1",
      columns: {
        sourceRecordId: "payment_id",
        reference: "order_ref",
        transactionKind: "payment_type",
        transactionStatus: "payment_status",
        amount: "paid_amount",
        currency: "currency",
        paymentAt: "paid_at",
      },
      valueMaps: {
        transactionKind: { "Card Payment": "PAYMENT" },
        transactionStatus: { Paid: "SUCCESSFUL" },
      },
      decimal: { decimalSeparator: ",", groupSeparator: "." },
      sourceTimezone: "Asia/Jakarta",
    };
    const idempotencyKey = `import-${randomUUID()}`;
    const previewRequest = () => firstAgent.post(`${importPath}/preview`)
      .set({
        ...importHeaders,
        "Idempotency-Key": idempotencyKey,
        "X-Pos-Mapping": encodeURIComponent(JSON.stringify(posMapping)),
      })
      .send(posCsv);
    const preview = await previewRequest();
    assert.equal(preview.status, 201);
    assert.equal(preview.body.data.status, "PREVIEW_READY");
    assert.equal(preview.body.data.rowCount, 1);
    assert.equal(preview.body.data.acceptedCount, 1);
    const importBatchId = preview.body.data.id as string;
    const mappingSnapshot = await prisma.importBatch.findUnique({ where: { id: importBatchId }, select: { mappingConfig: true } });
    assert.deepEqual(mappingSnapshot?.mappingConfig, posMapping);

    const previewRows = await firstAgent.get(`${importPath}/${importBatchId}/rows`);
    assert.equal(previewRows.status, 200);
    assert.equal(previewRows.body.data.length, 1);
    assert.equal(previewRows.body.data[0].outcome, "ACCEPTED");
    assert.equal(previewRows.body.data[0].canonicalData.amount.amount, "1234.560");

    const replayed = await previewRequest();
    assert.equal(replayed.status, 200);
    assert.equal(replayed.body.replayed, true);
    assert.equal(replayed.body.data.id, importBatchId);

    const duplicateFile = await firstAgent.post(`${importPath}/preview`)
      .set({
        ...importHeaders,
        "Idempotency-Key": `import-${randomUUID()}`,
        "X-Pos-Mapping": encodeURIComponent(JSON.stringify(posMapping)),
      })
      .send(posCsv);
    assert.equal(duplicateFile.status, 409);
    assert.equal(duplicateFile.body.error.code, "DUPLICATE_IMPORT_FILE");



    const [confirmed, confirmedReplay] = await Promise.all([
      firstAgent.post(importPath + "/" + importBatchId + "/confirm").set({ Origin: trustedOrigin }),
      firstAgent.post(importPath + "/" + importBatchId + "/confirm").set({ Origin: trustedOrigin }),
    ]);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmedReplay.status, 200);
    assert.notEqual(confirmed.body.replayed, confirmedReplay.body.replayed);
    assert.equal(confirmed.body.data.status, "COMMITTED");
    assert.equal(confirmed.body.data.persistedCount, 1);
    const persistedPos = await prisma.transaction.findMany({ where: { importBatchId }, orderBy: { createdAt: "asc" } });
    assert.equal(persistedPos.length, 1);
    const persisted = persistedPos[0]!;
    assert.equal(persisted.amountDecimal, "1234.560");
    assert.equal(persisted.amountCurrency, "IDR");
    assert.equal(persisted.amountRaw, "1.234,560");
    assert.equal(persisted.sourcePaymentAt, "2026-12-30 17:01:15");
    assert.equal(persisted.kind, null);
    assert.equal(await prisma.transaction.count({ where: { importBatchId } }), 1);

    const xenditCsv = [
      "Status,Type,Channel Category,Channel,Account Number,Currency,Amount,Converted Currency,Converted Amount,Settlement Currency,Transaction Fee Amount,Transaction VAT Amount,Withholding Tax Amount,Net Amount Currency,Net Amount,Debit/Credit,Reference,Transaction ID,Product ID,Payment Session ID,Payment Link ID,Created,Payment Date,Timezone,Description,Settlement Status,Settlement Date,Estimated Settlement Date,Failure Reason",
      'SUCCESSFUL,PAYMENT,EWALLET,OVO,,IDR,100000,,,IDR,2000,220,0,IDR,97780,CREDIT,ORDER-1001,xnd_synthetic_txn_001,synthetic_product_001,,,2026-12-30T10:00:00Z,2026-12-30T10:01:15Z,+0000,"Synthetic successful payment, settled",SETTLED,2026-12-30T10:05:00Z,,',
      'SUCCESSFUL,PAYMENT,QR_CODE,QRIS,,IDR,250000,,,IDR,5000,550,0,IDR,244450,CREDIT,ORDER-1002,xnd_synthetic_txn_002,synthetic_product_002,,,2026-12-30T11:00:00Z,2026-12-30T11:02:00Z,+0000,"Synthetic successful payment, settlement pending",PENDING,,2026-12-31T00:00:00Z,',
      "",
    ].join("\n");
    const xenditPreview = await firstAgent.post(`${importPath}/preview`)
      .set({
        ...importHeaders,
        "X-Import-Source": "XENDIT",
        "X-Import-File-Name": "xendit-transactions-synthetic.csv",
        "Idempotency-Key": `xendit-${randomUUID()}`,
      })
      .send(xenditCsv);
    assert.equal(xenditPreview.status, 201);
    assert.equal(xenditPreview.body.data.rowCount, 2);
    assert.equal(xenditPreview.body.data.acceptedCount, 2);
    const xenditBatchId = xenditPreview.body.data.id as string;
    const xenditRows = await firstAgent.get(`${importPath}/${xenditBatchId}/rows`);
    assert.equal(xenditRows.status, 200);
    assert.equal(xenditRows.body.data[0].canonicalData.transactionStatus, "SUCCESSFUL");
    assert.equal(xenditRows.body.data[0].canonicalData.settlementStatus, "SETTLED");
    assert.equal(xenditRows.body.data[1].canonicalData.settlementStatus, "PENDING");
    const xenditConfirmed = await firstAgent.post(importPath + "/" + xenditBatchId + "/confirm").set({ Origin: trustedOrigin });
    assert.equal(xenditConfirmed.status, 200);
    assert.equal(xenditConfirmed.body.data.persistedCount, 2);
    const matchingRunResponse = await firstAgent.post("/api/reconciliations/" + reconciliationAId + "/matching-runs").set({ Origin: trustedOrigin });
    assert.equal(matchingRunResponse.status, 201);
    assert.equal(matchingRunResponse.body.data.posTransactionCount, 1);
    assert.equal(matchingRunResponse.body.data.xenditTransactionCount, 2);
    assert.equal(matchingRunResponse.body.data.discrepancyCount, 1);
    assert.equal(matchingRunResponse.body.data.unmatchedCount, 1);
    const matchingRunId = matchingRunResponse.body.data.id as string;
    const matchingResults = await firstAgent.get("/api/reconciliations/" + reconciliationAId + "/matching-runs/" + matchingRunId + "/results");
    assert.equal(matchingResults.status, 200);
    assert.equal(matchingResults.body.pagination.total, 2);
    assert.deepEqual(matchingResults.body.data.map((item: { status: string }) => item.status).sort(), ["DISCREPANCY", "UNMATCHED"]);
    const matchingHistory = await firstAgent.get("/api/reconciliations/" + reconciliationAId + "/matching-runs");
    assert.equal(matchingHistory.status, 200);
    assert.equal(matchingHistory.body.data.length, 1);
    const discrepancyResult = matchingResults.body.data.find((item: { status: string }) => item.status === "DISCREPANCY");
    assert.ok(discrepancyResult);
    const caseCreated = await firstAgent.post("/api/reconciliations/" + reconciliationAId + "/investigations")
      .set({ Origin: trustedOrigin }).send({ matchResultId: discrepancyResult.id });
    assert.equal(caseCreated.status, 201);
    const caseId = caseCreated.body.data.id as string;
    const noteAdded = await firstAgent.post("/api/reconciliations/" + reconciliationAId + "/investigations/" + caseId + "/notes")
      .set({ Origin: trustedOrigin }).send({ note: "Memeriksa perbedaan nominal terhadap bukti POS." });
    assert.equal(noteAdded.status, 201);
    const statusChanged = await firstAgent.patch("/api/reconciliations/" + reconciliationAId + "/investigations/" + caseId + "/status")
      .set({ Origin: trustedOrigin }).send({ status: "UNDER_INVESTIGATION" });
    assert.equal(statusChanged.status, 200);
    const resolved = await firstAgent.post("/api/reconciliations/" + reconciliationAId + "/investigations/" + caseId + "/resolve")
      .set({ Origin: trustedOrigin }).send({ resolutionCode: "AMOUNT_DIFFERENCE_CONFIRMED", note: "Perbedaan nominal dikonfirmasi melalui bukti transaksi sumber." });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.body.data.status, "RESOLVED");

    const noteAfterResolution = await firstAgent
      .post("/api/reconciliations/" + reconciliationAId + "/investigations/" + caseId + "/notes")
      .set({ Origin: trustedOrigin })
      .send({ note: "This note must be rejected after the case is resolved." });
    assert.equal(noteAfterResolution.status, 409);
    assert.equal(noteAfterResolution.body.error.code, "INVESTIGATION_ALREADY_RESOLVED");

    const caseDetail = await firstAgent.get("/api/reconciliations/" + reconciliationAId + "/investigations/" + caseId);
    assert.equal(caseDetail.status, 200);
    assert.equal(caseDetail.body.data.events.length, 4);
    assert.equal(caseDetail.body.data.events[3].eventType, "RESOLVED");
    const reportSummary = await firstAgent.get("/api/reconciliations/" + reconciliationAId + "/reports/summary");
    assert.equal(reportSummary.status, 200);
    assert.equal(reportSummary.body.data.totalTransactions, 3);
    assert.equal(reportSummary.body.data.latestMatchingRun.discrepancyCount, 1);
    assert.ok(reportSummary.body.data.totals.some((row: { source: string; currency: string; totalAmount: string }) => row.source === "POS" && row.currency === "IDR" && row.totalAmount === "1234.560"));
    const transactionCsv = await firstAgent.get("/api/reconciliations/" + reconciliationAId + "/reports/transactions.csv");
    assert.equal(transactionCsv.status, 200);
    assert.match(String(transactionCsv.headers["content-type"] ?? ""), /text\/csv/);
    assert.match(transactionCsv.text, /1234.560/);
    assert.match(transactionCsv.text, /ORDER-1001/);

    await assert.rejects(
      prisma.investigationEvent.update({ where: { id: caseDetail.body.data.events[0].id }, data: { note: "tamper" } }),
      /append-only/,
    );




    const importHistory = await firstAgent.get(importPath);
    assert.equal(importHistory.status, 200);
    assert.equal(importHistory.body.data.length, 2); 
    const expiredBatch = await prisma.importBatch.create({ data: {
      reconciliationId: reconciliationAId, source: "POS", status: "PREVIEW_READY",
      originalFileName: "expired-preview.csv", fileSha256: randomUUID().replace(/-/g, ""),
      rowCount: 0, acceptedCount: 0, reviewCount: 0, rejectedCount: 0,
      expiresAt: new Date(Date.now() - 60_000),
    } });
    const expiredConfirmation = await firstAgent.post(importPath + "/" + expiredBatch.id + "/confirm").set({ Origin: trustedOrigin });
    assert.equal(expiredConfirmation.status, 410);
    assert.equal((await prisma.importBatch.findUnique({ where: { id: expiredBatch.id } }))?.status, "EXPIRED");

    const emptyBatch = await prisma.importBatch.create({ data: {
      reconciliationId: reconciliationAId, source: "POS", status: "PREVIEW_READY",
      originalFileName: "empty-preview.csv", fileSha256: randomUUID().replace(/-/g, ""),
      rowCount: 0, acceptedCount: 0, reviewCount: 0, rejectedCount: 0,
      expiresAt: new Date(Date.now() + 60_000),
    } });
    const emptyConfirmation = await firstAgent.post(importPath + "/" + emptyBatch.id + "/confirm").set({ Origin: trustedOrigin });
    assert.equal(emptyConfirmation.status, 422);
    assert.equal((await prisma.importBatch.findUnique({ where: { id: emptyBatch.id } }))?.status, "PREVIEW_READY");






    const crossWorkspaceReport = await secondAgent.get("/api/reconciliations/" + reconciliationAId + "/reports/summary");
    assert.equal(crossWorkspaceReport.status, 404);

    const crossWorkspaceInvestigation = await secondAgent
      .get("/api/reconciliations/" + reconciliationAId + "/investigations")
      .set({ Origin: trustedOrigin });
    assert.equal(crossWorkspaceInvestigation.status, 404);

    const crossWorkspaceMatching = await secondAgent
      .post("/api/reconciliations/" + reconciliationAId + "/matching-runs")
      .set({ Origin: trustedOrigin });
    assert.equal(crossWorkspaceMatching.status, 404);



    const crossWorkspaceConfirm = await secondAgent
      .post("/api/reconciliations/" + reconciliationAId + "/imports/" + importBatchId + "/confirm")
      .set({ Origin: trustedOrigin });
    assert.equal(crossWorkspaceConfirm.status, 404);

    const crossWorkspaceImportRead = await secondAgent
      .get(`/api/reconciliations/${reconciliationAId}/imports/${importBatchId}`);
    assert.equal(crossWorkspaceImportRead.status, 404);

    const listA = await firstAgent.get("/api/reconciliations");
    assert.equal(listA.status, 200);
    assert.deepEqual(listA.body.data.map((row: { id: string }) => row.id), [reconciliationAId]);

    const crossWorkspaceRead = await firstAgent.get(`/api/reconciliations/${reconciliationBId}`);
    assert.equal(crossWorkspaceRead.status, 404);

    const forgedWorkspaceCreate = await firstAgent.post("/api/reconciliations")
      .set("Origin", trustedOrigin)
      .send({ name: "Forged workspace", workspaceId: secondWorkspaceId });
    assert.equal(forgedWorkspaceCreate.status, 400);

    // Workspace identifiers supplied by a caller are not used to select the
    // authenticated workspace; identity comes from the server-side session.
    const forgedWorkspaceSelection = await firstAgent
      .get("/api/auth/me")
      .query({ workspaceId: secondWorkspaceId });
    assert.equal(forgedWorkspaceSelection.status, 200);
    assert.equal(forgedWorkspaceSelection.body.workspace.id, firstWorkspaceId);

    const missingOrigin = await request(app)
      .post("/api/auth/login")
      .send({ email: firstEmail, password: firstPassword });
    assert.equal(missingOrigin.status, 403);

    const wrongOrigin = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://attacker.example")
      .send({ email: firstEmail, password: firstPassword });
    assert.equal(wrongOrigin.status, 403);

    const loginAgent = request.agent(app);
    const login = await loginAgent
      .post("/api/auth/login")
      .set("Origin", trustedOrigin)
      .send({ email: firstEmail, password: firstPassword });
    assert.equal(login.status, 200);
    assert.equal(login.body.workspace.id, firstWorkspaceId);

    const logout = await firstAgent
      .post("/api/auth/logout")
      .set("Origin", trustedOrigin);
    assert.equal(logout.status, 204);

    const afterLogout = await firstAgent.get("/api/auth/me");
    assert.equal(afterLogout.status, 401);

    // Database-level tenant boundary: a transaction cannot claim reconciliation
    // A while referencing an import batch owned by reconciliation B.
    const workspaceA = await prisma.workspace.create({ data: { name: "Tenant A" } });
    const workspaceB = await prisma.workspace.create({ data: { name: "Tenant B" } });
    const reconciliationA = await prisma.reconciliation.create({
      data: { workspaceId: workspaceA.id, name: "Reconciliation A" },
    });
    const reconciliationB = await prisma.reconciliation.create({
      data: { workspaceId: workspaceB.id, name: "Reconciliation B" },
    });
    const batchA = await prisma.importBatch.create({
      data: {
        reconciliationId: reconciliationA.id,
        source: "POS",
        originalFileName: "tenant-a.csv",
        fileSha256: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      },
    });
    const batchB = await prisma.importBatch.create({
      data: {
        reconciliationId: reconciliationB.id,
        source: "POS",
        originalFileName: "tenant-b.csv",
        fileSha256: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      },
    });
    await assert.rejects(prisma.transaction.create({
      data: {
        reconciliationId: reconciliationA.id,
        importBatchId: batchB.id,
        source: "POS",
        currency: "IDR",
        amountMinor: 1000n,
        rawData: {},
      },
    }));
    const transactionA = await prisma.transaction.create({
      data: {
        reconciliationId: reconciliationA.id,
        importBatchId: batchA.id,
        source: "POS",
        currency: "IDR",
        amountMinor: 1000n,
        rawData: {},
      },
    });
    const transactionB = await prisma.transaction.create({
      data: {
        reconciliationId: reconciliationB.id,
        importBatchId: batchB.id,
        source: "POS",
        currency: "IDR",
        amountMinor: 1000n,
        rawData: {},
      },
    });
    await assert.rejects(prisma.matchResult.create({
      data: {
        reconciliationId: reconciliationA.id,
        posTransactionId: transactionB.id,
        status: "MATCHED",
        ruleVersion: "test-v1",
        evidence: {},
      },
    }));
    const validMatch = await prisma.matchResult.create({
      data: {
        reconciliationId: reconciliationA.id,
        posTransactionId: transactionA.id,
        status: "UNMATCHED",
        ruleVersion: "test-v1",
        evidence: {},
      },
    });
    assert.equal(validMatch.reconciliationId, reconciliationA.id);
  } finally {
    await cleanDatabase();
  }
});

test.after(async () => { await cleanupPrisma.$disconnect(); });
