# Laravel

## Before coding
- Check the Laravel version in `composer.json`. Application structure, middleware registration and casts differ between versions.
- Follow the project's existing layers (actions, services, repositories); do not add new ones without asking.

## Rules
- Validate with Form Requests and use only validated data. Protect models with `$fillable` or `$guarded`.
- Authorize with policies or gates, including ownership of route-bound models.
- Eager load relations to avoid N+1; use `chunkById` or `lazy` for large sets, and paginate lists.
- Return API Resources rather than raw models.
- Wrap related writes in `DB::transaction`; dispatch jobs after commit.
- Make jobs idempotent, with tries, backoff and timeout.
- Call `env()` only in config files. Use bindings in raw queries.
- Use `{{ }}` in Blade; `{!! !!}` only for trusted HTML.
- Add new migrations instead of editing ones that have run. Never reset or wipe a database without asking.

## Checks
- Write feature tests with factories and fakes, including validation and authorization failures.
- Run Pint, Larastan when configured, and the test suite.
