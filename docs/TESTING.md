# Testing strategy

## Automated checks

The GitHub Actions workflow runs the following against a PostgreSQL 17 service:

1. `npm ci` using the committed lockfile.
2. `npm audit --audit-level=high`.
3. Prisma schema validation and client generation.
4. All SQL migrations against a clean database.
5. A populated legacy-schema migration rehearsal.
6. Node test-runner unit and authentication/integration tests.
7. PostgreSQL import-schema integration tests using a least-privilege runtime role.
8. TypeScript type checking for API and web.
9. API and web production builds.
10. Playwright browser E2E for registration, reconciliation creation, POS CSV inspection, preview, confirmation, and logout.
11. A check that the web artifact does not contain the developer API URL.

## Local commands

```sh
npm ci
npm run db:generate
npm run typecheck
set -a && . ./.env && set +a
NODE_ENV=test npm test
npm run build
```

The database-backed tests require a dedicated local database named `settle` with migrations already applied. The API tests connect using `DATABASE_URL`; test cleanup uses `MIGRATION_DATABASE_URL`. Set `NODE_ENV=test` so the test suite's safety guard permits its cleanup operations. Use only a disposable local database; never point either URL at production or data you need to preserve. The populated migration rehearsal creates and drops a database named `settle_rehearsal`; run it only against an isolated local/CI PostgreSQL instance.

For browser E2E locally, install the CI-pinned Playwright runner without changing the lockfile, install Chromium, then run the suite with the same local environment loaded:

```sh
npm install --no-save --package-lock=false @playwright/test@1.57.0
npx playwright install chromium
set -a && . ./.env && set +a
NODE_ENV=test npx playwright test
```

The E2E test starts the API and web dev servers through Playwright's `webServer` configuration.

## Evidence and limits

The current feature-branch head has a successful GitHub Actions run covering every listed CI step. CI success demonstrates the tested synthetic workflows and build pipeline; it does not prove compatibility with real merchant exports, load capacity, disaster recovery, or production deployment behavior.

When a test fails, fix the underlying defect rather than weakening assertions or skipping the test. Add regression coverage for each corrected defect.
