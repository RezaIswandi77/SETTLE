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

## Frontend feature boundaries

The web application is organized as a feature-oriented client. Each feature owns its HTTP service and React workflow controller:

- `features/auth/`: session lookup, login, registration, and logout.
- `features/reconciliations/`: reconciliation list and creation API.
- `features/imports/`: CSV inspection, preview, batch history, row filtering, and confirmation.
- `features/matching/`: matching run creation, history, and paginated results.
- `features/investigations/`: case creation, detail, notes, status changes, and resolution.
- `features/reports/`: report summary and CSV download.

A feature service is the only frontend module that knows its endpoint paths, HTTP methods, request headers, and payload serialization. Feature controllers own feature state and coordinate the service calls. Screens render controller state and invoke controller actions; they do not call `fetch` or the generic API transport.

`hooks/useSettleController.ts` is intentionally a composition root, not a domain controller. It wires the feature controllers together and owns only cross-feature workspace concerns such as the selected reconciliation, shared feedback, and workspace creation. Cross-feature refreshes are passed as explicit callbacks rather than importing one feature into another.

This separation keeps the client a modular monolith: feature modules remain independently understandable without introducing a global state framework or unnecessary dependency injection layer.
