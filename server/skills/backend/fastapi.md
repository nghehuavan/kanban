# FastAPI

## Before coding
- Check the FastAPI, Pydantic (v1 or v2) and SQLAlchemy versions; their APIs differ.
- Read the existing routers, dependencies and session handling.

## Rules
- Group endpoints with `APIRouter`; keep them thin and put logic in services.
- Use separate Pydantic models for input and output, and set a response model so internal fields never leak.
- Use `Depends` for sessions, authentication and authorization; check ownership of each resource.
- Use `async def` only with async libraries; blocking work belongs in `def` endpoints or a worker.
- Use one database session per request, always closed, with explicit commit and rollback.
- Avoid N+1 with eager loading; lazy loading fails with async sessions.
- Create shared clients and pools in the lifespan handler.
- `BackgroundTasks` are lost on restart; use a queue for important work.
- Read settings with Pydantic settings. Set explicit CORS origins.

## Checks
- Test with `TestClient` or an async client and dependency overrides, including 401, 403 and 422.
- Run lint, type check and tests.
