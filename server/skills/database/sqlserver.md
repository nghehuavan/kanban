# SQL Server

## Before coding
- Check the server version, compatibility level and whether read committed snapshot is enabled.

## Rules
- Use `nvarchar` for Unicode text, `datetime2` or `datetimeoffset` for time and `decimal` for money.
- Match parameter types to column types; implicit conversion can prevent index use.
- Choose a narrow, stable clustered key, and cover frequent queries with `INCLUDE` columns.
- Check the actual execution plan for important queries. Watch for parameter sniffing.
- Page with `ORDER BY ... OFFSET FETCH`, or keyset for deep pages.
- Use `SET XACT_ABORT ON` with `TRY...CATCH` in transactional procedures. Keep transactions short.
- Do not use `NOLOCK` to hide blocking; it can return wrong data.
- Write set-based statements instead of cursors. Triggers must handle many rows.
- Use parameters or `sp_executesql` for dynamic SQL, and `QUOTENAME` for identifiers.

## Checks
- Check whether a schema change locks a large table.
- Test migrations up and down on a development database only.
