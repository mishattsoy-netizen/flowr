---
name: systematic-debugging
description: Use when something is broken, a test fails or a bug needs a root cause instead of a guess
bundle: coding
source: bundled
version: 1
---

# Systematic Debugging

Use this skill when a bug, test failure, or unexpected result needs a root cause, not a guess.

## Steps

1. Read the error message and the full stack trace. Note the file, line, and error code before changing anything.
2. Reproduce the problem reliably. Run the failing test or the command from the report with `run_command` and confirm you see the same failure. If you cannot reproduce it, gather more evidence instead of guessing.
3. Check what changed recently: `git log`, `git diff`, new dependencies, config edits. A fresh break usually has a fresh cause.
4. Isolate the failing layer. When several parts are involved, add a log or a breakpoint at each boundary and run once to see where the data goes wrong. Trace the bad value back to where it starts.
5. Read the code at that point. Find the line or interaction that produces the bad value. Read the functions it calls and the functions that call it; do not assume what they do.
6. Compare with a working case. Find similar code that works and list the differences, however small.
7. State one hypothesis in plain words: "X is the cause because Y". Write it down before testing it.
8. Test it with the smallest possible change. One variable at a time.
9. If the hypothesis was wrong, revert the experiment and form a new hypothesis from the new evidence. Do not stack a second fix on top of a failed one.
10. Fix the root cause, not the symptom. One change, the smallest that addresses the cause.
11. Write a regression test that fails without the fix and passes with it, following `tdd`.
12. Run the tests and the original repro. Then use `verification` before claiming it is fixed.
13. After three failed fixes, stop and question the design. Repeated failures in different places mean the structure is the problem, not the line. Report that to the user.

## Rules

- No fix before you have found the cause. A patch that makes the symptom disappear is not a fix.
- Never guess. Read the code, the error, the logs, the values. If you do not know, say so and gather more data.
- One hypothesis at a time. Change one thing, run, read the result.
- Reproduce first and reproduce again after the fix; the original symptom must be gone.
- Minimal fix only. No bundled refactors, renames, or style changes in the bug fix.
- Keep the regression test. A bug fix without a test invites the bug back.
- Use `run_command` with a plain-language `description` for every command.
- If the bug involves an unfamiliar library or API, check its docs with `web_search` or `web_extract` before guessing at behaviour.
- Related skills: `tdd` for the regression test, `verification` before reporting, `code-review` after the fix.

## Red flags

- "Let me just try this" with no hypothesis.
- Adding a try/catch or a null check to silence the error without knowing why the value was bad.
- Several fixes in one edit.
- Cannot reproduce the bug but "fixed it anyway".
- The same fix failed twice and you are trying a third variant.
