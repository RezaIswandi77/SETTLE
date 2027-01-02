-- Phase 04: immutable matching run snapshots and per-run result uniqueness.
CREATE TYPE "MatchingRunStatus" AS ENUM ('COMPLETED');
CREATE TABLE "MatchingRun" (
  "id" TEXT NOT NULL,
  "reconciliationId" TEXT NOT NULL,
  "ruleVersion" TEXT NOT NULL,
  "status" "MatchingRunStatus" NOT NULL DEFAULT 'COMPLETED',
  "posTransactionCount" INTEGER NOT NULL,
  "xenditTransactionCount" INTEGER NOT NULL,
  "matchedCount" INTEGER NOT NULL,
  "unmatchedCount" INTEGER NOT NULL,
  "discrepancyCount" INTEGER NOT NULL,
  "ambiguousCount" INTEGER NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MatchingRun_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "MatchResult" ADD COLUMN "matchingRunId" TEXT;
CREATE INDEX "MatchingRun_reconciliationId_startedAt_idx" ON "MatchingRun"("reconciliationId", "startedAt");
CREATE UNIQUE INDEX "MatchResult_matchingRunId_posTransactionId_key" ON "MatchResult"("matchingRunId", "posTransactionId");
CREATE UNIQUE INDEX "MatchResult_matchingRunId_xenditTransactionId_key" ON "MatchResult"("matchingRunId", "xenditTransactionId");
CREATE INDEX "MatchResult_matchingRunId_status_idx" ON "MatchResult"("matchingRunId", "status");
ALTER TABLE "MatchingRun" ADD CONSTRAINT "MatchingRun_reconciliationId_fkey"
  FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_matchingRunId_fkey"
  FOREIGN KEY ("matchingRunId") REFERENCES "MatchingRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
