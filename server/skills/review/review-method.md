# Review method

## Rules
- List the requirements from the task and plan.md first. Find the code that meets each one.
- Treat coding.md as claims. Confirm them in the code.
- Read each changed file with enough of its surroundings to understand it, not only the changed lines.
- Judge each new test: name a mistake in the code that would make it fail. If there is none, the test proves nothing.
- A test that repeats the logic of the code, or only checks a fake, proves nothing.
- Where the task is silent, judge by what a reasonable user would expect.
- Try to disprove each problem before reporting it. Look for a check elsewhere that already prevents it.
- When the fault is in the plan and not in the code, say so.
- If the work was returned before, check that each earlier problem is solved and that the fix broke nothing.

## Before finishing
- Under "What was checked", list each requirement with the file and line that meets it.
- List what you could not judge, and why.
