# iOS native (Swift)

## Before coding
- Check the deployment target, Swift version and concurrency mode, dependency manager, and whether SwiftUI or UIKit is used.
- Guard newer APIs with `if #available`.

## Rules
- Prefer value types; avoid force unwraps, `try!` and forced casts.
- Update the UI on the main actor, and support cancellation in async work.
- Avoid data races with actors or `Sendable` types; do not silence warnings with `@unchecked Sendable`.
- Break retain cycles with `[weak self]` in stored closures, and use weak delegates.
- SwiftUI: choose the right owner (`@State`, `@StateObject` or `@Observable`), keep `body` light and use stable ids.
- UIKit: reset reused cells, use Auto Layout and safe areas, and remove observers and timers.
- Support Dynamic Type, VoiceOver and dark mode.
- Store secrets in Keychain. Keep App Transport Security enabled.
- Add permission usage descriptions and keep the privacy manifest up to date.
- Version and test Core Data or SwiftData migrations.

## Checks
- Build and test with `xcodebuild` on a simulator, and run SwiftLint when configured.
