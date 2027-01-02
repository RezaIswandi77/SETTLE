# Phase 04 — Deterministic Reconciliation Matching Contract

Status: design baseline for implementation on `feature/settle-foundation`.

## 1. Purpose and boundary

Match imported POS payment transactions to Xendit's current Transactions Report records. The engine produces explainable outcomes; it does not alter source transactions, calculate fees, infer settlement, or perform partial allocations.

Only committed canonical transactions participate. Preview rows, rejected rows, and needs-review rows are excluded because they have not been accepted into the canonical transaction store.

## 2. Candidate eligibility

- POS side: `source = POS`, `transactionKind = PAYMENT`, and either `transactionStatus` is null or exactly `SUCCESSFUL`.
- Xendit side: `source = XENDIT`, `transactionKind` is `PAYMENT` or `IN_PERSON_PAYMENT`, and `transactionStatus = SUCCESSFUL`.
- Settlement status is not an eligibility condition. A successful payment with settlement status PENDING remains a valid payment event; settlement lifecycle is a separate dimension.
- Refunds, reversals, fees, taxes, disbursements, failed, pending, voided, and unknown provider transaction types are excluded from this first matching rule. They remain in the transaction ledger and raw evidence.

## 3. Matching rule: `reference-amount-currency-v1`

1. Candidate identity is the exact, trimmed reference string. Matching is case-sensitive; no fuzzy or case-folded matching is attempted.
2. A blank POS reference produces UNMATCHED with reason `MISSING_REFERENCE`.
3. No eligible Xendit candidate for a POS reference produces UNMATCHED with reason `NO_PROVIDER_CANDIDATE`.
4. More than one eligible POS or Xendit transaction with the same reference produces AMBIGUOUS. The engine records candidate transaction IDs in evidence and does not choose one.
5. Exactly one POS and one Xendit candidate with the same reference are compared:
   - currency mismatch → DISCREPANCY;
   - exact decimal-value mismatch → DISCREPANCY;
   - equal currency and decimal value → MATCHED.
6. Xendit candidates whose reference has no eligible POS candidate produce an Xendit-side UNMATCHED result.

No amount-only, time-only, substring, probabilistic, or AI matching is permitted. Timestamps are evidence only; no time tolerance is defined because source timezone and business-date semantics are not yet normalized.

## 4. Exact money comparison

Money is compared as decimal strings without JavaScript Number or floating-point arithmetic. A string-only canonicalizer removes insignificant leading and trailing zeros and normalizes negative zero. Currency must match exactly. The engine does not convert currencies or infer minor-unit exponents.

## 5. Run and result persistence

Each explicit matching request creates a new immutable run snapshot:
- rule version;
- start/completion timestamps;
- source transaction counts;
- counts for MATCHED, UNMATCHED, DISCREPANCY, AMBIGUOUS;
- one result per POS candidate, plus Xendit-only unmatched results;
- evidence with exact reference, compared currencies/amounts, and candidate IDs.

Rerunning creates a new run rather than overwriting prior evidence. Existing legacy MatchResult rows remain readable; new rows are associated with a MatchingRun.

## 6. API and authorization

- POST `/api/reconciliations/:reconciliationId/matching-runs`: execute the deterministic rule for the authenticated workspace's reconciliation.
- GET `/api/reconciliations/:reconciliationId/matching-runs`: list recent runs.
- GET `/api/reconciliations/:reconciliationId/matching-runs/:runId/results`: paginated results, optionally filtered by status.

Workspace scope is derived from the authenticated server-side session. Reconciliation ownership is checked on every endpoint. Transaction reads and result writes are scoped to one reconciliation.

## 7. Failure semantics

- If either eligible source side is empty, return a clear conflict and do not create a completed run.
- A failed run must not leave partial MatchResult records.
- Results and run counters are committed atomically.
- Re-running is allowed and produces a separate historical snapshot.

## 8. Explicit non-goals

- Partial payments, many-to-many allocation, split settlements.
- Fee, VAT, withholding-tax, or net-settlement reconciliation.
- Cross-currency conversion.
- Fuzzy reference matching or automatic manual override.
- Time-window matching.
- Matching refunds/reversals in this initial rule.
- Bank payout or settlement balance reconciliation.

These require real sanitized source samples and additional business semantics; they must not be guessed.

## Bounded ambiguity evidence

Candidate grouping uses append-only arrays (linear grouping after sorting) rather than repeatedly copying group arrays. Ambiguous results retain the total candidate count and at most 100 deterministically ordered candidate IDs per POS result. This bounds evidence size for duplicate-reference explosions while preserving the fact that candidate details were truncated.


## Eligibility and bounded execution (matching rule v2)

- POS candidates must be `PAYMENT` with an explicitly mapped `SUCCESSFUL` transaction status. Missing or unmapped statuses are review-only and are excluded from automatic matching.
- Xendit candidates remain limited to successful `PAYMENT` and `IN_PERSON_PAYMENT` records.
- A run accepts at most 20,000 eligible committed transactions across both sources. Larger reconciliations receive `MATCHING_INPUT_LIMIT_EXCEEDED`; split the reconciliation period rather than silently truncating candidates.
- Result retrieval is paginated (maximum 100 rows per API page); the web client exposes page navigation.
- The rule version was advanced to `reference-amount-currency-v2` because the POS eligibility policy changed.
