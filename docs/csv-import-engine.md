# CSV Import Engine — Design Baseline

Status: Phase 01 generic parser implementation in progress. Upload endpoint, source adapters, import preview workflow, and import persistence are not implemented.

## Scope and evidence status

The first reconciliation compares a merchant-provided POS CSV with an Xendit export. POS headers are user-defined; no universal POS schema is assumed. Xendit is the first external payment source selected.

Evidence must be kept separate:

- **Documented by Xendit:** the current Transactions Report documentation describes transaction status/type, currency and amount, conversion and settlement currencies, fees/taxes, net amount, references, transaction IDs, timestamps, timezone, and settlement fields.
- **Not verified from a downloaded file:** exact byte-level CSV behavior, including header spelling/case, column ordering for a specific export, delimiter, quoting, encoding/BOM, line endings, empty-value representation, and optional-column behavior.
- **Synthetic fixtures:** may be created from documented field names to build parser and adapter tests. They are test inputs only and must never be represented as real Xendit exports.

The current documented Transactions Report is the first Xendit source to support. Prefer the latest documented report format (Version 2 where the export/API asks for a report version). Do not silently accept an older report version as equivalent: version and field differences must be recorded with the import.

## Product workflow

1. Create workspace and reconciliation.
2. Upload POS CSV and inspect the detected structure.
3. Map POS columns explicitly; preview and validate rows.
4. Upload the Xendit Transactions Report and validate its report version/structure.
5. Normalize both sources without discarding original values.
6. Preview accepted/rejected rows and confirm import.
7. Run deterministic matching and expose evidence for every result.
8. Investigate discrepancies and record traceable resolutions.

## Import pipeline

1. Receive upload into private staging storage; enforce byte, row, field and header limits.
2. Calculate SHA-256 and scope duplicate detection to reconciliation + source + checksum.
3. Detect encoding, delimiter, quoting and header row conservatively. Ambiguous detection requires user confirmation.
4. Parse with bounded memory; preserve source row number, original header and original cell values.
5. Show headers and sample rows. Require explicit POS column mapping; save a versioned mapping profile.
6. Validate mappings and normalize rows into canonical staging records.
7. Preview accepted, rejected and ambiguous rows with actionable row/field error codes.
8. Confirm import; persist accepted rows and ImportBatch atomically. On database failure, roll back accepted rows.
9. Preserve rejected-row diagnostics; record parser, adapter and mapping versions, report version, checksum and counts.
10. Treat same reconciliation/source/checksum retries as idempotent, including concurrent attempts.

## Canonical transaction contract — current baseline

- source: POS or XENDIT
- sourceRecordId: stable provider row/transaction identifier when present
- reference: nullable, not presumed unique
- currency: validated ISO 4217 code for the primary transaction amount
- amountMinor: exact integer minor units for the primary transaction amount, using the currency exponent and an explicit source decimal parser
- kind: SALE, PAYMENT, REFUND, REVERSAL, FEE, TAX or OTHER
- paymentStatus and settlementStatus: distinct fields
- occurredAt and sourceTimezone: explicit timestamp interpretation
- rawData: original row values retained as evidence

**Important limitation:** `amountMinor` currently represents one primary amount only. It must not be used as a container for gross amount, converted amount, fee, VAT, withholding tax, net amount and payout/settlement amount simultaneously.

Do not use JavaScript floating-point `number` for financial arithmetic. Parse decimal text exactly. For any normalized monetary value, retain its currency alongside it and apply the ISO 4217 minor-unit exponent only when that value's currency is known. Preserve the original source string for auditability and reprocessing.

### Xendit financial fields

The documented Transactions Report distinguishes at least:

| Report field | Meaning | Normalization rule |
|---|---|---|
| Currency + Amount | Nominal transaction amount | Primary transaction amount; keep its currency |
| Converted Currency + Converted Amount | Converted transaction amount, if applicable | Separate money value; never overwrite Amount |
| Settlement Currency | Currency of settlement amount | Currency context, not itself an amount |
| Transaction Fee Amount | Channel fee | Separate money value |
| Transaction VAT Amount | VAT associated with the transaction fee | Separate money value |
| Withholding Tax Amount | Xendit withholding tax; documented in Settlement Currency | Separate money value with settlement currency |
| Net Amount Currency + Net Amount | Net amount after channel fees and VAT | Separate money value; use Net Amount Currency |
| Debit/Credit | Impact on Xendit balance | Direction metadata; not a sign substitute |
| Reference | Merchant-provided reference in supported products | Matching evidence, not a unique key |
| Transaction ID | Xendit transaction identifier | Provider identity; retain separately from Reference |
| Created / Payment Date / Settlement Date | Different lifecycle timestamps | Never collapse into one timestamp |
| Timezone | Timezone used for report timestamps | Preserve and interpret explicitly |
| Settlement Status | Whether funds have settled to merchant balance | Distinct from payment status |

Do not derive fee, VAT, withholding tax or net values by subtraction when the corresponding report field is absent. Do not assume every amount shares the primary transaction currency. Xendit documents currency-dependent decimal precision under ISO 4217; parser tests must include currencies with different exponents.

