# Express

## Before coding
- Check the Express version. Express 5 forwards rejected promises to the error handler; Express 4 does not.
- Read the middleware order and the existing route and error structure.

## Rules
- Keep routes thin: validate, call a service, return a response.
- Validate `params`, `query` and `body` with the project's schema library.
- In Express 4, wrap async handlers or call `next(error)`.
- Use one error handler with four arguments, registered last. Do not send stack traces to clients.
- Return after sending a response so it is never sent twice.
- Apply authentication and authorization per router or route, including ownership checks.
- Set body size limits, security headers, rate limits on sensitive routes, and explicit CORS origins.
- Use secure, `httpOnly`, `sameSite` cookies. Configure `trust proxy` to match the deployment.
- Keep the app separate from `listen()` so it can be tested.

## Checks
- Test routes over HTTP, including invalid input and forbidden access.
- Run lint, type check and tests.
