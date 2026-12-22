# Node.js

## Before coding
- Check `package.json` for the Node.js version, module type (ESM or CommonJS) and TypeScript setup, and the lock file for the package manager.

## Rules
- Await or handle every promise. Run independent work in parallel, with a limit for large lists.
- Do not block the event loop with synchronous I/O or heavy computation in request paths.
- Validate external input at runtime; TypeScript types do not check it.
- Throw `Error` objects, keep the cause, and handle errors in one central place.
- Set timeouts or an `AbortSignal` on outgoing requests.
- Use streams for large files, with `pipeline` for errors and cleanup.
- Never pass input to `eval` or a shell; use `execFile` or `spawn` with an argument list. Check resolved paths.
- Close servers, pools and timers on shutdown.
- Do not add a dependency for something the platform already provides.

## Checks
- Run the existing lint, type check and tests with the project's package manager.