Before adding typed fee/tax columns to the database, verify the exact currency semantics for each fee/tax field and the actual export behavior. Until then, preserve the raw field strings and report metadata; do not store a guessed currency association. This is a deliberate guard against a schema that looks normalized but encodes incorrect financial meaning.

### Status and transaction semantics

Xendit report statuses and transaction types are provider-specific. The adapter must map only documented and recognized values. Unknown values must be retained and surfaced as a row issue or unsupported value; they must not silently map to SUCCESS, PAYMENT, or another convenient default.

Payment completion and settlement completion are separate events. A successful payment can remain pending settlement. Therefore:
- paymentStatus must not be copied into settlementStatus;
- a transaction report row is not proof that funds have reached the merchant's bank;
- bank payout reconciliation is a separate workflow and may require an Auto Withdrawal Report or other bank-side evidence.

## Adapter boundaries

**Generic CSV parser:** handles bytes, encoding policy, CSV syntax, header extraction, row numbering, limits and raw cell preservation. It does not interpret business meaning.

**POS adapter:** user-configured, versioned column mapping and POS-specific normalization. Mapping belongs to a workspace/source profile and must be revalidated when headers change. Do not hard-code one POS vendor's column names.

**Xendit adapter:** maps the documented Transactions Report fields into canonical staging records. It must record report version and preserve provider-specific values. It must not assume exact byte-level export behavior until a real downloaded report is inspected.

Both adapters emit the same canonical staging contract and structured row issues. Matching policy is a separate domain concern and must not be hidden inside CSV parsing.

## Row outcomes

- accepted: structurally valid and normalized
- rejected: malformed or missing/invalid required values
- needs_mapping: required source column not mapped
- ambiguous: date, decimal separator, encoding or other interpretation cannot be safely inferred
- unsupported_value: syntactically valid provider value that the adapter does not recognize

No row is silently skipped. Every issue includes row number, field, stable error code and human-readable explanation.

## Security and reliability

- Validate actual bytes and parser behavior; extension/content type are hints only.
- Store files outside the public web root with generated identifiers; never use original filename as a path.
- Treat all cells as untrusted; neutralize spreadsheet formula injection in exported CSV reports.
- Enforce workspace scope through the parent reconciliation for every read and write.
- Enforce checksum uniqueness in the database and handle concurrent conflicts safely.
- Do not log raw financial rows, session tokens or uploaded file contents.
- Keep import confirmation transactional; define retention/deletion policy for source files and rejected diagnostics.
- Never use a provider's Reference as a database uniqueness constraint unless a product-specific contract proves uniqueness.

## Decisions required before production import

1. Inspect a real sanitized POS CSV and Xendit Transactions Report. Verify headers, delimiter, encoding/BOM, quoting, line endings, decimal conventions, date/timezone, optional columns and empty-value behavior.
2. Confirm whether the business needs to reconcile POS sales against payment transactions, settled Xendit balance movements, or actual bank payouts. These are different financial events.
3. Confirm whether POS rows represent orders/sales, payment attempts, or settled payments.
4. Set upload byte/row limits from expected file sizes and performance tests.
5. Decide source-file and rejected-row retention policy.
6. Verify currency semantics for each fee/tax field before introducing typed database columns for them.

## Test matrix

Parser: UTF-8 with/without BOM, supported encoding policy, delimiters, quoted separators, escaped quotes, embedded newlines, empty cells, duplicate headers, malformed quoting, invalid bytes, oversized fields.

Normalization: missing/duplicate mappings, decimal comma/point, zero/negative amounts, currencies with 0/2/3 minor-unit exponents, invalid currency, timezone missing/invalid, ambiguous dates, refunds/reversals, fee/tax fields, unknown provider statuses/types.

Reliability/security: checksum duplicate, concurrent duplicate import, cross-workspace access, malicious filename, formula-leading values, size limits, parse timeout, database rollback and retry.

## Implementation sequence

A. Lock the canonical money contract and record unresolved currency semantics.  
B. Implement generic CSV parser and parser tests using clearly labelled synthetic fixtures.  
C. Implement POS mapping and Xendit Transactions Report adapter.  
D. Implement staged preview, structured row diagnostics and import metadata.  
E. Implement atomic confirmation, checksum idempotency and audit trail.  
F. Validate behavior against real sanitized exports when available.  
G. Implement deterministic matching only after the POS amount semantics and the chosen Xendit reconciliation event are confirmed.

## References

- Xendit, Transactions Report: https://docs.xendit.co/docs/transactions-report
- Xendit, Reports Overview: https://docs.xendit.co/docs/reports-overview
- Xendit, Generate Report API: https://docs.xendit.co/apidocs/generate-report


## Phase 01 — Generic CSV parser implementation

### Implementation status

The generic parser is implemented in `apps/api/src/imports/csv-parser.ts` and its behavior is covered by `apps/api/src/imports/csv-parser.test.ts`. Phase 01 sign-off requires a successful full GitHub Actions run for the current branch HEAD; this implementation does not imply real-export compatibility.

Implemented responsibilities:

