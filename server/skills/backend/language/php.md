# PHP

## Before coding
- Check the PHP version and packages in `composer.json`, and the coding standard (usually PSR-12 or PER).

## Rules
- Use only syntax supported by that PHP version.
- Add parameter, return and property types; follow the project on `declare(strict_types=1)`.
- Use strict comparison (`===`, `in_array(..., true)`).
- Use prepared statements or the project's data layer; never build SQL from input.
- Escape output for its context. Use `password_hash` and `password_verify` for passwords.
- Do not call `unserialize` on untrusted data. Validate uploads by content and size, and generate file names.
- Handle specific exceptions; do not hide errors with `@`.
- Use generators or chunks for large data, and `DateTimeImmutable` with an explicit time zone.

## Checks
- Run the configured PHP-CS-Fixer or Pint, PHPStan or Psalm, and PHPUnit or Pest.
- Do not update dependencies or `composer.lock` unless the task requires it.
