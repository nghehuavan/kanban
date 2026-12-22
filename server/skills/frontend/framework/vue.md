# Vue

## Before coding
- Check `package.json` for the Vue version (2 or 3), build tool, router and store.
- Follow the API style already used: Composition API with `<script setup>` or Options API.

## Rules
- Declare props and emits with types. Never mutate props; emit events or use `v-model`.
- Use `computed` for derived values and `watch` only for side effects.
- Do not lose reactivity by destructuring reactive objects or stores; use `toRefs` or `storeToRefs`.
- Move reusable stateful logic into composables and clean up in `onUnmounted`.
- Use stable ids for `:key`. Do not put `v-if` and `v-for` on the same element.
- Keep shared state in the project's store and local state in the component.
- Avoid `v-html` with user content; validate user-provided URLs.

## Checks
- Test rendered output and emitted events with the existing setup.
- Run lint, `vue-tsc` when TypeScript is used, tests and build.
