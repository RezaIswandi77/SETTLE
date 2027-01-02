-- Initial schema for SETTLE.
CREATE TYPE "ImportSource" AS ENUM ('POS', 'XENDIT');
CREATE TYPE "ImportStatus" AS ENUM ('PENDING', 'VALIDATED', 'COMPLETED', 'FAILED');
CREATE TYPE "TransactionKind" AS ENUM ('SALE', 'PAYMENT', 'REFUND', 'REVERSAL', 'FEE', 'TAX', 'OTHER');
CREATE TYPE "MatchStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'DISCREPANCY', 'AMBIGUOUS');
CREATE TYPE "InvestigationStatus" AS ENUM ('OPEN', 'UNDER_INVESTIGATION', 'RESOLVED');

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Session" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Workspace" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "WorkspaceMember" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Reconciliation" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Reconciliation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ImportBatch" (
  "id" TEXT NOT NULL,
  "reconciliationId" TEXT NOT NULL,
  "source" "ImportSource" NOT NULL,
  "status" "ImportStatus" NOT NULL DEFAULT 'PENDING',
  "originalFileName" TEXT NOT NULL,
  "fileSha256" TEXT NOT NULL,
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "acceptedCount" INTEGER NOT NULL DEFAULT 0,
  "rejectedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Transaction" (
  "id" TEXT NOT NULL,
  "reconciliationId" TEXT NOT NULL,
  "importBatchId" TEXT NOT NULL,
  "source" "ImportSource" NOT NULL,
  "sourceRecordId" TEXT,
  "reference" TEXT,
  "currency" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "kind" "TransactionKind" NOT NULL DEFAULT 'OTHER',
  "paymentStatus" TEXT,
  "settlementStatus" TEXT,
  "occurredAt" TIMESTAMP(3),
  "sourceTimezone" TEXT,
  "rawData" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "MatchResult" (
  "id" TEXT NOT NULL,
  "reconciliationId" TEXT NOT NULL,
  "posTransactionId" TEXT,
  "xenditTransactionId" TEXT,
  "status" "MatchStatus" NOT NULL,
  "ruleVersion" TEXT NOT NULL,
  "evidence" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MatchResult_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "InvestigationNote" (
  "id" TEXT NOT NULL,
  "matchResultId" TEXT NOT NULL,
  "status" "InvestigationStatus" NOT NULL DEFAULT 'OPEN',
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvestigationNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");
CREATE INDEX "Session_userId_expiresAt_idx" ON "Session"("userId", "expiresAt");
CREATE UNIQUE INDEX "WorkspaceMember_userId_workspaceId_key" ON "WorkspaceMember"("userId", "workspaceId");
CREATE INDEX "WorkspaceMember_workspaceId_idx" ON "WorkspaceMember"("workspaceId");
CREATE INDEX "Reconciliation_workspaceId_createdAt_idx" ON "Reconciliation"("workspaceId", "createdAt");
CREATE UNIQUE INDEX "ImportBatch_reconciliationId_source_fileSha256_key" ON "ImportBatch"("reconciliationId", "source", "fileSha256");
CREATE UNIQUE INDEX "ImportBatch_id_reconciliationId_key" ON "ImportBatch"("id", "reconciliationId");
CREATE INDEX "ImportBatch_reconciliationId_createdAt_idx" ON "ImportBatch"("reconciliationId", "createdAt");
CREATE INDEX "Transaction_reconciliationId_source_reference_idx" ON "Transaction"("reconciliationId", "source", "reference");
CREATE INDEX "Transaction_importBatchId_idx" ON "Transaction"("importBatchId");
CREATE INDEX "MatchResult_reconciliationId_status_idx" ON "MatchResult"("reconciliationId", "status");
CREATE INDEX "InvestigationNote_matchResultId_createdAt_idx" ON "InvestigationNote"("matchResultId", "createdAt");

ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Reconciliation" ADD CONSTRAINT "Reconciliation_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_reconciliationId_fkey"
  FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Composite FK prevents a transaction from referencing a batch belonging to another reconciliation.
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_importBatchId_reconciliationId_fkey"
  FOREIGN KEY ("importBatchId", "reconciliationId")
  REFERENCES "ImportBatch"("id", "reconciliationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_reconciliationId_fkey"
  FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_posTransactionId_fkey"
  FOREIGN KEY ("posTransactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_xenditTransactionId_fkey"
  FOREIGN KEY ("xenditTransactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvestigationNote" ADD CONSTRAINT "InvestigationNote_matchResultId_fkey"
  FOREIGN KEY ("matchResultId") REFERENCES "MatchResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Composite transaction identity lets MatchResult prove that linked rows belong
-- to the same reconciliation, not merely that each transaction ID exists.
CREATE UNIQUE INDEX "Transaction_id_reconciliationId_key"
  ON "Transaction"("id", "reconciliationId");

ALTER TABLE "MatchResult" DROP CONSTRAINT "MatchResult_posTransactionId_fkey";
ALTER TABLE "MatchResult" DROP CONSTRAINT "MatchResult_xenditTransactionId_fkey";

ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_posTransactionId_reconciliationId_fkey"
  FOREIGN KEY ("posTransactionId", "reconciliationId")
  REFERENCES "Transaction"("id", "reconciliationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_xenditTransactionId_reconciliationId_fkey"
  FOREIGN KEY ("xenditTransactionId", "reconciliationId")
  REFERENCES "Transaction"("id", "reconciliationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
