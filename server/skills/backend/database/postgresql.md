# PostgreSQL

## Before coding
- Check the server version, extensions and schemas in use.

## Rules
- Use `timestamptz` for points in time, `numeric` for money and identity columns for new keys.
- Use `jsonb` for truly variable data, not to avoid modelling.
- Index foreign keys; PostgreSQL does not do it automatically. Use partial, expression or GIN indexes when queries need them.
- Check important queries with `EXPLAIN`; `EXPLAIN ANALYZE` executes the statement, including writes.
- Index large tables with `CREATE INDEX CONCURRENTLY`, outside a transaction.
- Add constraints to large tables as `NOT VALID`, then validate. Set `lock_timeout` for migrations.
- Use `INSERT ... ON CONFLICT` for upserts and `FOR UPDATE SKIP LOCKED` for queues.
- Retry serialization failures and deadlocks.
- Keep transactions short; idle ones block vacuum. Use a connection pool.

## Checks
- Test migrations up and down on a development database only.
