# Logic review

## Rules
- Compare each requirement and plan step with the actual code. Report anything missing, extra or different.
- Trace the main flow and the failure paths: empty, null, boundary, duplicate and concurrent input.
- Check the callers of every changed function, API and data field.
- Check error handling, resource cleanup, transactions and time zones where they apply.
- Report only problems you can explain with a concrete input and its wrong result. Do not report style preferences.
- For each problem give the file and line, severity (critical, major, minor), the failing case and a suggested fix.
- Fail the review for any critical or major problem.
