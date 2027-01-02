# Deployment readiness

## Vercel topology

SETTLE is deployed as one Vercel project from the repository root:

- The React/Vite frontend is built into `apps/web/dist` and served as static assets.
- `api/index.mjs` exports the existing Express application as a Vercel Node.js Function.
- `/api/*` and `/health` are rewritten to that function.
- All other paths fall back to `index.html` for client-side routing.
- The frontend uses same-origin `/api` requests; do not set `VITE_API_BASE_URL` for this topology.

The Vercel build generates Prisma Client and builds both workspaces. Database migrations are a separate controlled step and must not be run until production database credentials have been configured and reviewed.

## Required Vercel environment variables

Set these in Project Settings → Environment Variables. Mark credentials as Sensitive/Encrypted and scope them to Production unless a separate preview database has been provisioned.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime connection using the least-privilege `settle_app` database role. Use a serverless-compatible Supabase pooler connection. |
| `MIGRATION_DATABASE_URL` | Direct database connection using the migration-owner role. Used only by the controlled migration command. |
| `WEB_ORIGIN` | Exact public HTTPS origin, for example the assigned production Vercel domain. No trailing slash. |
| `NODE_ENV` | Set to `production` so session cookies use the Secure attribute. |

Do not use the database owner credential as the application's runtime credential. Do not put database credentials in `VITE_*` variables.

## Build

Vercel uses:

```sh
npm ci
npm run db:generate
npm run build
```

After both database URLs are configured, apply versioned migrations as a controlled release step:

```sh
DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:deploy
```

The migration command must use the migration-owner connection; the deployed API must continue to use the least-privilege `DATABASE_URL`. Do not run `prisma db push` against production.

## First deployment checklist

1. Confirm the Vercel project is connected to `RezaIswandi77/SETTLE` and uses the repository root.
2. Configure production database credentials and `WEB_ORIGIN`.
3. Run `prisma migrate deploy` with the migration-owner connection.
4. Deploy the production branch.
5. Verify the frontend, `/health`, registration/login, cookie attributes, workspace isolation, import preview, and report/export paths.
6. Inspect deployment logs and confirm no secrets are emitted.
7. Configure backups, restore rehearsal, monitoring, alerting, and a shared rate-limit store before accepting real merchant traffic.

## Operational constraints

- Authentication rate limiting is process-local. Multiple function instances do not share this state; a shared rate-limit store is required for stronger multi-instance protection.
- No production backup/restore drill, independent penetration test, or production observability setup has been completed yet.
- Merchant POS/Xendit CSV compatibility remains unverified until the user tests sanitized real exports.
- The product is not a certified accounting system and must not be represented as one.
- Hosting platform request-size and execution limits must be checked against expected merchant CSV sizes before relying on large imports.
