# Proof of results

## Rules
- Support every result with a command or action you ran in this step and its real output. Results in coding.md are not proof.
- Read the full output: exit code, number of tests run, failed and skipped. No tests run is not a pass.
- Use the changed feature as a user or caller would, when it can be run. Passing unit tests alone do not show that it works.
- Run the new tests first, then the whole suite when practical.
- Run a failing test again on its own. Report a test that sometimes passes as unstable, not as passed.
- Separate new failures from old ones, and give the evidence. Never stash, reset or discard changes to find out.
- When product code is wrong, report it. Do not change the test to match it.

## Before finishing
- List each acceptance criterion as passed, failed or not tested, with its evidence.
- Do not pass the task while a main requirement is failed or not tested. Ask when only the user can make it testable.