- Incremental byte-stream consumption through Node.js streams and `csv-parse`.
- Strict UTF-8 decoding; UTF-8 BOM is supported and removed by the CSV parser. Other encodings are rejected, not guessed.
- Conservative delimiter sample detection for comma, semicolon, tab, and pipe. A delimiter must still be supplied explicitly to the parser.
- Explicit header mode (`present` or `absent`). Header presence is not inferred because a data row can look like a header.
- Quoted fields, escaped double quotes, embedded delimiters, embedded newlines, empty values, Unicode, LF and CRLF.
- Preservation of cell values as strings, logical record number, physical line end, and raw record text.
- Structural validation for empty/duplicate headers and inconsistent field counts.
- Structured result states and stable error codes.
- Bounded input and output using configurable file, row, column, header, field and record limits.

Not implemented:

- File upload/storage, filename validation, MIME sniffing, checksum/idempotency, import staging or persistence.
- POS/Xendit business adapters, column mapping, date/currency/money parsing, or transaction normalization.
- Automatic detection of arbitrary legacy encodings, header presence, or provider-specific dialects.
- Wall-clock parsing timeout or worker-thread isolation.

### Library decision

The parser uses `csv-parse` rather than a custom CSV grammar implementation. It provides a Node.js Transform Stream API and supports quoted fields, escaped quotes, embedded newlines, delimiter configuration and bounded record parsing. It is an ESM package with bundled TypeScript declarations and no declared runtime dependencies.

The application owns policy and domain-neutral validation; the library owns CSV syntax. This keeps quoting and record-boundary correctness out of handwritten code.

### Public contract

`parseCsv(input, config)` accepts an `AsyncIterable<Uint8Array>` (including Node.js Readable streams) and requires:

- `delimiter`: one of comma, semicolon, tab or pipe;
- `header`: explicitly `present` or `absent`;
- quote character: standard double quote (`\"`) with doubled-quote escaping;
- optional overrides for resource limits.

The parser returns one of: `success`, `success_with_warnings`, `ambiguous_configuration`, `invalid_input`, `resource_limit_exceeded`, or `parsing_failure`.

`detectCsvDialect(sample)` evaluates a representative decoded text sample up to 64 KiB of UTF-8 bytes. It returns candidate delimiters, the fixed double-quote convention and line-ending information, but never claims to infer header presence. It intentionally does not emit a numeric confidence score because no calibrated statistical basis exists.

### Default resource limits

| Limit | Default |
|---|---:|
| File bytes | 10 MiB |
| Data rows (header excluded) | 10,000 |
| Columns | 100 |
| Header length | 256 UTF-16 code units |
| Field length | 16 Ki UTF-16 code units |
| Record size | 64 Ki (library record-size units) |

The input stream is consumed incrementally, but the result currently materializes parsed records for the caller. The file-byte and row caps bound that materialization for the preview-oriented MVP. A future large-file processing path should consume records incrementally into a staging sink rather than return the entire record array.

### Data integrity and security boundaries

- Values are never cast to numbers, trimmed, locale-normalized or interpreted as money.
- Empty strings remain empty strings; leading zeroes and decimal punctuation remain intact.
- Formula-leading values are preserved on import. Spreadsheet formula neutralization belongs to a future export boundary.
- Filenames are deliberately outside the parser API; upload/storage code must generate storage identifiers and never use an untrusted filename as a path.
- Invalid UTF-8 and parser exceptions become structured failures; raw input is not included in error messages or logs.
- The parser does not make a real-export compatibility claim for Xendit. The existing Xendit fixture remains synthetic and only tests parser behavior against a representative shape.

### Test strategy and limitations

The parser tests cover quoted commas, escaped quotes, embedded newlines, semicolon dialect, Unicode, empty cells/records, BOM, malformed quoting, duplicate/empty headers, inconsistent columns, empty/header-only files, leading zeroes, financial-like text preservation, formula-leading value preservation, invalid UTF-8, split UTF-8/BOM stream chunks, explicit headerless input, bounded UTF-8 dialect samples, and each configured resource limit.

Property-based testing was not added in this phase. The core behavior is dominated by explicit syntax and limit contracts, and the selected CSV library already owns the grammar implementation. Adding a generator dependency before the parser contract stabilizes would increase maintenance cost without replacing the required example-based regression cases. Revisit property-based tests when adapters introduce richer invariants or a broader generated-input corpus.

### Verification status

- Implemented: parser module, typed result model, delimiter sampling, UTF-8 policy, resource limits, synthetic fixtures, parser test suite.
- Dependency lockfile is synchronized through a temporary GitHub Actions workflow; the temporary workflow removed itself after committing the lockfile.\n- Validation gate: the GitHub Actions run attached to the latest branch HEAD is authoritative for dependency audit, Prisma validation/generation/migration, test suite, typecheck and build. This document does not independently claim that gate has passed.
- Known limitation: output records are accumulated in memory within configured file/row caps; no streaming persistence sink exists yet.
- Known limitation: delimiter detection is sample-based and deliberately conservative. It does not establish POS or Xendit schema compatibility.
