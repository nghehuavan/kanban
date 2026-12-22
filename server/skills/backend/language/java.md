# Java

## Before coding
- Check the Java version and build tool (Maven or Gradle) in the build files, and use the project's wrapper.

## Rules
- Use only features of that version; records, sealed types and virtual threads depend on it.
- Prefer immutable objects and constructor injection.
- Return `Optional` for a missing result, not for fields or parameters. Return empty collections, not null.
- Implement `equals` and `hashCode` together.
- Close resources with try-with-resources.
- Catch specific exceptions and keep the cause; do not log and rethrow the same error.
- Protect shared mutable state, use managed executors, and restore the interrupt flag.
- Use `BigDecimal` for money and `java.time` for dates.
- Use prepared statements. Do not use Java serialization on untrusted data.

## Checks
- Run the wrapper's build, tests and configured static analysis.
