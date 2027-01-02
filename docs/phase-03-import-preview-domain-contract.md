# Phase 03.1 — Import Preview & Validation: Domain and Database Contract

Status: proposed engineering contract; documentation only. No schema, migration, endpoint, or runtime behavior is changed by this document.

Target branch: `feature/settle-foundation`

## 1. Purpose and scope

Phase 03 introduces a staging-first import workflow for POS payment CSV files and the current Xendit Transactions Report format.

The workflow must preserve source evidence, expose deterministic row-level validation outcomes, and prevent preview data from becoming final transactions before explicit confirmation.

In scope:

- Import batch lifecycle and row outcomes.
- Staging representation for raw and canonical row data.
- File and request idempotency.
- Preview pagination.
- Atomic confirmation of accepted rows.
- Workspace and reconciliation isolation.
- Database constraints and integration-test requirements.

Out of scope:

- POS/Xendit matching.
- Automatic transaction-level deduplication across different files.
- Investigation and resolution.
- Partial-payment allocation.
- Live Xendit API integration.
- Multi-user approval workflow.
- Background job infrastructure.
- Currency exponent conversion or financial arithmetic.

## 2. Existing contracts and compatibility requirements

The existing adapter contract in `apps/api/src/imports/domain.ts` returns:

- `AdapterResult.status`: `success`, `invalid_configuration`, or `invalid_structure`.
- Row outcomes: `accepted`, `needs_review`, or `rejected`.
- A nullable `CanonicalTransaction` per row.
- Row diagnostics with stable code, severity, source row, column, canonical field, message, and optional correction.
- Optional POS `mappingVersion`.

The staging service must consume this contract without converting financial decimal strings to JavaScript `number`.

The current Prisma schema is not sufficient for final persistence: its `Transaction` model stores only one currency, one `amountMinor`, and one timestamp, while the canonical contract contains multiple money dimensions and distinct timestamps. Phase 03 must not silently discard these fields or invent currency/exponent semantics.

The package currently declares Prisma 6.x (`^6.2.1`). Implementation must target the installed project version and its generated client, not assume Prisma 8.

## 3. Import batch lifecycle

Proposed enum:

- `RECEIVED`: upload accepted; processing has started.
- `PREVIEW_READY`: parsing, adapter execution, and row classification completed; preview is available.
- `COMMITTED`: accepted rows were atomically persisted as final transactions.
- `FAILED`: the batch could not produce a valid preview because of a batch-level failure.
- `EXPIRED`: a ready preview passed its expiry time and cannot be confirmed.

Allowed transitions:

| From | To | Condition |
|---|---|---|
| — | RECEIVED | Upload and request identity accepted |
| RECEIVED | PREVIEW_READY | Whole-file parse and adapter configuration succeeded; rows classified |
| RECEIVED | FAILED | Whole-file parse, adapter configuration, or processing failed |
| PREVIEW_READY | COMMITTED | Explicit confirmation succeeds atomically |
| PREVIEW_READY | EXPIRED | Expiry is reached before confirmation |

Terminal states: `COMMITTED`, `FAILED`, and `EXPIRED`. No transition out of a terminal state is allowed.

A row-level rejection does not make the entire batch `FAILED`. A syntactically valid file can reach `PREVIEW_READY` with some or all rows rejected, so the user can inspect the diagnostics.

The `RECEIVED` state may be short-lived for the synchronous MVP. It remains explicit so the lifecycle can represent processing and failure without treating an in-flight request as a ready preview.

## 4. Row outcome contract

Proposed enum:

- `ACCEPTED`: canonical transaction exists and no blocking diagnostic is present.
- `NEEDS_REVIEW`: canonical transaction exists but at least one warning or unresolved semantic uncertainty requires review.
- `REJECTED`: no usable canonical transaction exists, or an error diagnostic blocks persistence.

Only `ACCEPTED` rows are eligible for confirmation in Phase 03.

`NEEDS_REVIEW` rows are not silently promoted by the confirm endpoint. If a user needs to correct them, the MVP requires correcting the mapping/configuration and uploading again. Manual row editing and selective acceptance of review rows are out of scope.

A row being accepted means it passed the configured import contract. It does not mean it is a verified payment, a successful payment, settled, or matched to the other source.

Batch counters must satisfy:

- `rowCount = acceptedCount + reviewCount + rejectedCount`
- All counters are non-negative.
- Counts are derived from persisted row outcomes, not trusted from client input.

## 5. Staging data model

### 5.1 ImportBatch

Required logical fields:

