# Next.js

## Before coding
- Check the Next.js and React versions, and whether the App Router (`app/`) or Pages Router (`pages/`) is used. Do not mix patterns.
- Caching defaults and async request APIs differ between major versions; confirm them for this one.

## Rules
- App Router: use Server Components by default; add `'use client'` only where interactivity needs it, low in the tree.
- Fetch data on the server, in parallel when independent, with explicit caching and revalidation.
- Pass only serializable, non-sensitive data to Client Components.
- Treat Server Actions and route handlers as public endpoints: authenticate, authorize and validate input in each one.
- Do not rely on middleware or a layout as the only authorization check.
- Provide loading, error and not-found states. Avoid hydration mismatches from dates, random values or browser APIs.
- Follow React rules: derive during render, clean up effects, stable keys, no state mutation.
- `NEXT_PUBLIC_` variables reach the browser and are public.

## Checks
- Run lint, type check, tests and `next build`; many errors only appear in the build.
