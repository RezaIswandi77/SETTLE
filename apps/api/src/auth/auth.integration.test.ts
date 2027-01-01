import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import request from "supertest";
import { prisma } from "../../lib/prisma.js";
import { app } from "../../app.js";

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
    assert.match(registered.headers["set-cookie"]?.join(";") ?? "", /settle_session=/);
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
    const batchB = await prisma.importBatch.create({
      data: {
        reconciliationId: reconciliationB.id,
        source: "POS",
        originalFileName: "tenant-b.csv",
        fileSha256: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      },
    });

    await assert.rejects(
      prisma.transaction.create({
        data: {
          reconciliationId: reconciliationA.id,
          importBatchId: batchB.id,
          source: "POS",
          currency: "IDR",
          amountMinor: 1000n,
          rawData: {},
        },
      }),
    );
  } finally {
    await cleanDatabase();
  }
});
