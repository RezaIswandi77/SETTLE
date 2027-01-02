-- Phase 05: investigation cases with append-only audit events.
CREATE TYPE "InvestigationEventType" AS ENUM ('CREATED','STATUS_CHANGED','NOTE_ADDED','RESOLVED');
CREATE TYPE "InvestigationResolutionCode" AS ENUM (
  'DATA_ENTRY_ERROR','MISSING_PROVIDER_RECORD','DUPLICATE_SOURCE_RECORD',
  'AMOUNT_DIFFERENCE_CONFIRMED','PROVIDER_DELAY','REFUND_OR_REVERSAL','OTHER'
);
CREATE UNIQUE INDEX "MatchResult_id_reconciliationId_key" ON "MatchResult"("id","reconciliationId");
CREATE TABLE "InvestigationCase" (
  "id" TEXT NOT NULL,
  "reconciliationId" TEXT NOT NULL,
  "matchResultId" TEXT NOT NULL,
  "status" "InvestigationStatus" NOT NULL DEFAULT 'OPEN',
  "resolutionCode" "InvestigationResolutionCode",
  "resolutionNote" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "resolvedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InvestigationCase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InvestigationCase_matchResultId_key" ON "InvestigationCase"("matchResultId");
CREATE UNIQUE INDEX "InvestigationCase_matchResultId_reconciliationId_key" ON "InvestigationCase"("matchResultId","reconciliationId");
CREATE INDEX "InvestigationCase_reconciliationId_status_createdAt_idx" ON "InvestigationCase"("reconciliationId","status","createdAt");
CREATE TABLE "InvestigationEvent" (
  "id" TEXT NOT NULL,
  "investigationCaseId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "eventType" "InvestigationEventType" NOT NULL,
  "fromStatus" "InvestigationStatus",
  "toStatus" "InvestigationStatus",
  "note" TEXT,
  "resolutionCode" "InvestigationResolutionCode",
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvestigationEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InvestigationEvent_investigationCaseId_createdAt_idx" ON "InvestigationEvent"("investigationCaseId","createdAt");
CREATE INDEX "InvestigationEvent_actorUserId_createdAt_idx" ON "InvestigationEvent"("actorUserId","createdAt");
ALTER TABLE "InvestigationCase" ADD CONSTRAINT "InvestigationCase_reconciliationId_fkey"
  FOREIGN KEY ("reconciliationId") REFERENCES "Reconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvestigationCase" ADD CONSTRAINT "InvestigationCase_matchResultId_reconciliationId_fkey"
  FOREIGN KEY ("matchResultId","reconciliationId") REFERENCES "MatchResult"("id","reconciliationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvestigationCase" ADD CONSTRAINT "InvestigationCase_resolvedByUserId_fkey"
  FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InvestigationEvent" ADD CONSTRAINT "InvestigationEvent_investigationCaseId_fkey"
  FOREIGN KEY ("investigationCaseId") REFERENCES "InvestigationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvestigationEvent" ADD CONSTRAINT "InvestigationEvent_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "reject_investigation_event_mutation"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'InvestigationEvent is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "InvestigationEvent_append_only"
  BEFORE UPDATE OR DELETE ON "InvestigationEvent"
  FOR EACH ROW EXECUTE FUNCTION "reject_investigation_event_mutation"();
