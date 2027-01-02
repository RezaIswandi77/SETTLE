# Phase 06 — Reconciliation Reporting & Export Contract

Status: implementation contract for the SETTLE MVP.

## 1. Purpose

Present the confirmed canonical transactions, latest matching snapshot, and investigation workload in a traceable report. Reports do not create new financial facts and do not alter ledger records.

## 2. Summary semantics

- Only transactions persisted by a COMMITTED import batch are included.
- Amount totals are grouped by source, currency, transaction kind, and transaction status. Different currencies are never summed together.
- Aggregation uses PostgreSQL NUMERIC casts and SUM over canonical decimal text. JavaScript floating-point arithmetic is prohibited.
- Missing canonical amounts are counted separately and excluded from amount totals.
- The latest completed MatchingRun is shown as a snapshot, not recalculated during report reads.
- Investigation counts are grouped by case status.

## 3. CSV export

- Export canonical transaction fields only; raw source JSON is not exported by default.
- Preserve decimal text and currency independently.
- Include provider identifiers, references, transaction and settlement statuses, source timestamps, and source timezone.
- Escape CSV according to RFC 4180 quoting rules.
- Protect text cells against spreadsheet formula injection. Numeric decimal fields are emitted only after strict decimal validation.
- Export is bounded to 10,000 transactions. Larger reconciliations receive an explicit error; the system must not silently truncate.
- Workspace authorization is enforced server-side.

## 4. API

- GET `/api/reconciliations/:reconciliationId/reports/summary`: exact totals by currency/source/kind/status, latest matching run, and investigation counts.
- GET `/api/reconciliations/:reconciliationId/reports/transactions.csv`: bounded canonical transaction export.

## 5. Explicit non-goals

- Cross-currency conversion or consolidated base-currency totals.
- Settlement balance, bank payout, fee profitability, or accounting journal reporting.
- Exporting raw source rows, credentials, or personal account metadata.
- Silent pagination/truncation in CSV downloads.
- Scheduled email delivery or external BI integrations.


## Legacy transaction handling

Summary totals and CSV exports include committed canonical transactions with a non-null `amountDecimal`. Older committed rows that only contain deprecated `amountMinor`/`currency` fields are excluded from canonical totals and exports; the summary returns `legacyExcludedCount` so the exclusion is visible rather than silently presenting incomplete financial totals.
