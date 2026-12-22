# Frontend base

## Before coding
- Read the existing components, styles and design tokens, and reuse them.

## Rules
- HTML: semantic elements, ordered headings, labelled inputs with the right types.
- CSS: follow the project's styling approach; responsive layouts with flexbox and grid; avoid fixed heights and `!important`.
- JavaScript: use TypeScript when the project does; handle rejected promises and stale requests; clean up listeners and timers.
- States: handle loading, empty, error, disabled and long-content cases; prevent double submits.
- State: keep it minimal, with one source of truth.
- Accessibility: keyboard navigation, visible focus, sufficient contrast, names for icon buttons.
- Performance: avoid needless re-renders, large bundles and layout shifts.
- Security: never inject unescaped user content; keep secrets out of client code; the server must enforce every rule.

## Checks
- Run the project's existing lint, type check, tests and build when available.
- Check small and wide screens, or say that this was not checked.
