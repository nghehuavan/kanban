# Go

## Before coding
- Check the Go version and modules in `go.mod`, and the existing package layout.
- Loop variable behavior changed in Go 1.22; confirm the version before relying on it.

## Rules
- Handle every error; wrap it with `%w` and context, and check with `errors.Is` or `errors.As`.
- Pass `context.Context` as the first parameter and respect cancellation.
- Every goroutine needs a clear way to stop. Protect shared data with a mutex or channel.
- Close bodies, rows and files with `defer` after checking the error; check `rows.Err()`.
- Define small interfaces where they are used; return concrete types.
- Set timeouts on HTTP clients and servers.
- Do not panic for expected errors. Avoid global state and `init` side effects.
- Use query placeholders, and `exec.Command` with separate arguments.
- Prefer the standard library before adding a module.

## Checks
- Run `gofmt`, `go vet`, `go test ./...`, `-race` for concurrent code, and golangci-lint when configured.
