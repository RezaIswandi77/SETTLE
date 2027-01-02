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
npm test
npm run build
```

The database-backed tests require a dedicated test database with migrations already applied. Use a disposable database and the least-privilege application role. The populated migration rehearsal creates and drops a database named `settle_rehearsal`; run it only against an isolated local/CI PostgreSQL instance.

## Evidence and limits

The current feature-branch head has a successful GitHub Actions run covering every listed CI step. CI success demonstrates the tested synthetic workflows and build pipeline; it does not prove compatibility with real merchant exports, load capacity, disaster recovery, or production deployment behavior.

When a test fails, fix the underlying defect rather than weakening assertions or skipping the test. Add regression coverage for each corrected defect.
