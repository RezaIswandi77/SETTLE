# Development guide

## Prerequisites

- Node.js 24.11.0 or newer.
- npm.
- Docker Engine and Docker Compose v2.

## Bootstrap

```sh
cp .env.example .env
docker compose up -d
npm ci
npm run db:generate
set -a && . ./.env && set +a
set -a && . ./.env && set +a
DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:deploy
npm run dev
```

The local Compose setup initializes PostgreSQL with two roles:

- `settle_owner`: owns schema and runs migrations.
- `settle_app`: runtime role used by the API.

For schema changes during development, create and apply migrations using the migration-owner URL:

```sh
set -a && . ./.env && set +a
DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:migrate
```

After the migration has been generated, verify it from a clean database with:

```sh
DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:deploy
```

Do not run the API using migration-owner credentials.

## Workspaces

- `apps/api`: Express API, domain modules, Prisma schema, migrations, and backend tests.
- `apps/web`: React/Vite client and browser E2E tests.
- `docs`: domain contracts, architecture, security, testing, and operational guidance.

## Change discipline

- Keep money as decimal text; never use floating-point arithmetic for canonical financial values.
- Treat external source semantics as explicit mapping decisions.
- Preserve raw source values and import diagnostics.
- Scope every resource access to the authenticated workspace.
- Keep matching deterministic and versioned; send uncertain cases to human review.
- Add tests for behavior changes and database constraints.
- Update documentation only after verifying the implementation and commands.
