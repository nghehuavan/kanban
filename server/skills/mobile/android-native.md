# Android native (Kotlin/Java)

## Before coding
- Check `minSdk`, `targetSdk`, the Kotlin, Gradle and AGP versions, and whether the UI uses Compose or Views.
- Follow the existing language, architecture and dependency injection.

## Rules
- Keep UI state in a `ViewModel`; use `SavedStateHandle` for what must survive process death.
- Never hold an `Activity`, `View` or `Fragment` in a longer-lived object.
- Launch coroutines in lifecycle scopes, not `GlobalScope`; do not swallow `CancellationException`.
- Collect flows with `repeatOnLifecycle` or `collectAsStateWithLifecycle`.
- Compose: hoist state, keep composables free of side effects, use stable keys in lazy lists.
- Views: clear the binding in `onDestroyView` and use `ListAdapter` with `DiffUtil`.
- Java: keep I/O off the main thread with executors, and annotate nullability.
- Use WorkManager for guaranteed background work.
- Write Room migrations; never use destructive migration.
- Export components only when needed, validate intents and use immutable `PendingIntent`s.

## Checks
- Run the Gradle wrapper's lint, unit tests and assemble; check a minified build when reflection is involved.
