# Phase 03.3 — Import Confirmation & Canonical Persistence

## Scope

Promote accepted staged import rows into canonical Transaction records. Preview is not a financial ledger write; explicit confirmation is required.

## Contract

- Only ImportBatch with status PREVIEW_READY and a future expiresAt can be confirmed.
- A conditional PREVIEW_READY → COMMITTED update is the concurrency gate.
- The state transition and canonical Transaction inserts run in one PostgreSQL transaction. Any insert/validation failure rolls back both.
- Only ACCEPTED rows are persisted. NEEDS_REVIEW and REJECTED remain attached to the batch as staging evidence.
- A batch with zero ACCEPTED rows returns 422 and remains PREVIEW_READY.
- Expired batches transition to EXPIRED and confirmation returns 410.
- Repeated or concurrent confirmation is idempotent: one request writes transactions; subsequent requests return the committed result without duplicate inserts.
- Canonical decimal text, currency, raw amount, source timestamps, source timezone, provider IDs, statuses, and raw source data are preserved.
- Legacy amountMinor/currency/kind compatibility fields remain null for new canonical writes. No 2-decimal exponent is assumed.
- Complete POS mapping configuration is stored in ImportBatch.mappingConfig. Xendit batches store adapter identity/version metadata.

## API

`POST /api/reconciliations/:reconciliationId/imports/:batchId/confirm`

Success returns batch ID, COMMITTED status, persisted row count, commit timestamp, and a replay indicator. The endpoint is workspace-scoped.

## Expiry

Expired PREVIEW_READY batches are lazily transitioned to EXPIRED when history, batch detail, or confirmation is requested. There is no background scheduler/cleanup worker in this MVP.

## Verification

Integration coverage includes:
- exact decimal/currency/source timestamp persistence;
- mapping snapshot persistence;
- concurrent confirmation and duplicate prevention;
- zero-accepted batch rejection;
- expired batch rejection;
- cross-workspace access denial.

CI validates migration against a clean PostgreSQL 17 database. This does not replace an upgrade rehearsal against a production-like existing dataset.


## Retry and duplicate-file policy (integrity hardening)

- A file fingerprint already committed for the same reconciliation and source cannot be committed again. PostgreSQL enforces this with a partial unique index restricted to `COMMITTED` batches.
- An identical file plus identical request fingerprint cannot create a second active preview; the existing preview is returned as a conflict reference.
- The same file may be previewed again while an earlier preview exists if the request fingerprint differs (for example, a corrected POS mapping). Expired/failed previews do not reserve the file fingerprint.
- Confirmation remains atomic. If two different previews for the same file race to commit, the partial unique index permits only one transaction to commit.
