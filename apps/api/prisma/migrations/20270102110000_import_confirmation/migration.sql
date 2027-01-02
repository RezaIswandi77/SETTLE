-- Phase 03.3: reproducible mapping snapshot and atomic import confirmation.
ALTER TABLE "ImportBatch" ADD COLUMN "mappingConfig" JSONB;
