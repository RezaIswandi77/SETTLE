# SETTLE

**Payment Reconciliation & Discrepancy Investigation System**

SETTLE is a full-stack application for importing POS and Xendit transaction exports, reviewing staged data, reconciling eligible payments with deterministic rules, investigating discrepancies, and exporting traceable reports.

The project is an engineering-focused MVP. It is not a certified accounting system and has not been validated against a merchant's production exports.

## Product workflow

1. Create a reconciliation workspace.
2. Inspect and import a POS CSV or Xendit Transactions Report.
3. Map POS columns and value semantics explicitly.
4. Review accepted, needs-review, and rejected rows in a staging preview.
5. Confirm accepted rows into the canonical transaction ledger.
6. Run a deterministic POS-to-Xendit matching snapshot.
7. Investigate unmatched, discrepant, or ambiguous results.
8. Record human decisions in an append-only investigation event history.
9. Review summary totals and export canonical transactions to CSV.

## Implemented capabilities

- React, TypeScript, and Vite web client; Express and TypeScript API.
- PostgreSQL persistence through Prisma and versioned SQL migrations.
- Email/password registration and login, HTTP-only session cookies, bcrypt password hashing, hashed session tokens, and server-side workspace scoping.
- Reconciliation create/list/detail endpoints.
- CSV parsing with UTF-8 validation, BOM handling, quoted fields, explicit delimiter/header settings, and resource limits.
- Explicit POS column mapping, value maps, decimal normalization without floating-point money conversion, and row-level diagnostics.
- Xendit adapter for the current Transactions Report export format; legacy API VERSION_2 is not treated as equivalent.
- Import inspection, preview staging, batch history, pagination, idempotency, duplicate committed-file detection, and mapping snapshots.
- Atomic import confirmation: only ACCEPTED rows are written to the canonical transaction table.
- Versioned deterministic matching using exact reference, currency, and decimal amount; results are MATCHED, UNMATCHED, DISCREPANCY, or AMBIGUOUS.
- Historical matching-run snapshots, investigation cases, notes, status transitions, resolution records, and audit events.
- Summary reporting and bounded CSV export with spreadsheet formula-injection protection.
- GitHub Actions validation covering dependency audit, Prisma validation/generation, clean and populated-database migration rehearsals, unit/integration tests, type checking, production builds, and browser E2E.

## Technology

| Layer | Technology |
| --- | --- |
| Web | React 18, TypeScript, Vite |
| API | Node.js, Express, TypeScript |
| Database | PostgreSQL 17 |
| ORM / migrations | Prisma 6 + SQL migrations |
| Validation | Zod |
| Tests | Node test runner, Supertest, Playwright |
| CI | GitHub Actions |

## Requirements

- Node.js **24.11.0 or newer** (matches the repository engine requirement).
- npm.
- Docker Engine with Docker Compose v2.

## Run locally

1. Clone the repository and enter its root directory.
2. Copy the example environment file:

   ```sh
   cp .env.example .env
   ```

3. Start PostgreSQL:

   ```sh
   docker compose up -d
   ```

   The local database initialization creates a least-privilege `settle_app` runtime role and a separate `settle_owner` migration role. The init script runs only when PostgreSQL initializes a fresh data volume.

4. Install locked dependencies and generate Prisma Client:

   ```sh
   npm ci
   npm run db:generate
   ```

5. Apply migrations using the migration-owner connection:

   ```sh
   set -a && . ./.env && set +a
   DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:deploy
   ```

6. Start the API and web development servers:

   ```sh
   npm run dev
   ```

Local endpoints:

- Web: http://localhost:5173
- API: http://localhost:4000
- Health check: http://localhost:4000/health

For an existing Docker volume, verify that both database roles and their grants exist. The initialization SQL is not rerun automatically for an existing volume. See [Database roles](docs/database-roles.md).

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime database connection; use the least-privilege `settle_app` role. |
| `MIGRATION_DATABASE_URL` | Local migration-owner connection; use only for Prisma migrations. |
| `API_PORT` | API listening port (default: 4000). |
| `WEB_ORIGIN` | Exact trusted frontend origin used by CORS and state-changing request origin checks. |
| `VITE_API_BASE_URL` | Optional web API base URL. Leave unset for same-origin `/api` requests. |
| `NODE_ENV` | Runtime mode; set to `production` behind HTTPS to enable secure session cookies. |

Do not use the migration-owner credentials as the API runtime credentials. Never commit a real `.env` file or production secrets.

## Quality checks

The latest recorded GitHub Actions run for the current feature-branch head completed successfully. Run these commands locally when changing the project:

```sh
npm ci
npm run db:generate
npm run typecheck
npm test
npm run build
```

The integration tests require a dedicated PostgreSQL test database with migrations applied. They create and clean up test records. Never point test configuration at production or any database containing important data.

The CI pipeline additionally runs the populated-schema migration rehearsal and browser E2E workflow. See [Testing](docs/TESTING.md).

## Engineering decisions and constraints

- Monetary values are preserved as decimal text; JavaScript floating-point arithmetic is not used for canonical financial values.
- POS order/sale values are not assumed to represent successful payments.
- Matching requires exact reference, currency, and amount. No fuzzy, amount-only, or reference-only auto-match is performed.
- Duplicate candidates are surfaced for review; they are not silently deleted.
- Payment status and settlement status remain separate concepts.
- Fees, tax, converted amounts, and net amounts are stored as separate fields.
- Workspace authorization is derived from the authenticated server-side session, not from a client-supplied workspace identifier.
- Matching runs retain their own result snapshots; later runs do not rewrite earlier decisions.

See [Architecture](docs/ARCHITECTURE.md) and [Decision record](docs/DECISIONS.md) for rationale and trade-offs.

## Current limitations

- No sanitized merchant POS export or real Xendit export has been used for production-compatibility validation. Repository fixtures are synthetic.
- No live Xendit API integration, bank-statement import, payout/settlement reconciliation, cross-currency conversion, or accounting journal.
- Matching does not support partial payments, many-to-many allocation, fuzzy references, refunds/reversals, fee/tax reconciliation, or time-window matching.
- Preview expiration is applied lazily when preview data is read or confirmed; there is no background cleanup worker.
- Authentication rate limiting is process-local. Multi-instance deployments require a shared rate-limit store.
- No production environment has been deployed or rehearsed against a merchant-owned database.
- Operational readiness still requires production secret management, TLS/reverse-proxy configuration, backups and restore drills, monitoring, alerting, and a reviewed migration plan.

SETTLE should therefore be described as a **tested, production-buildable MVP**, not as a live production service.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Development setup](docs/DEVELOPMENT.md)
- [Testing strategy](docs/TESTING.md)
- [Security model and limitations](docs/SECURITY.md)
- [Deployment readiness](docs/deployment.md)
- [Database roles](docs/database-roles.md)
- [Engineering decisions](docs/DECISIONS.md)
- [CSV import engine](docs/csv-import-engine.md)
- [POS mapping and Xendit adapter](docs/phase-02-pos-mapping-xendit-adapter.md)
- [Import preview domain contract](docs/phase-03-import-preview-domain-contract.md)
- [Physical database design](docs/phase-03-physical-database-design.md)
- [Import workflow](docs/phase-03.2-import-workflow.md)
- [Import confirmation](docs/phase-03.3-import-confirmation.md)
- [Matching engine contract](docs/phase-04-matching-engine-contract.md)
- [Investigation and resolution contract](docs/phase-05-investigation-resolution-contract.md)
- [Reporting and export contract](docs/phase-06-reporting-export-contract.md)
