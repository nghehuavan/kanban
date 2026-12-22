# Mobile base

## Before coding
- Check the minimum and target OS versions, supported devices, build variants, and the existing architecture and navigation.

## Rules
- Lifecycle: save and restore state across backgrounding, rotation and process death; cancel work no longer needed.
- Permissions: ask only when needed, explain why, and handle denial.
- Network: handle offline, slow and failed requests with timeouts, limited retries and a visible state.
- Storage: keep tokens in Keychain or Keystore-backed storage, never in plain preferences or logs.
- Layout: support small and large screens, safe areas, the keyboard, dark mode and large text.
- Platform: respect Android and iOS differences, including back navigation.
- Accessibility: screen reader labels, sufficient touch targets and contrast.
- Performance: keep the main thread free, recycle long lists, resize images, limit battery use.
- Security: use HTTPS, validate deep links, and never ship secrets in the app.
- Compatibility: old app versions stay in use; keep API and local data changes backward compatible.

## Checks
- Run the existing lint, tests and a build for each affected platform. Say what was not checked.
- Do not change signing or release settings without asking.
