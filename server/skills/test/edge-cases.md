# Edge cases

## Rules
Check the cases that apply to the change:
- Values: empty, missing, zero, negative, maximum, very long, wrong type.
- Text: accents, emoji, right-to-left, leading and trailing spaces, HTML and quotes.
- Lists: none, one, many, duplicates, unsorted, last page.
- Time: time zones, daylight saving, end of month, leap year.
- Access: signed out, wrong role, another user's data.
- Repeats: double submit, retry, two users changing the same record.
- Failures: timeout, lost connection, partial success, full disk.
- Compatibility: existing data and old clients still work.
For each failure give the steps, the expected result and the actual result.
