# Flutter

## Before coding
- Check the Flutter and Dart versions, packages in `pubspec.yaml`, and the state management and routing in use.

## Rules
- Avoid `!` unless the value is guaranteed to be non-null.
- Split large `build` methods into small widgets. Use `const` constructors.
- Keep `build` free of side effects; do not create futures or controllers in it.
- Dispose controllers, focus nodes, subscriptions and timers.
- Check `mounted` before using `context` or `setState` after an `await`.
- Follow the existing state management; do not add another one.
- Use `ListView.builder` for long lists, and keys when stateful items can move.
- Move heavy work to an isolate.
- Use the theme and localization files instead of hard-coded styles and text.
- Handle platform channel errors, and add native permissions for both platforms.

## Checks
- Run `dart format`, `flutter analyze` and `flutter test`. Regenerate generated code instead of editing it.
