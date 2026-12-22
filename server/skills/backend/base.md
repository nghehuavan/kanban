# Backend base

## Before coding
- Read the existing architecture, data model, error format and conventions, and follow them.

## Rules
- Database: suitable types, constraints and indexes; safe, reversible migrations; no destructive change without asking.
- ORM and queries: no N+1, select only what is needed, paginate lists, always use parameterized queries.
- Transactions: wrap related writes, keep them short, and handle concurrent updates.
- API: clear contracts, input validation, correct status codes, consistent errors, no breaking changes without asking.
- Server: timeouts on external calls, limited retries, idempotent jobs and webhooks, resource cleanup.
- Security: check authentication and authorization on every endpoint, including ownership; least privilege.
- Never read, print, log or commit secrets. Do not use production data.
- Logs: useful context without sensitive data.

## Checks
- Test new logic, edge cases and failure paths.
- Run the project's existing lint, type check and tests when available.
