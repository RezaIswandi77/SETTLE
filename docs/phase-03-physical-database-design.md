# Phase 03.1.2 — Physical Database Design

Status: implemented on `feature/settle-foundation`; validation is pending GitHub Actions.

## Scope

This change adds the physical persistence contract for import preview staging and replaces the incomplete transaction money/time representation. It does not implement upload, preview, or confirmation services and does not deploy or apply a migration to production.

## Decisions

### Import batch lifecycle

The database enum is now `RECEIVED`, `PREVIEW_READY`, `COMMITTED`, `FAILED`, and `EXPIRED`. The migration renames the four existing values in place and adds `EXPIRED`, preserving existing batch status meanings.

### Idempotency

`idempotencyKey` and `requestFingerprint` are nullable in the physical schema to allow existing batch records to survive the migration. New import application code must require both for new requests. A PostgreSQL unique constraint on `(reconciliationId, idempotencyKey)` prevents duplicate non-null keys within one reconciliation; PostgreSQL permits multiple null values.

### Staging rows

`ImportRow` stores the source row number, outcome, raw source data, canonical JSON snapshot, and diagnostics. The unique key `(importBatchId, rowNumber)` makes row numbering stable and prevents duplicate staging rows. JSON is a snapshot, not the canonical relational transaction store.

### Canonical transaction persistence

The old `currency`, `amountMinor`, `kind`, `paymentStatus`, and `occurredAt` fields are retained as nullable deprecated compatibility fields so existing transaction records are not destroyed. New canonical writes use the replacement fields below. The replacement preserves:

- Source and provider identifiers.
- Transaction kind, payment status, and settlement status as separate source semantics.
- Amount, converted amount, fee, fee VAT, withholding tax, and net amount as independent money groups.
- Currency, normalized decimal text, and original raw amount text for each money group.
- Created, payment, settlement, and estimated settlement timestamps as source text.
- Source timezone and complete raw source evidence.

Money values use PostgreSQL `TEXT` and Prisma `String @db.Text`. This is deliberate: the current domain contract preserves decimal strings and does not yet define a currency exponent policy. The database rejects malformed normalized decimal strings but does not perform financial arithmetic.

Source timestamps remain text because the adapter currently preserves source strings and does not normalize timezone-less timestamps. A later time-normalization policy may add derived timestamp columns without discarding original source values.

### Referential integrity

The transaction retains the composite foreign key to `(ImportBatch.id, ImportBatch.reconciliationId)`. This prevents a transaction from pointing to a batch in another reconciliation. MatchResult's existing composite transaction relationships remain intact.

### Counters

Batch counters include accepted, review, and rejected. PostgreSQL check constraints enforce non-negative values and the counter sum for new/updated rows. They are marked `NOT VALID` so migration is not blocked by potentially inconsistent historical rows. This is a deliberate compatibility tradeoff: legacy rows must be audited before a later migration validates the constraints. New application code must derive counts from persisted ImportRow outcomes, not from client input.

### Expiration

`expiresAt` is nullable at the database layer for compatibility with existing batches. New preview creation must set it. The proposed 24-hour lifetime remains a configurable product default, not a hard-coded database policy.

## Migration

Migration: `20270102100000_import_preview_staging`

It:
1. Renames the ImportStatus enum values and adds EXPIRED.
2. Adds idempotency, mapping, review, expiry, commit, and update metadata to ImportBatch.
3. Creates ImportRow with row uniqueness and foreign key.
4. Replaces the lossy Transaction fields with complete canonical money and source-time fields.
5. Adds indexes and database checks.

The migration is additive to the migration history and does not rewrite the initial migration. It has not been run against production.

## Integration test coverage

`apps/api/test/import-schema.integration.test.mjs` verifies against PostgreSQL:
- Canonical decimal text round-trips without precision loss.
- Row number uniqueness.
- Reconciliation-scoped idempotency uniqueness.
- Batch counter sum constraint.
- Composite transaction-to-batch/reconciliation integrity.

CI now runs this test after applying migrations to its ephemeral PostgreSQL 17 service.

## Explicitly not implemented

- Import upload and file streaming endpoint.
- Adapter orchestration and staging service.
- Preview pagination endpoint.
- Atomic confirmation and concurrency handling.
- Expiry transition/cleanup worker.
- Real POS/Xendit file compatibility validation.
- Currency exponent registry or minor-unit arithmetic.
- Matching and investigation logic.

## Validation status

The schema, migration, integration test, and CI workflow are committed. The CI run must complete successfully before this phase can be called validated. No claim of local Prisma validation, PostgreSQL execution, or test success is made before that result is observed.