- `id`
- `reconciliationId`
- `source` (`POS` or `XENDIT`)
- `status`
- `originalFileName` (display metadata only; never a storage path)
- `fileSha256`
- `idempotencyKey`
- `requestFingerprint`
- `mappingVersion` (nullable for Xendit)
- `rowCount`, `acceptedCount`, `reviewCount`, `rejectedCount`
- `expiresAt`
- `committedAt`
- `createdAt`, `updatedAt`

The request fingerprint binds an idempotency key to the semantic request inputs, including the file hash, source, reconciliation, and effective POS mapping configuration. Reusing a key with a different fingerprint returns a conflict.

### 5.2 ImportRow

Required logical fields:

- `id`
- `importBatchId`
- `rowNumber`
- `outcome`
- `rawData` (JSON object of original source header/value pairs)
- `canonicalData` (JSON object containing the complete canonical transaction, with money represented as strings and nullable currencies retained)
- `diagnostics` (JSON array of row diagnostics)
- `createdAt`

For rejected rows, `canonicalData` may be null. Raw source values and diagnostics remain available.

Unique constraint: `(importBatchId, rowNumber)`.

The staging snapshot is immutable through application services after the batch reaches `PREVIEW_READY`. This is an application-level rule; it is not a claim that database administrators cannot alter stored rows.

### 5.3 Transaction

The final `Transaction` model must be redesigned before confirmation is implemented. It must preserve every canonical field required by the product, including distinct money dimensions, currency values where explicitly known, provider identifiers, transaction and settlement statuses, source timestamps, timezone, and raw evidence.

No amount may be converted to minor units until a currency-specific exponent policy is defined and tested. The current `amountMinor` field must not be populated by assuming two decimal places.

The final model must retain a composite relationship to its import batch and reconciliation so a transaction cannot reference a batch belonging to another reconciliation.

## 6. File identity and idempotency

These are separate protections.

### 6.1 Request idempotency

Each upload request supplies an `Idempotency-Key`.

The uniqueness scope is the reconciliation. The stored record binds the key to a request fingerprint.

- Same key + same fingerprint: return the existing batch/result; do not create another batch.
- Same key + different fingerprint: return `409 IDEMPOTENCY_CONFLICT`.
- Concurrent requests with the same key: database uniqueness must ensure only one batch is created.

The key must be validated for length and allowed characters. It is not an authorization token.

### 6.2 Duplicate file identity

SHA-256 is computed from the exact uploaded bytes.

The existing uniqueness rule `(reconciliationId, source, fileSha256)` is retained as the first-line duplicate-file guard unless implementation review identifies a concrete reason to replace it.

- Existing committed batch: return a duplicate-file conflict or the existing committed batch; never persist its transactions again.
- Existing active preview: return the existing preview.
- Existing failed/expired batch: do not silently create another batch with the same file identity. Return a deterministic conflict and require an explicit product policy for reprocessing.

File hash does not detect the same business transaction in two different files. Cross-file transaction deduplication is explicitly deferred; it must not be approximated using amount-only matching.

## 7. Preview API contract

### 7.1 Create preview

`POST /api/reconciliations/:reconciliationId/imports`

Request: multipart file, source, idempotency key, and POS mapping configuration when source is POS.

The effective mapping configuration must be validated server-side and its version/fingerprint persisted. Xendit uses its fixed adapter contract and does not accept a POS mapping.

Response on successful preview creation:

- Batch id and status.
- Source and reconciliation identity.
- Total, accepted, review, and rejected counts.
- Expiry timestamp.

The API must not return all rows in the create response.

### 7.2 Read preview

`GET /api/reconciliations/:reconciliationId/imports/:batchId`

Returns batch metadata and a paginated row collection.

Pagination is mandatory. The default page size should be bounded (proposed default: 50; proposed maximum: 100). Ordering is stable by `rowNumber ASC`. Outcome filtering may be supported.

The endpoint must scope by both reconciliation id and the authenticated workspace. A batch id alone is never sufficient authorization.

### 7.3 Confirm preview

`POST /api/reconciliations/:reconciliationId/imports/:batchId/confirm`

The client does not submit row counts or transaction values. The server reads the persisted staging snapshot.

Preconditions:

1. Authenticated session and workspace scope are valid.
2. Reconciliation belongs to that workspace.
3. Batch belongs to that reconciliation.
4. Batch status is `PREVIEW_READY`.
5. `expiresAt` is later than the server's current time.
6. Batch has not already been committed.
7. No duplicate-file or idempotency conflict exists.

Atomic operation:

1. Acquire a concurrency-safe state transition for the batch.
2. Persist all `ACCEPTED` rows as final transactions.
3. Persist/derive final counts.
4. Set batch status to `COMMITTED` and set `committedAt`.
5. Commit the database transaction.

