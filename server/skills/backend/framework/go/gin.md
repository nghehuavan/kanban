# Gin

## Before coding
- Check the Gin and Go versions, router setup and middleware order.

## Rules
- Keep handlers thin: bind, validate, call a service, respond.
- Use `ShouldBind*` with validation tags and handle the error; `Bind*` writes a 400 response by itself.
- Use separate request and response structs; do not bind into database models.
- Return after writing a response. In middleware, call `c.Abort*` and return to stop the chain.
- Pass `c.Request.Context()` to services and queries, and use `c.Copy()` in goroutines.
- Return errors in one format through shared middleware; keep `Recovery` enabled.
- Apply authentication and authorization to route groups, and check resource ownership.
- Set trusted proxies, body size limits and explicit CORS origins.
- Use an `http.Server` with timeouts and graceful shutdown.

## Checks
- Test handlers with `httptest`, including invalid input and forbidden access.
- Run `go vet`, `go test ./...` and golangci-lint when configured.
