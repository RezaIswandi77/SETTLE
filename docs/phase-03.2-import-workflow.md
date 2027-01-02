# Phase 03.2 — Import Inspect & Preview Workflow

**Status:** Implemented on feature/settle-foundation. GitHub Actions validation is tracked on the branch head.

## Scope

This phase connects the generic CSV parser, POS mapping engine, current Xendit Transactions Report adapter, authentication, workspace scope, and Phase 03 staging schema.

It delivers a usable upload → inspect → map → preview → inspect rows workflow. It does **not** confirm imports into the canonical Transaction table; that belongs to Phase 03.3.

## API

All endpoints are nested under:

    /api/reconciliations/:reconciliationId/imports

| Method | Path | Purpose |
|---|---|---|
| POST | /inspect | Parse upload and return headers, up to five sample rows, parser diagnostics, and metadata. Does not persist a batch. |
| POST | /preview | Parse and adapt the file, then atomically create ImportBatch and ImportRow staging records. |
| GET | / | Return the 20 most recent import batches for this reconciliation. |
| GET | /:batchId | Read one batch belonging to this reconciliation. |
| GET | /:batchId/rows | Read paginated staged rows; page size is capped at 100. Optional outcome filter: ACCEPTED, NEEDS_REVIEW, REJECTED. |

The parent reconciliation router authenticates requests. Every endpoint derives workspace scope from the authenticated server-side session and verifies that the reconciliation belongs to that workspace. Caller-supplied workspace identifiers are not used.

## Upload contract

The request body is raw CSV bytes. Supported content types are text/csv and application/octet-stream. Current upload limit is 10 MiB. The parser is invoked over the bounded in-memory upload buffer; this is not an end-to-end network streaming upload.

Required headers:

| Header | Values |
|---|---|
| X-Import-Source | POS or XENDIT |
| X-Csv-Delimiter | comma, semicolon, pipe, or tab |
| X-Csv-Header | present or absent |
| X-Import-File-Name | Original display filename; sanitized by the API |

For /preview, also send Idempotency-Key (8–128 characters). POS additionally sends X-Pos-Mapping, which is URL-encoded JSON.

Example POS mapping:

    {
      "mappingVersion": "1",
      "columns": {
        "amount": "exact source header",
        "currency": "exact source header",
        "transactionKind": "exact source header"
      },
      "valueMaps": {
        "transactionKind": {
          "exact source value": "PAYMENT"
        }
      },
      "decimal": {
        "decimalSeparator": ".",
        "groupSeparator": ","
      },
      "sourceTimezone": "Asia/Jakarta"
    }

Required POS mappings are amount, currency, and transaction kind. Allowed canonical kinds are PAYMENT, REFUND, REVERSAL, and OTHER. Header matching and source-value mapping are exact; the API does not guess.

XENDIT requires a header row. Both current adapters require headers, so headerless input is not currently a supported product workflow.

## Persistence and idempotency

- SHA-256 is computed over uploaded bytes.
- Duplicate-file identity is scoped to reconciliation + source + file checksum.
- Request idempotency is scoped to reconciliation + idempotency key.
- A request fingerprint includes source, checksum, parser settings, and POS mapping configuration.
- Same key + same fingerprint replays the existing batch.
- Same file + a different key returns a duplicate-file conflict.
- Batch and staged rows are created in one database transaction. A failed row insert rolls back the batch.
- Original row values are stored in ImportRow.rawData; normalized canonical data and row diagnostics are stored separately.
- No rows are written to Transaction in this phase.

## Outcomes

- ACCEPTED: adapter accepted the row without warnings.
- NEEDS_REVIEW: canonical row exists, but the adapter produced warning diagnostics.
- REJECTED: row has blocking errors; canonical data is null.

The batch status is set to PREVIEW_READY after staging succeeds. Counts are persisted and constrained by the database.

## Known limitations

1. The upload is bounded but buffered in memory (maximum 10 MiB).
2. Original file bytes are not retained. Raw source cells are retained per staged row.
3. The batch stores mapping version and request fingerprint, but not the complete mapping configuration. A later hardening phase should persist the exact configuration for reproducibility.
4. expiresAt is set to 24 hours, but scheduled expiry enforcement/cleanup is not implemented yet. Confirmation must independently reject expired batches in Phase 03.3.
5. POS and Xendit fixtures are synthetic. No real sanitized export has been used to establish compatibility.
6. No import confirmation, canonical transaction persistence, matching, investigation, or resolution is included.

## Verification

The CI integration test exercises:
- authenticated POS inspect and preview;
- explicit POS mapping and exact decimal-text normalization;
- row retrieval;
- same-key idempotent replay;
- duplicate-file rejection;
- Xendit current Transactions Report adapter preview;
- independent payment and settlement statuses;
- import history retrieval;
- cross-workspace batch access rejection.

GitHub Actions also validates Prisma schema, applies migrations to clean PostgreSQL, runs the test suite, typechecks, and builds both applications.


## Phase 03.3 — Import Confirmation & Canonical Persistence

Implemented on the feature branch.

- `POST /:batchId/confirm` confirms only batches in `PREVIEW_READY` and only before `expiresAt`.
- A conditional transition from `PREVIEW_READY` to `COMMITTED` is the concurrency gate. State transition and canonical inserts share one database transaction.
- Only `ACCEPTED` rows are persisted. `NEEDS_REVIEW` and `REJECTED` remain staging evidence.
- A batch with zero accepted rows cannot be committed.
- Repeated confirmation returns the existing result without inserting duplicates.
- Expired previews transition to `EXPIRED` when confirmation is attempted. Scheduled expiry/cleanup remains separate.
- Full POS mapping configuration is stored in `ImportBatch.mappingConfig`; Xendit stores an adapter identifier/version snapshot.
- Original money strings, currencies, source timestamps, statuses, and raw source values are preserved. Legacy minor-unit fields remain null for new canonical writes.

This is not production deployment or validation against real merchant exports.
