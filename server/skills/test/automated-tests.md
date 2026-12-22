# Automated tests

## Before testing
- Find the project's test framework, commands and conventions, and use them.

## Rules
- Run the existing tests first to know which failures were there before.
- Test behavior through public interfaces, not internal details.
- Cover each acceptance criterion, plus the failure paths of the changed code.
- For a bug fix, add a test that fails without the fix.
- Keep tests independent and repeatable: no real network, no shared state, fixed time and random values.
- Use fake data. Never use production data or a production database.
- Do not weaken, skip or delete a test to make it pass.
- Report the exact commands and the real results, including what could not be run and why.
