# Planning a change

## 1. Understand before deciding
- State the goal in one sentence: who needs what, and how they will notice that it works.
- Read the code the change touches, its callers and its tests. Find the closest existing feature and plan to follow it.
- For a bug, trace the wrong behavior back to its cause and name the evidence. Plan to fix the cause, not the place where it shows.
- Separate what you saw in the code from what you assume. Write each assumption down.
- Ask only when different answers lead to different plans and the code cannot tell you. Ask everything at once, and offer the answer you would choose.

## 2. Choose the approach
- Compare two or three real ways when the choice matters. Say which one you take and why, in a line or two.
- Take the simplest one that meets the task. Reuse what exists before adding a file, an abstraction or a dependency.
- Leave out what the task does not ask for. List a useful extra as out of scope.
- If the task is really several independent changes, say so and plan the first one that is useful alone.

## 3. Check what the change can break
Consider each point, and write down only those that apply:
- Data: existing records, migration, defaults, how to undo it
- Interfaces: other callers, stored formats, older clients
- Input: empty, missing, very large, duplicated or invalid values
- Access: who may do this, and what they may see
- Failure: errors, timeouts, half-finished work, two users at once
- Speed: queries in loops, large lists

## 4. Write the steps
- Order the steps by dependency, with the riskiest assumption tested early.
- Make each step one logical change that leaves the project working. Split a step that needs "and" to describe it.
- For each step give the exact files, the names and signatures it adds or changes, and how to check it.
- Give fixed values exactly: messages, limits, field names, defaults.
- Turn every requirement into a check with an expected result. Prefer an automated test, and name the case it proves.
- Use the commands the project really has. Look them up instead of assuming them.

## 5. Read the plan again
- Does every requirement have a step, and every step a reason in the task?
- Are names and types the same in every step?
- Is anything vague left, such as "TBD", "handle errors" or "add tests"? Replace it with the decision.
- Could a developer who has never seen this task carry it out without asking?
