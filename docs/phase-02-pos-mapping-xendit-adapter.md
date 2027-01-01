# Phase 02 — POS Mapping and Xendit Transactions Report Adapter

Status: implementation on `feature/settle-foundation`; no persistence, matching, or upload workflow is included.

## Locked product scope

SETTLE MVP reconciles POS payment transaction records against Xendit transaction records. It does not reconcile settled balance ledger entries or bank payouts. A Xendit transaction can have payment status `SUCCESSFUL` while settlement status remains `PENDING`; these lifecycle states are retained independently.

## Evidence and report target

The adapter targets the **current Xendit Transactions Report format**, introduced as the replacement for legacy Transaction and Detailed Transaction report formats from 9 July 2026. It does not target the legacy API report `VERSION_2` schema. Xendit's documentation describes current fields including `Status`, `Type`, `Currency`, `Amount`, converted values, fee/tax fields, `Reference`, `Transaction ID`, `Product ID`, timestamps, `Timezone`, and `Settlement Status`.

Official references:
- https://docs.xendit.co/docs/transactions-report
- https://docs.xendit.co/docs/reports-overview
- https://docs.xendit.co/apidocs/generate-report

**Compatibility limitation:** no actual downloaded, sanitized report has been supplied. The fixture is synthetic and tests the documented column shape only. Header spelling, delimiter, encoding, quoting, ordering and optional-column behavior must be checked against a real export before claiming production compatibility.

## Canonical transaction contract

- Identity: `source`, `sourceRecordId`, `reference`, `providerTransactionId`, `providerProductId`.
- Classification/lifecycle: `transactionKind`, `transactionStatus`, `settlementStatus`.
- Money: separate `amount`, `convertedAmount`, `fee`, `feeVat`, `withholdingTax`, and `netAmount`; each stores currency, canonical decimal text and original source text.
- Time: `createdAt`, `paymentAt`, `settlementAt`, `estimatedSettlementAt`, `sourceTimezone`.
- Evidence: `rawData` retains source header/value pairs.

Money is never converted to JavaScript `number`. Decimal normalization for POS is permitted only with an explicit decimal separator and optional grouping separator. Xendit current report numeric strings use a dot decimal convention in the documented fixture contract. No currency is guessed for Xendit fee/VAT because the field descriptions do not explicitly assign their currency; withholding tax is associated with Settlement Currency and Net Amount uses Net Amount Currency.

## POS Mapping Engine

- Requires a header row and exact user-configured source headers.
- Required mappings: amount, currency, transaction kind.
- Transaction kind and optional status use explicit value maps; no implicit mapping from a label such as "paid" or "success".
- Mapping version is mandatory.
- Amount parsing uses configured decimal/group separators and preserves the original text.
- Currency must be a three-letter uppercase code; full currency registry validation and minor-unit arithmetic are outside this adapter.
- Timestamps are retained as source text. A timestamp without an explicit UTC offset produces a warning unless a source timezone is configured. This phase does not convert timestamps to UTC.

## Xendit adapter

- Requires the current report's identifying/default headers; a legacy layout or incomplete header set is rejected as invalid structure.
- Maps transaction status and settlement status independently.
- Keeps transaction amount, converted amount, fee, VAT, withholding tax and net amount distinct.
- Preserves unknown provider status/type values with a review diagnostic rather than silently mapping them.
- Preserves all source fields in `rawData`; unrecognized additional columns are not discarded.
- No matching keys or automatic match decisions are generated.

## Diagnostics

Each row issue has a stable code, severity, logical CSV row number, source column, canonical field, human-readable explanation and optional safe correction. Outcomes are accepted, needs_review, or rejected. A malformed report header rejects the adapter input as a whole.

## Explicit exclusions and unresolved evidence

- No file upload, staging, import persistence, schema migration, matching, investigation, audit persistence, or UI.
- No real Xendit/POS file compatibility claim.
- POS source semantics still need validation: whether each POS row represents an order, payment attempt, or completed payment; how split tender, retries, refunds and partial payments are represented.
- No exact timestamp conversion until source timezone semantics are confirmed.
- Fee/VAT currency semantics remain null rather than inferred.
- ISO 4217 exponent handling and arithmetic are deferred to a dedicated money/domain policy with currency-specific tests.
