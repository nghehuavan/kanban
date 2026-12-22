# Plan quality

## Rules
- Split the work into thin slices that each deliver one behavior that can be checked, not all data, then all API, then all UI.
- Give each step its files, exact names and signatures, the values to use, and how to check it.
- Write each check as a command or action with its expected result.
- Name each test to add, with its input and expected result.
- Leave nothing open: no "TBD", "handle edge cases" or "add validation". Write which cases and which rules.
- Describe decisions, not full code. Include code only for an algorithm the names and tests do not settle.

## Before finishing
- Match every requirement to a step and a check. Add what is missing.
- Check that names, types and paths are the same in every step, and that existing ones are really in the code.
- Remove every step that no requirement needs.
