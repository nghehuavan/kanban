# .NET

## Before coding
- Check the target framework, C# version, nullable setting and packages in the project files.

## Rules
- Use only features of that version; follow `.editorconfig` and existing naming.
- Use `async` all the way; never block with `.Result` or `.Wait()`. Avoid `async void`.
- Accept and pass on `CancellationToken` for I/O.
- Respect nullable annotations; do not silence them with `!` without a reason.
- Never inject a scoped service into a singleton.
- Dispose resources with `using`. Create `HttpClient` through `IHttpClientFactory`.
- Avoid enumerating the same `IEnumerable` or query more than once.
- Use structured logging templates. Do not catch `Exception` and ignore it.
- Use `decimal` for money and `DateTimeOffset` for points in time.

## Checks
- Run `dotnet build` without new warnings, `dotnet test`, and `dotnet format` when the project uses it.
