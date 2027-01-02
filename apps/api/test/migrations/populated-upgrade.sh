#!/usr/bin/env bash
set -euo pipefail

: "${MIGRATION_DATABASE_URL:?MIGRATION_DATABASE_URL must point to the migration-owner database}"

# The CI URL includes Prisma's schema query parameter; libpq/psql does not need it.
maintenance_url="${MIGRATION_DATABASE_URL%%\?*}"
rehearsal_url="${maintenance_url%/*}/settle_rehearsal"

psql "$maintenance_url" -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS settle_rehearsal WITH (FORCE)'
psql "$maintenance_url" -v ON_ERROR_STOP=1 -c 'CREATE DATABASE settle_rehearsal'

migration_dir="apps/api/prisma/migrations"
initial="$migration_dir/20270101000000_initial/migration.sql"
psql "$rehearsal_url" -v ON_ERROR_STOP=1 -f "$initial"

# Seed data using the original schema, before any subsequent migration runs.
psql "$rehearsal_url" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO "User" ("id", "email", "passwordHash", "updatedAt")
VALUES ('legacy-user-1', 'legacy@example.test', 'not-a-real-login-hash', CURRENT_TIMESTAMP);
INSERT INTO "Workspace" ("id", "name", "updatedAt")
VALUES ('legacy-workspace-1', 'Legacy workspace', CURRENT_TIMESTAMP);
INSERT INTO "WorkspaceMember" ("id", "userId", "workspaceId")
VALUES ('legacy-membership-1', 'legacy-user-1', 'legacy-workspace-1');
INSERT INTO "Reconciliation" ("id", "workspaceId", "name", "updatedAt")
VALUES ('legacy-reconciliation-1', 'legacy-workspace-1', 'Legacy reconciliation', CURRENT_TIMESTAMP);
INSERT INTO "ImportBatch" (
  "id", "reconciliationId", "source", "status", "originalFileName",
  "fileSha256", "rowCount", "acceptedCount", "rejectedCount"
) VALUES (
  'legacy-batch-1', 'legacy-reconciliation-1', 'POS', 'COMPLETED',
  'legacy-pos.csv', repeat('a', 64), 1, 1, 0
);
INSERT INTO "Transaction" (
  "id", "reconciliationId", "importBatchId", "source", "sourceRecordId",
  "reference", "currency", "amountMinor", "kind", "paymentStatus",
  "settlementStatus", "rawData"
) VALUES (
  'legacy-transaction-1', 'legacy-reconciliation-1', 'legacy-batch-1',
  'POS', 'legacy-source-1', 'LEGACY-ORDER-1', 'IDR', 123456,
  'PAYMENT', 'SUCCESSFUL', 'SETTLED', '{"origin":"pre-canonical-schema"}'::jsonb
);
SQL

# Apply the rest of the historical migrations in their actual order.
for migration in "$migration_dir"/*/migration.sql; do
  [[ "$migration" == "$initial" ]] && continue
  psql "$rehearsal_url" -v ON_ERROR_STOP=1 -f "$migration"
done

# Assert that the upgrade preserved legacy records and did not invent canonical money.
psql "$rehearsal_url" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  batch_status text;
  legacy_amount bigint;
  legacy_currency text;
  canonical_amount text;
  legacy_kind text;
  transaction_count bigint;
BEGIN
  SELECT "status"::text INTO batch_status
  FROM "ImportBatch" WHERE "id" = 'legacy-batch-1';
  IF batch_status IS DISTINCT FROM 'COMMITTED' THEN
    RAISE EXCEPTION 'Legacy batch status was not preserved: %', batch_status;
  END IF;

  SELECT "amountMinor", "currency", "amountDecimal", "kind"::text
    INTO legacy_amount, legacy_currency, canonical_amount, legacy_kind
  FROM "Transaction" WHERE "id" = 'legacy-transaction-1';

  IF legacy_amount IS DISTINCT FROM 123456
    OR legacy_currency IS DISTINCT FROM 'IDR'
    OR legacy_kind IS DISTINCT FROM 'PAYMENT'
    OR canonical_amount IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy transaction changed unexpectedly: amountMinor=%, currency=%, amountDecimal=%, kind=%',
      legacy_amount, legacy_currency, canonical_amount, legacy_kind;
  END IF;

  SELECT count(*) INTO transaction_count
  FROM "Transaction" WHERE "reconciliationId" = 'legacy-reconciliation-1';
  IF transaction_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one preserved legacy transaction, got %', transaction_count;
  END IF;
END $$;
SQL

echo "Populated-database migration rehearsal passed."