Any failure must roll back all transaction inserts and the status transition. Concurrent confirmation requests must not produce duplicate transactions. A repeat request after successful commit must return an idempotent already-committed result or a deterministic conflict, but must never insert again.

## 8. Expiration and cleanup

Proposed preview lifetime: 24 hours from `PREVIEW_READY`, not from initial request receipt.

Expiry is enforced by the server during confirmation. A client countdown is informational only.

Cleanup is a separate maintenance concern and is not required to make confirmation safe. Expired staging rows may be purged later according to a retention policy, but committed batches and final transactions must not be removed by preview cleanup.

The 24-hour lifetime is a product default proposal and should be configurable. It is not a security boundary.

## 9. Workspace and security requirements

- Derive workspace scope only from authenticated server-side session state.
- Every import query must include reconciliation/workspace scope.
- Do not trust a workspace id supplied by the client.
- Enforce upload byte limit while receiving the request, not only after buffering.
- Preserve parser limits already defined by Phase 01.
- Do not log raw CSV rows, session tokens, or sensitive file contents.
- Store the original filename only as display metadata; sanitize it before rendering.
- Do not execute spreadsheet formulas. Any future CSV export must mitigate formula injection.
- Treat raw source values and diagnostic messages as untrusted data when rendering.
- Use bounded pagination and bounded response sizes.

## 10. Database integrity requirements

At minimum:

- Foreign key: batch to reconciliation.
- Foreign key: row to batch.
- Unique: `(importBatchId, rowNumber)`.
- Unique: `(reconciliationId, idempotencyKey)` where key is present.
- Existing unique: `(reconciliationId, source, fileSha256)`.
- Composite foreign key from transaction to the batch/reconciliation pair.
- Check constraints for non-negative counters.
- Check constraint or application invariant for counter sum.
- Enum-backed status and row outcome values.
- Indexes for batch lookup by reconciliation/status/createdAt and row pagination by batch/rowNumber.

Prisma support for a specific database check constraint must be verified against the actual project version; where Prisma schema cannot express a constraint, add it in a reviewed SQL migration and test it against PostgreSQL.

## 11. Failure semantics

- Invalid CSV syntax, invalid encoding, resource-limit violation, invalid adapter configuration, or invalid report structure: batch-level failure.
- Individual invalid data rows: rejected outcome with diagnostics; other rows can still be previewed.
- Warning or unresolved row semantics: needs-review outcome.
- Database staging failure: no ready preview response; transaction rolls back.
- Confirmation failure: no partial final transactions; batch remains uncommitted unless the transaction has committed successfully.
- Expired preview: cannot be confirmed.
- Workspace/reconciliation mismatch: not found response without disclosing whether the foreign batch exists.

## 12. Required test matrix

### Lifecycle
- Valid upload reaches preview-ready.
- Whole-file failure reaches failed.
- Row-level rejection does not fail the batch.
- Expired preview cannot be confirmed.
- Committed batch cannot be committed again.

### Row staging
- Accepted, needs-review, and rejected outcomes persist accurately.
- Raw headers and values are preserved.
- Canonical money values remain strings.
- Diagnostics retain row and source-column context.
- Row numbers are unique within a batch.
- Counter totals equal persisted row outcomes.

### Idempotency and duplicates
- Same key and same fingerprint returns the same batch.
- Same key and different fingerprint returns conflict.
- Concurrent same-key upload creates one batch.
- Same file hash cannot create duplicate committed transactions.
- Concurrent confirm requests persist each accepted row once.

### Security and integrity
- Cross-workspace batch access is denied.
- Cross-reconciliation batch access is denied.
- Client-supplied workspace identity is ignored.
- Oversized upload is rejected during streaming.
- Foreign-key and uniqueness constraints are enforced.
- Confirmation rollback leaves no partial transactions.

### Performance
The 10,000-row target remains a benchmark objective, not a proven capability. Measure parse, adapter, staging insert, preview query, confirmation duration, peak memory, and query count against PostgreSQL with representative synthetic data.

## 13. Implementation sequence

1. Finalize this contract and resolve any product decisions that affect irreversible persistence.
2. Design the Prisma schema and SQL migration for batch, staging rows, and complete canonical transaction persistence.
3. Add schema-level and database integration tests.
4. Implement staging application service.
5. Implement upload and preview endpoints.
6. Implement atomic confirmation.
7. Run CI, migration validation, integration tests, security tests, and bounded performance tests.

No matching logic is included until import correctness and persistence integrity are demonstrated.
