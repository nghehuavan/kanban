# ASP.NET Core

## Before coding
- Check the target framework, the data access library, and whether controllers or Minimal APIs are used.
- Read the middleware order in `Program.cs`.

## Rules
- Keep endpoints thin; put business logic in services.
- Validate request DTOs. Do not bind directly to entities or return them.
- Return errors as `ProblemDetails` through central exception handling.
- Require authorization by default with policies; check resource ownership.
- Keep the middleware order: routing, CORS, authentication, authorization, endpoints.
- EF Core: `AsNoTracking` for reads, projections or `Include` against N+1, and pass `CancellationToken`.
- `DbContext` is scoped and not thread-safe; background services must create a scope.
- Use concurrency tokens for contested updates. Review generated migrations before applying them.
- Bind settings with the options pattern and validate at startup. Keep secrets out of `appsettings.json`.

## Checks
- Test endpoints with `WebApplicationFactory` when the project uses it.
- Run `dotnet build` and `dotnet test`.
