# Testing a change

## 1. Decide what to prove
- Turn every requirement of the task and every line of the plan's Verification into a case with an expected result. Take the expected result from the requirement, not from what the code does now.
- Start where a failure would hurt most: the main flow, data, money, permissions, then the rest.
- Read what Coding reports as checked and as different from the plan. Look for what is not covered.

## 2. Choose the cases
Take those that can really happen here:
- The normal case, from beginning to end
- Limits: zero, one, many, the maximum and just beyond it
- Empty, missing, invalid and duplicated input; accents, other scripts and long text
- Not allowed: not signed in, wrong role, somebody else's data
- Failure: a dependency that fails or is slow, work that stops halfway, the same request twice
- Existing data and existing features that use the changed code
- For a bug fix: the exact case that was reported

## 3. Write tests that are worth keeping
- Follow the tests of the project: its tools, folders, names, test data and helpers.
- Test at the lowest level that proves the behavior, and use an end-to-end test for the few flows that matter most.
- Check the results a user or caller can see, not internal calls.
- Use the real code where possible. Replace only what is slow, external or unpredictable.
- One behavior per test, with a name that says what should happen.
- Make tests independent of order, time, network and other tests. Wait for a condition, not for a fixed time.
- Know that a new test can fail: see it fail, or check that its expected value could not come out by accident.

## 4. Run
- Look up the commands of the project. Run the new and related tests first, then the full suite if it is practical.
- Use a test environment and invented data. Never run against production, and check what a command deletes or resets before you run it.
- Use the feature itself when it can be started here: call the endpoint, run the command, open the page.
- Clean up what you started and created.

## 5. When a test fails
- Run it again on its own to see whether it always fails.
- Find out which one is wrong: the product, the test or the environment.
- A product error is a finding: report the steps, the expected and the actual result, and the probable cause. Do not change the test to hide it.
- For a failure that seems older than this change, show how you know.

## 6. Conclude from evidence
- Claim only what you ran after the last change, with the command and its result. "Should work" is not a result.
- Fail the work when a requirement is not met or something that worked is broken.
- When something important could not be tested, say what, why and how the user can check it. Do not count it as passed.
