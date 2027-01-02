# Deployment readiness

## Current state

The repository produces separate API and web build artifacts. GitHub Actions verifies the build, but **a successful CI build is not a production deployment**. No live deployment or merchant-database migration rehearsal has been performed.

## Recommended topology

Serve the web assets and reverse-proxy `/api/*` to the SETTLE API on the same HTTPS origin. This keeps the default web build independent of a hard-coded development API URL. If the API is hosted on a separate origin, configure `VITE_API_BASE_URL`, CORS, and `WEB_ORIGIN` consistently.

## Required before a real production launch

- Provision PostgreSQL with separate migration-owner and least-privilege runtime credentials.
- Store all credentials and session-related configuration in a secret manager; do not use the development credentials in `docker-compose.yml`.
- Terminate TLS and ensure secure cookies are enabled with `NODE_ENV=production`.
- Configure a shared rate-limit store before running multiple API instances.
- Configure structured logs, error monitoring, health checks, and operational alerts.
- Define encrypted backups, retention, and a tested restore procedure.
- Review the migration plan against a sanitized copy of the target database and take a verified backup before applying changes.
- Validate CSV compatibility with sanitized exports from each target POS system and the relevant Xendit account.
- Define data retention, access, incident response, and support procedures.

## Build

```sh
npm ci
npm run db:generate
npm run typecheck
npm run build
```

Apply database migrations as a controlled release step using the migration-owner connection. The API process itself must connect with the runtime role only.

## Explicit non-goals

This repository does not currently include deployment manifests for a specific cloud provider, managed secrets integration, automated backup orchestration, or a production hosting environment. Do not describe the CI artifact as a deployed application.
