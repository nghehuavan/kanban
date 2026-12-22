# General coding rules

## Before coding
- Read the files you will change and the code that calls them. Follow the existing names, structure and style.

## Rules
- Change only what the plan needs. Do not refactor or reformat unrelated code.
- Keep functions short, with one purpose and clear names. Remove code that is no longer used.
- Reuse existing helpers. Do not add dependencies without asking.
- Validate input at the boundary. Handle errors where something useful can be done, and never hide them.
- Comment on why, not on what.
- Never read, print, log or commit secrets.

## Checks
- Run the project's existing lint, type check, tests and build when available. Report the real output.
