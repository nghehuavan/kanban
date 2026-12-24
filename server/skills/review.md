# Reviewing a change

## 1. Know what was asked
- Read the task and the messages of the user first, and list what must be true when the work is right.
- When you open the coding report, treat it as a claim. Confirm it in the code.
- Read the changed code completely, then the code that calls it and the code it calls. Many problems are where the change meets the rest.

## 2. Does it do what was asked?
Settle this before looking at quality.
- Missing: a requirement that is absent or only partly done
- Extra: behavior, options or files nobody asked for
- Different: something built in another way than agreed, without a good reason

## 3. Is it right and safe?
Follow the real paths through the code, and look at what applies:
- Logic: conditions, limits, empty and missing values, order, dates and rounding
- Failure: errors that are swallowed, half-finished work, missing cleanup, retries that repeat an effect
- Data: transactions, migrations with existing records, lost updates, compatibility with stored data
- Concurrency: two requests at once, shared state, work that finishes after its owner is gone
- Security: permission checks on every path, untrusted input in queries, commands, paths or HTML, secrets and personal data in code or logs
- Speed: queries in loops, unlimited lists, blocking work
- Compatibility: other callers, public interfaces, configuration

## 4. Will it last?
- Does it follow the structure and conventions of this project, and reuse what exists?
- Can the next developer understand it quickly? Is anything more complex than the problem?
- Would the tests fail if the behavior broke? Tests that only repeat the implementation or check a mock prove little.
- Were documents, messages and examples updated together with the behavior?

## 5. Prove each problem
- For each suspicion, find the input or state that goes wrong and what happens then. Look for code that already prevents it. Drop what you cannot support, or say that it is uncertain.
- Say whether the change caused the problem or it was there before. An old problem is a note, not a reason to fail, unless the change makes it worse.
- Describe one cause once, with every place it affects.

Use these severities:
- **Critical**: data loss, a security hole, or the main purpose does not work
- **Major**: a requirement is missing, or a realistic case gives a wrong result
- **Minor**: a real weakness that can wait

## 6. Decide
- Fail the work for any Critical or Major problem. Pass it with notes when only Minor ones are left.
- Perfect is not the standard: the change must meet the task and leave the code no worse.
- Make each fix clear enough to carry out without asking: what to change, where and why.
- Name what you could not check. Do not present it as fine.
