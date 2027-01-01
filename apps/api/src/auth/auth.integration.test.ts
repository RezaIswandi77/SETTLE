import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import request from "supertest";
import { prisma } from "../lib/prisma.js";
import { app } from "../app.js";

const trustedOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";

async function cleanDatabase() {
  await prisma.investigationNote.deleteMany();
  await prisma.matchResult.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.importBatch.deleteMany();
  await prisma.reconciliation.deleteMany();
  await prisma.session.deleteMany();
  await prisma.workspaceMember.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.user.deleteMany();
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
