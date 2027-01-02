# Phase 05 — Discrepancy Investigation & Resolution Contract

Status: implementation contract for the SETTLE MVP.

## 1. Purpose

Provide a controlled human workflow for investigating non-matched reconciliation results. Matching is evidence, not a final financial decision. SETTLE must never auto-resolve a discrepancy or infer its business cause.

## 2. Case eligibility and identity

- A case may be opened for a MatchResult whose status is UNMATCHED, DISCREPANCY, or AMBIGUOUS.
- MATCHED results cannot open an investigation case.
- At most one case exists for each MatchResult. A later matching run creates new result IDs and can have its own case; prior cases and evidence remain unchanged.
- Case ownership is derived from the reconciliation's workspace and authenticated session.

## 3. Case lifecycle

- OPEN: case created and awaiting investigation.
- UNDER_INVESTIGATION: a user has started active review.
- RESOLVED: a user has explicitly recorded a resolution code and explanation.

Allowed transitions:
- OPEN → UNDER_INVESTIGATION
- UNDER_INVESTIGATION → OPEN
- OPEN → RESOLVED
- UNDER_INVESTIGATION → RESOLVED

Reopening a resolved case is excluded from the first MVP. A new matching run may create new evidence and a new case if needed.

## 4. Resolution codes

The user must select one explicit code:
- DATA_ENTRY_ERROR
- MISSING_PROVIDER_RECORD
- DUPLICATE_SOURCE_RECORD
- AMOUNT_DIFFERENCE_CONFIRMED
- PROVIDER_DELAY
- REFUND_OR_REVERSAL
- OTHER

The code is a human assertion, not a machine inference. A resolution explanation is required (10–2,000 characters). The system records who resolved the case and when.

## 5. Audit events

Each case has append-only events:
- CREATED
- STATUS_CHANGED
- NOTE_ADDED
- RESOLVED

Every event records actor user ID, event type, timestamp, and relevant before/after status, note, resolution code, and metadata. Events are never edited or deleted through application APIs. A database trigger rejects UPDATE and DELETE operations on the event table; privileged database administrators remain outside this application-level guarantee.

## 6. API

- POST `/api/reconciliations/:reconciliationId/investigations`: open a case from `matchResultId`.
- GET `/api/reconciliations/:reconciliationId/investigations`: list cases, optionally filtered by status.
- GET `/api/reconciliations/:reconciliationId/investigations/:caseId`: read a case and its ordered audit events.
- POST `/:caseId/notes`: append a note.
- PATCH `/:caseId/status`: move between OPEN and UNDER_INVESTIGATION.
- POST `/:caseId/resolve`: record resolution code and explanation.

All routes enforce authenticated workspace scope and reconciliation ownership. Case creation is unique per matching result; concurrent duplicate creation returns a conflict and the existing case reference.

## 7. Transactionality and integrity

- Case creation and CREATED event insertion are atomic.
- Status changes and their audit events are atomic.
- Resolution state, resolver, timestamp, and RESOLVED event are written atomically.
- Event records are immutable after insertion.
- Notes and resolution explanations are plain text; clients must render as text, not HTML.

## 8. Explicit non-goals

- Automated root-cause classification.
- External provider ticket creation.
- Refund execution or payment reversal.
- Bank settlement claims.
- Reopening resolved cases.
- Role/approval hierarchy beyond authenticated workspace membership.


## Audit event protection

Investigation events reject row updates/deletes and statement-level truncation. The runtime database role is a non-superuser with no `TRUNCATE` or DDL privileges. This protects against application-role tampering and accidental truncation; it is not a cryptographic or external immutable audit store, and a database owner/superuser can still alter database objects or data.
