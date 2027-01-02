# Database roles

SETTLE separates runtime and migration credentials. The API runs as `settle_app`, which has DML privileges but no schema ownership, DDL, or TRUNCATE. Migration commands run as `settle_owner`.

For local development, configure `DATABASE_URL=postgresql://settle_app:settle_app@localhost:5432/settle?schema=public` and `MIGRATION_DATABASE_URL=postgresql://settle_owner:settle_owner@localhost:5432/settle?schema=public`. Apply migrations with `DATABASE_URL="$MIGRATION_DATABASE_URL" npm run db:deploy`.

The init script runs only for a fresh PostgreSQL data volume. Existing volumes need the role and grants provisioned manually. Production must use secret-managed credentials and must never run the API as the migration owner.
