# React Native

## Before coding
- Check the React Native version, Expo or bare workflow, New Architecture status, and the navigation and state libraries.
- Confirm that a native library supports this setup before adding it.

## Rules
- Follow React rules: derive during render, clean up effects, stable keys, no state mutation.
- Use `FlatList` or the project's list library for long lists, with light rows.
- Run animations on the UI thread with Reanimated or the native driver.
- Handle safe areas, the keyboard and the Android back button.
- Screens stay mounted in a stack; use focus events when data must refresh or work must pause.
- Keep tokens in Keychain or Keystore-backed storage, not AsyncStorage.
- JavaScript bundles and their environment values are readable; keep secrets on the server.
- Validate deep link parameters and WebView messages.
- With Expo prebuild, change native settings through config plugins, not generated folders.
- Say when a change needs a new native build and cannot ship over the air.

## Checks
- Run lint, type check and tests, and build both platforms when native code changes.
