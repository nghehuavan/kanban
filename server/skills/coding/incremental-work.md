# Incremental work

## Before coding
- Run the related tests before the first edit. Note the failures that are already there.

## Rules
- Work through the plan one step at a time. Finish and check a step before starting the next.
- For new logic, when the project has tests: write the test, see it fail for the expected reason, then write the code.
- Write expected values in tests by hand. Do not compute them the way the code does.
- Replace only slow or external dependencies with fakes. Check the real result, not the fake.
- When a check fails, fix it before adding more code.
- If the plan does not match the code, make small corrections and report them. Ask when the correction changes behavior, an API or data.
- Report problems outside the plan in the notes. Do not fix them.

## Before finishing
- Read your whole diff. Remove debug code, unused code and unrelated changes.
- Compare the diff with each step of the plan.
- Run the checks again after the last edit. Report each command with its result, and what you could not run.
