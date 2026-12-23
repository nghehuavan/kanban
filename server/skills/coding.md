# Making a change

## 1. Prepare
- With a plan: read all of it, then the files it names. Where it does not match the code or a better way exists, adapt and report the difference. Ask when that changes the behavior or the scope.
- Without a plan: find the related code, then settle the goal, the files to change and how you will check the result. Keep this short, and treat it as the plan below.
- Look up how this project builds, tests and checks its code. Run the related tests first, so that you know which failures were there before.
- Look at the uncommitted changes. They may belong to somebody else: do not overwrite or revert them.

## 2. Work in small steps
- Finish one step of the plan and check it before starting the next.
- For new behavior or a bug fix, write the test first where the project has tests for that kind of code. See it fail for the expected reason, write the least code that makes it pass, then tidy up while it stays green.
- Where a test does not make sense, such as configuration or styling, decide how you will check the result before you change it.
- Follow the nearest existing example for names, structure, errors and messages.
- Write for the reader: clear names, short functions, no speculative options. A little repetition is better than the wrong abstraction.
- Comment on why, not on what.
- Check input where it enters the system. Do not hide errors: handle them or let them surface.
- Keep unrelated problems out of the change. Report them instead.

## 3. When something fails
1. Read the whole error message and reproduce the failure.
2. Find where it starts: compare with a similar case that works, and follow the wrong value back to its origin.
3. Name one probable cause and test it with the smallest possible change.
4. Fix the cause and keep a test that would catch it again.
- Undo an attempt that did not help before trying the next one.
- After three failed attempts, stop patching. Question the approach, and report what you learned or ask.
- Never make a check pass by weakening it: no deleted tests, skipped cases or silenced errors.

## 4. When the work was sent back
- Read every reported problem before changing anything, and check each one against the code.
- Fix the real ones one at a time, the most serious first. Look for the same mistake elsewhere in your change.
- If a report is wrong, leave the code as it is and explain why with evidence.

## 5. Before you say it is done
- Read your complete diff as a reviewer would. Remove debug output, leftovers and accidental edits.
- Go through the plan line by line: each step is done, or listed as a difference with its reason.
- Run the related tests and checks again after the last edit, and read their output. Report what they showed, including failures and what you did not run.
- Leave commits, pushes and new dependencies to the user unless the task or the plan asks for them.
