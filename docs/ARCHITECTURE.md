# Architecture

## System shape

```mermaid
flowchart LR
  Browser[React + Vite client] -->|HTTP / session cookie| API[Express API]
  API --> Auth[Authentication and workspace scope]
  API --> Import[CSV inspection and staging]
  API --> Match[Deterministic matching]
  API --> Investigation[Investigation and audit events]
  API --> Reports[Summary and CSV export]
  Auth --> DB[(PostgreSQL)]
  Import --> DB
  Match --> DB
  Investigation --> DB
  Reports --> DB
```

The application is a small TypeScript monorepo with two deployable applications: `apps/web` and `apps/api`. PostgreSQL is the source of truth. Prisma models the relational domain; hand-authored SQL migrations add database constraints and triggers that are not fully represented by the Prisma schema.

## Request boundaries

- The web client calls the API and carries an HTTP-only session cookie.
- Express applies security headers, CORS, JSON body limits, trusted-origin checks for state-changing methods, and route-level authentication.
- Authentication middleware resolves a session token hash and derives the user's workspace scope from database membership.
- Resource queries are constrained by reconciliation/workspace ownership on the server.
- Import, matching, investigation, and reporting modules own their route behavior and persistence operations.

## Data lifecycle

1. Uploaded CSV bytes are parsed and adapted without converting monetary values through JavaScript floating point.
2. Import preview rows and their diagnostics are persisted as staging evidence.
3. Confirmation runs transactionally and promotes only ACCEPTED rows into canonical transactions.
4. Matching reads eligible committed POS and Xendit transactions, applies the versioned exact-match rule, and stores immutable run/result snapshots.
5. Investigation cases attach to non-matched results; user actions append audit events.
6. Reports aggregate canonical records by source, currency, transaction kind, and status. Exports have an explicit row limit.

## Core integrity boundaries

- Composite foreign keys keep transactions, matching results, and matching runs inside one reconciliation.
- Unique constraints protect idempotency keys and import row positions.
- A partial unique index prevents the same file from being committed twice for a reconciliation/source while still allowing a corrected preview attempt.
- Decimal text plus database checks preserve canonical money representations.
- Investigation audit events are protected against ordinary UPDATE, DELETE, and TRUNCATE operations by database triggers.

## Trade-offs

- A modular monolith is appropriate for the current product size; separate services would add operational cost without a demonstrated need.
- The matching engine is deterministic and explainable rather than probabilistic. Ambiguity is surfaced for human review.
- Matching input is bounded to 20,000 eligible rows per reconciliation to avoid unbounded memory use.
- Preview expiry is lazy rather than scheduler-driven; this avoids a worker dependency but means stale rows are not proactively cleaned.
- Authentication rate limiting is process-local and must be replaced with shared storage before horizontal scaling.
