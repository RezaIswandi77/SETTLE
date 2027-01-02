-- Integrity hardening: retryable previews, tenant-safe matching runs, and append-only audit.
DROP INDEX IF EXISTS "ImportBatch_reconciliationId_source_fileSha256_key";
CREATE UNIQUE INDEX "ImportBatch_committed_file_unique"
  ON "ImportBatch" ("reconciliationId", "source", "fileSha256")
  WHERE "status" = 'COMMITTED';

ALTER TABLE "MatchingRun"
  ADD CONSTRAINT "MatchingRun_id_reconciliationId_key" UNIQUE ("id", "reconciliationId");
ALTER TABLE "MatchResult"
  ADD COLUMN "matchingRunReconciliationId" TEXT;
UPDATE "MatchResult" mr
SET "matchingRunReconciliationId" = run."reconciliationId"
FROM "MatchingRun" run
WHERE mr."matchingRunId" = run."id";
ALTER TABLE "MatchResult" DROP CONSTRAINT IF EXISTS "MatchResult_matchingRunId_fkey";
ALTER TABLE "MatchResult"
  ADD CONSTRAINT "MatchResult_matchingRun_tenant_check"
  CHECK ("matchingRunId" IS NULL OR "matchingRunReconciliationId" = "reconciliationId");
ALTER TABLE "MatchResult"
  ADD CONSTRAINT "MatchResult_matchingRunId_reconciliationId_fkey"
  FOREIGN KEY ("matchingRunId", "matchingRunReconciliationId")
  REFERENCES "MatchingRun" ("id", "reconciliationId")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TRIGGER "InvestigationEvent_no_truncate"
  BEFORE TRUNCATE ON "InvestigationEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_investigation_event_mutation"();
