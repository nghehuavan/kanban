# Symfony

## Before coding
- Check the Symfony and Doctrine versions, and whether attributes, YAML or XML configuration is used.

## Rules
- Keep controllers thin; put logic in autowired services with constructor injection.
- Validate DTOs or forms with constraints before using the data.
- Authorize with voters and `denyAccessUnlessGranted`, including object ownership.
- Put queries in repositories with bound parameters; use joins with `addSelect` to avoid N+1.
- Call `flush()` once per unit of work, not inside loops. Clear the entity manager in long batches.
- Do not expose entities directly in APIs; use DTOs or serializer groups.
- Make Messenger handlers idempotent and configure retries and a failure transport.
- Generate Doctrine migrations and review the SQL before use.
- Keep CSRF protection on forms. Avoid `|raw` in Twig with user content.

## Checks
- Run PHPUnit, `lint:container`, `lint:twig` and the configured static analysis.
