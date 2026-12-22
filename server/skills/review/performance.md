# Performance review

## Rules
- Database: no N+1 queries; indexes support new filters and sorts; lists are paginated; only needed columns are read.
- Loops: no repeated queries, network calls or heavy work that could be done once.
- Memory: large files and result sets are streamed or processed in chunks.
- Concurrency: locks and transactions are short; external calls have timeouts.
- Client: no needless renders, large bundles or unbounded lists.
- Caching: only where needed, with a clear way to expire.
- Report a problem only when realistic data sizes would make it matter, and say which size.
