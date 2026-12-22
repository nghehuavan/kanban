# MySQL

## Before coding
- Check the server version and engine; MariaDB and MySQL differ. CTEs and window functions need MySQL 8.

## Rules
- Use InnoDB and `utf8mb4`. Keep collations consistent across joined columns.
- Use `DECIMAL` for money. Know the time zone rules of `TIMESTAMP` and `DATETIME`.
- Order composite indexes by the leftmost-prefix rule: equality columns first, then range or sort.
- Do not wrap indexed columns in functions or compare different types; the index is lost.
- Check important queries with `EXPLAIN`. Use keyset pagination for deep pages.
- The default isolation level is `REPEATABLE READ` with gap locks. Lock in a consistent order and retry deadlocks.
- DDL commits implicitly and cannot be rolled back. Check whether an `ALTER` locks a large table.
- Do not disable strict SQL mode or foreign key checks to make a query pass.
- Update or delete large sets in batches, always with a `WHERE`.

## Checks
- Test migrations up and down on a development database only.
