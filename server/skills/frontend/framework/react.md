# React

## Before coding
- Check `package.json` for the React version, router, state and data libraries. Use APIs of that version only.
- Check whether React Compiler is enabled before adding or removing memoization.

## Rules
- Write function components and hooks; move reusable stateful logic into custom hooks.
- Calculate derived values during render, not in effects or extra state.
- Use effects only to synchronize with external systems. List every dependency and clean up.
- Fetch server data with the project's data library; ignore stale responses.
- Never mutate state; use the updater form when the next value depends on the previous one.
- Use stable ids as keys. Do not define components inside other components.
- Add `memo`, `useMemo` or `useCallback` only for a measured problem or a required stable reference.
- Avoid `dangerouslySetInnerHTML`; sanitize when it is required. Validate user-provided URLs.

## Checks
- Test behavior by role or label with the existing setup, including loading and error states.
- Run lint with the hooks rules, type check, tests and build.
