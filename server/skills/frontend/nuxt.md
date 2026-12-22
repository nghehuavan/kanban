# Nuxt

## Before coding
- Check the Nuxt version, folder layout, rendering mode and modules in `nuxt.config`.
- Read existing pages and composables; rely on auto-imports the way the project does.

## Rules
- Load page data with `useFetch` or `useAsyncData` and stable keys; use `$fetch` for user actions.
- Share state with `useState` or Pinia. Never keep request state in module-level variables; it leaks between users on the server.
- Use browser APIs only in `onMounted` or client-only code, and avoid hydration mismatches.
- Treat `server/api` handlers as public endpoints: validate input and check authorization in each one.
- Keep secrets in private `runtimeConfig`; `runtimeConfig.public` reaches the browser.
- Route middleware improves navigation but does not protect data.
- Follow Vue rules: do not mutate props, use `computed` for derived values, avoid `v-html` with user content.

## Checks
- Run lint, type check, tests and `nuxt build`.
- Check both direct page load and client navigation.
