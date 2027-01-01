-- Phase 03.1.2: import preview staging and complete canonical transaction persistence.
-- Existing enum values are renamed in-place so existing batch records retain their meaning.
ALTER TYPE "ImportStatus" RENAME VALUE 'PENDING' TO 'RECEIVED';
ALTER TYPE "ImportStatus" RENAME VALUE 'VALIDATED' TO 'PREVIEW_READY';
ALTER TYPE "ImportStatus" RENAME VALUE 'COMPLETED' TO 'COMMITTED';
ALTER TYPE "ImportStatus" ADD VALUE 'EXPIRED';

CREATE TYPE "ImportRowOutcome" AS ENUM ('ACCEPTED', 'NEEDS_REVIEW', 'REJECTED');

ALTER TABLE "ImportBatch"
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "requestFingerprint" TEXT,
  ADD COLUMN "mappingVersion" TEXT,
  ADD COLUMN "reviewCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "committedAt" TIMESTAMP(3),
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "ImportBatch_reconciliationId_idempotencyKey_key"
  ON "ImportBatch"("reconciliationId", "idempotencyKey");
CREATE INDEX "ImportBatch_reconciliationId_status_createdAt_idx"
  ON "ImportBatch"("reconciliationId", "status", "createdAt");

CREATE TABLE "ImportRow" (
  "id" TEXT NOT NULL,
  "importBatchId" TEXT NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "outcome" "ImportRowOutcome" NOT NULL,
  "rawData" JSONB NOT NULL,
  "canonicalData" JSONB,
  "diagnostics" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ImportRow_importBatchId_rowNumber_key"
  ON "ImportRow"("importBatchId", "rowNumber");
CREATE INDEX "ImportRow_importBatchId_outcome_rowNumber_idx"
  ON "ImportRow"("importBatchId", "outcome", "rowNumber");

ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_importBatchId_fkey"
  FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve each canonical money dimension independently. TEXT is intentional:
-- no currency exponent is assumed and no binary floating-point conversion occurs.
-- Keep legacy fields nullable for backward compatibility with existing records.
-- New canonical writes use the explicit fields added below.
ALTER TABLE "Transaction"
  ALTER COLUMN "currency" DROP NOT NULL,
  ALTER COLUMN "amountMinor" DROP NOT NULL,
  ALTER COLUMN "kind" DROP NOT NULL,
  ALTER COLUMN "kind" DROP DEFAULT,
  ADD COLUMN "providerTransactionId" TEXT,
  ADD COLUMN "providerProductId" TEXT,
  ADD COLUMN "transactionKind" TEXT,
  ADD COLUMN "transactionStatus" TEXT,
  ADD COLUMN "amountCurrency" TEXT,
  ADD COLUMN "amountDecimal" TEXT,
  ADD COLUMN "amountRaw" TEXT,
  ADD COLUMN "convertedCurrency" TEXT,
  ADD COLUMN "convertedDecimal" TEXT,
  ADD COLUMN "convertedRaw" TEXT,
  ADD COLUMN "feeCurrency" TEXT,
  ADD COLUMN "feeDecimal" TEXT,
  ADD COLUMN "feeRaw" TEXT,
  ADD COLUMN "feeVatCurrency" TEXT,
  ADD COLUMN "feeVatDecimal" TEXT,
  ADD COLUMN "feeVatRaw" TEXT,
  ADD COLUMN "withholdingTaxCurrency" TEXT,
  ADD COLUMN "withholdingTaxDecimal" TEXT,
  ADD COLUMN "withholdingTaxRaw" TEXT,
  ADD COLUMN "netAmountCurrency" TEXT,
  ADD COLUMN "netAmountDecimal" TEXT,
  ADD COLUMN "netAmountRaw" TEXT,
  ADD COLUMN "sourceCreatedAt" TEXT,
  ADD COLUMN "sourcePaymentAt" TEXT,
  ADD COLUMN "sourceSettlementAt" TEXT,
  ADD COLUMN "sourceEstimatedSettlementAt" TEXT;

CREATE INDEX "Transaction_reconciliationId_providerTransactionId_idx"
  ON "Transaction"("reconciliationId", "providerTransactionId");

-- These checks are NOT VALID to avoid making migration success depend on the
-- historical counter quality of pre-existing batches. PostgreSQL enforces them
-- for new rows and any updated rows; a later data-audit can validate old rows.
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_nonnegative_counts_check"
  CHECK (
    "rowCount" >= 0 AND "acceptedCount" >= 0 AND
    "reviewCount" >= 0 AND "rejectedCount" >= 0
  ) NOT VALID;

ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_counter_sum_check"
  CHECK ("rowCount" = "acceptedCount" + "reviewCount" + "rejectedCount")
  NOT VALID;

ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_positive_row_number_check"
  CHECK ("rowNumber" > 0);

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_amount_decimal_format_check"
  CHECK (
    ("amountDecimal" IS NULL OR "amountDecimal" ~ '^-?[0-9]+(\.[0-9]+)?$') AND
    ("convertedDecimal" IS NULL OR "convertedDecimal" ~ '^-?[0-9]+(\.[0-9]+)?$') AND
    ("feeDecimal" IS NULL OR "feeDecimal" ~ '^-?[0-9]+(\.[0-9]+)?$') AND
    ("feeVatDecimal" IS NULL OR "feeVatDecimal" ~ '^-?[0-9]+(\.[0-9]+)?$') AND
    ("withholdingTaxDecimal" IS NULL OR "withholdingTaxDecimal" ~ '^-?[0-9]+(\.[0-9]+)?$') AND
    ("netAmountDecimal" IS NULL OR "netAmountDecimal" ~ '^-?[0-9]+(\.[0-9]+)?$')
  );
