# Security model and limitations

## Implemented controls

- Passwords are hashed with bcrypt (cost 12); inputs exceeding bcrypt's 72-byte UTF-8 limit are rejected.
- Session tokens are generated with a cryptographically secure random source. Only SHA-256 token hashes are stored in PostgreSQL.
- Session cookies are HTTP-only, SameSite=Lax, seven days in duration, and marked Secure in production mode.
- State-changing requests require an Origin header matching `WEB_ORIGIN`; CORS is configured for the same origin and credentials.
- Helmet security headers are enabled and Express disables the `X-Powered-By` header.
- JSON and CSV upload bodies have explicit size limits.
- Zod validates important request payloads and rejects unexpected fields in strict schemas where defined.
- Workspace scope is derived from authenticated server-side membership, and resource lookups constrain reconciliation ownership.
- The API uses a separate least-privilege database role; it does not need schema ownership or TRUNCATE privileges.
- CSV export neutralizes formula-leading text cells and validates canonical decimal fields.
- Investigation events are protected by database triggers against normal UPDATE, DELETE, and TRUNCATE operations.

## Operational requirements

- Use HTTPS and secure production cookies.
- Use a secret manager for database passwords and application configuration.
- Replace the process-local authentication rate limiter with a shared store before running more than one API instance.
- If the API runs behind a reverse proxy, configure Express `trust proxy` for the exact trusted proxy topology before relying on client-IP rate limits. Do not trust arbitrary forwarded headers; otherwise requests may all appear to originate from the proxy or clients may spoof their apparent IP.
- Restrict database network access and keep the runtime role separate from the migration owner.
- Establish encrypted backups, restore drills, monitoring, alerting, and an incident-response process.
- Review data retention and privacy obligations before onboarding real merchant data.

## Known limitations

- There is no MFA, email verification, password-reset workflow, or administrator/member management interface.
- Rate-limit state is process-local and is not coordinated across replicas.
- Database administrators with sufficient privileges can alter triggers or database contents; append-only behavior is not tamper-proof against privileged administrators.
- No independent penetration test or external security assessment has been performed.
- The project has not been deployed into a production environment.

Automated dependency auditing and passing tests are useful controls, not a security certification or guarantee that the application is vulnerability-free.
