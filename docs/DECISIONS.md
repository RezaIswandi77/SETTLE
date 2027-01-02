# Engineering decision record

## 1. Modular monolith

**Decision:** Keep the web client and API as separate deployable workspaces in one repository; keep API domain modules in one service.

**Reason:** The current domain is cohesive and small enough for one API deployment. Splitting services would add network, deployment, and consistency complexity without a demonstrated scaling requirement.

## 2. Decimal text for money

**Decision:** Preserve monetary values as decimal text with explicit currency and raw source value.

**Reason:** JavaScript binary floating point is unsuitable for exact financial values. Source exports may also contain varying precision and formatting. Canonicalization is explicit and validated.

## 3. Staging before canonical persistence

**Decision:** Persist import previews and diagnostics separately; promote only ACCEPTED rows during an atomic confirmation.

**Reason:** Parsing a file is not equivalent to accepting its financial meaning. Staging provides a review boundary and preserves rejected/uncertain evidence.

## 4. Explicit POS mapping

**Decision:** Require explicit source-column and value mapping for POS imports.

**Reason:** Column names and business semantics vary across POS systems. Automatic guesses could map orders, sales, or statuses into payment records incorrectly.

## 5. Deterministic matching

**Decision:** Match only on exact normalized reference, currency, and decimal amount; classify non-unique references as AMBIGUOUS.

**Reason:** False-positive financial matches are more damaging than unresolved matches. Fuzzy and amount-only matching are deliberately excluded from the MVP.

## 6. Historical run snapshots

**Decision:** Store each matching run and its results rather than updating prior outcomes.

**Reason:** Results need to remain explainable and reproducible as new imports arrive or matching rules evolve.

## 7. Human-owned discrepancy resolution

**Decision:** Keep investigation notes, status changes, and resolution decisions as audit events.

**Reason:** A matching engine can identify evidence, but a human operator owns the final business interpretation.

## 8. Least-privilege runtime database role

**Decision:** Use `settle_app` for runtime DML and `settle_owner` for schema migrations.

**Reason:** A compromised API process should not automatically have schema-owner or TRUNCATE privileges.

## 9. Bounded processing

**Decision:** Limit CSV uploads, matching inputs, and report exports.

**Reason:** Explicit limits prevent a single request from causing unbounded memory or response costs. Larger workloads require a separately designed asynchronous processing model.
