# NestJS

## Before coding
- Check the NestJS version, HTTP adapter (Express or Fastify), ORM, and global pipes, guards and filters.

## Rules
- Organize by feature module; export only the providers other modules need.
- Keep controllers thin and put business logic in services.
- Validate with DTO classes (not interfaces) and `ValidationPipe` with `whitelist: true`.
- Use guards for authentication and authorization, and check object ownership in the service.
- Use exception filters for errors and throw built-in HTTP exceptions.
- Avoid circular modules; treat `forwardRef` as a last resort.
- Request-scoped providers make every dependent provider request-scoped; use them only when needed.
- Do not return entities with sensitive fields; map them or use serialization.
- Wrap related writes in a transaction. Never use ORM schema synchronization in production.

## Checks
- Unit test services with a testing module; cover endpoints and guards with e2e tests.
- Run lint, build and tests.
