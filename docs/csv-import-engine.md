# CSV Import Engine — Design Baseline

Status: design only. No CSV parser, upload endpoint, or import persistence is implemented here.

## Scope

The first reconciliation compares a merchant-provided POS CSV with an Xendit export. POS headers are user-defined; no universal POS schema is assumed. Xendit is the first external payment source selected. Exact export headers and financial semantics remain unverified until a sanitized real export is inspected.

## Pipeline

1. Receive upload into private staging storage; enforce byte, row, field and header limits.
2. Stream SHA-256 calculation and scope duplicate detection to reconciliation + source + checksum.
3. Detect encoding, delimiter, quoting and header row conservatively. Ambiguous detection requires user confirmation.
4. Parse with bounded memory; preserve source row number and original cell values.
5. Show headers and sample rows. Require explicit POS column mapping; save a versioned mapping profile.
6. Validate mappings and normalize rows into canonical staging records.
7. Preview accepted, rejected and ambiguous rows with actionable row/field error codes.
8. Confirm import; persist accepted rows and ImportBatch atomically. On database failure, roll back accepted rows.
9. Preserve rejected-row diagnostics; record parser/mapping versions, checksum and counts.
10. Treat same reconciliation/source/checksum retries as idempotent, including concurrent attempts.

## Canonical transaction contract

- source: POS or XENDIT
- sourceRecordId: stable provider row/transaction identifier when present
- reference: nullable, not presumed unique
- currency: validated ISO 4217 code
- amountMinor: exact integer minor units using currency exponent and source decimal rules
- kind: SALE, PAYMENT, REFUND, REVERSAL, FEE, TAX or OTHER
- paymentStatus and settlementStatus: distinct fields
- occurredAt and sourceTimezone: explicit timestamp interpretation
- rawData: original row values retained as evidence

Do not collapse gross, fee, tax, net, payout/settlement, refund and reversal into one amount. Currency exponent and decimal parsing must be explicit; floating point is prohibited for money.

## Adapter boundaries

**POS adapter:** user-configured, versioned column mapping and POS-specific normalization. Mapping belongs to a workspace/source profile and must be revalidated when headers change.

**Xendit adapter:** maps the exact Xendit export selected by the user. Do not infer CSV headers, separator, encoding, status values, amount meaning, or timezone from Xendit API object schemas. Those facts must be verified from an actual sanitized export and the relevant report documentation.

The generic CSV parser handles syntax only. Provider adapters own financial interpretation. Both emit the same canonical staging contract and structured row issues.

## Row outcomes

- accepted: structurally valid and normalized
- rejected: malformed or missing/invalid required values
- needs_mapping: required source column not mapped
- ambiguous: date, decimal separator, encoding or other interpretation cannot be safely inferred

No row is silently skipped. Every issue includes row number, field, stable error code and human-readable explanation.

## Security and reliability

- Validate actual bytes and parser behavior; extension/content type are hints only.
- Store files outside the public web root with generated identifiers; never use original filename as a path.
- Treat all cells as untrusted; neutralize spreadsheet formula injection in exported CSV reports.
- Enforce workspace scope through the parent reconciliation for every read and write.
- Enforce checksum uniqueness in the database and handle concurrent conflicts safely.
- Do not log raw financial rows, session tokens or uploaded file contents.
- Keep import confirmation transactional; define retention/deletion policy for source files and rejected diagnostics.

## Decisions required before implementation

1. Inspect one sanitized POS CSV and one sanitized Xendit CSV. Verify headers, delimiter, encoding/BOM, quoting, decimal conventions, dates/timezone, status values and amount semantics.
2. Confirm which Xendit export is authoritative for matching: transaction report, settlement/payout report, or another report. These are different datasets.
3. Confirm whether POS rows represent orders/sales, payment attempts, or settled payments.
4. Set upload byte/row limits from expected file sizes and performance tests.
5. Decide source-file and rejected-row retention policy.

## Test matrix

Parser: UTF-8 with/without BOM, supported encoding policy, delimiters, quoted separators, escaped quotes, embedded newlines, empty cells, duplicate headers, malformed quoting, invalid bytes, oversized fields.

Normalization: missing/duplicate mappings, decimal comma/point, zero/negative amounts, currency exponents, invalid currency, timezone missing/invalid, ambiguous dates, refunds/reversals, fee/tax, status mapping.

Reliability/security: checksum duplicate, concurrent duplicate import, cross-workspace access, malicious filename, formula-leading values, size limits, parse timeout, database rollback and retry.

## Implementation sequence

A. Inspect sanitized samples. B. Implement generic streaming parser and parser tests. C. Implement mapping and canonical normalization. D. Implement staged preview and row diagnostics. E. Implement atomic confirmation, checksum idempotency and audit trail. F. Implement Xendit adapter only after the exact report format and semantics are verified.
