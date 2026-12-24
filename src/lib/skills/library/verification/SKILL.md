---
name: verification
description: Use when finishing a task, fixing a bug or claiming a change works — run the check fresh and report what it returned
bundle: coding
source: bundled
version: 2
---

# Verification

Use this skill before saying a change works, is fixed, or is done. Run the check now, read what it returned, then speak.

## When to Use

Use this skill:

- before any claim that something works, is fixed, passes, builds, lints clean or is done — in a chat reply, a commit message, a pull request or a plan step;
- before marking a plan step done, committing, pushing or handing work over;
- after a fix, to prove the original symptom is gone (run the reproduction or the regression test);
- before reporting a delegated task's result as fact.

Never settle for a previous run, a partial check, or "it should pass".

## Core principle

Evidence before claims, always. A claim about the work is only as good as the last command output you read.

## The Iron Law

```
NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE
```

If the proving command has not run in this turn, you cannot say it passes.

## Steps

Before any statement about the state of the work:

1. **Identify the claim.** "Tests pass." "The build succeeds." "The bug is fixed." "The request is met."
2. **Name the command that proves it.** Use the project's own script from `package.json`, `Makefile`, `pyproject.toml`, or the README — not one you invent. Locate the project folder with `list_content` or `search_content` if you do not know it.
3. **Run it in full, now**, with `run_command`, `workdir` set to the project folder and `description` a plain sentence such as "Run the full test suite".
4. **Read the whole output:** exit code, failure count, error lines, warnings, skipped tests. Not the last line only.
5. **Compare the output with the claim.** If the output does not confirm the claim, report the real state, with the line that shows it.
6. **Only then make the claim, with the evidence beside it:** "All 47 tests pass (`npm test`, exit 0)."

Skipping a step is not verifying. It is guessing in the shape of a report.

## What each claim needs

| Claim | Proof required | Not enough |
|---|---|---|
| Tests pass | the test command's output — 0 failures | an earlier run, "should pass" |
| Linter is clean | the linter's output — 0 errors | a partial check, extrapolation |
| Build succeeds | the build command exited 0 | the linter passing, logs that look right |
| Types check | the type-check command exited 0 | the editor showing no errors |
| Bug is fixed | the original repro or the regression test passes now | the code changed, assumed fixed |
| Regression test works | red-green: it failed without the fix and passes with it | the test passing once |
| The request is met | a line-by-line checklist against the request, each item with evidence | tests passing |
| A check could not run | say so, and say what you did instead | silence, or implying it passed |

## Proving a regression test

A test that has only ever passed proves nothing. For a bug fix:

1. With the fix in place, run the test. It passes.
2. Without the fix — revert or stash it — run the test. It must fail, on the bug's symptom.
3. Restore the fix and run it again. It passes.

Do the red step by actually removing the fix, not by imagining it. The step 2 failure output is the evidence that the test guards the bug.

## Check the request, not only the tests

Tests passing is not the same as the request being met. Re-read the original message or plan and turn it into a checklist:

- each item, with the evidence that covers it — a test name, a command output, a line of the diff
- an item with no evidence is open, not done
- an item you narrowed to make it fit is a change to report to the user

If the request is not in front of you, read the task or plan back from the vault with `read_content` before checking.

## When a check fails or cannot run

- A failing test — including one you did not cause — goes in the report by name, with the failing output line. Hiding it makes the report false.
- Warnings and skipped tests are stated, not rounded up to clean.
- If no test script exists, a dependency is missing, or `run_command` is denied by the approval policy: say what could not run, what you ran instead, and what is still unverified. Do not retry a denied command; tell the user the exact command and why it is needed.
- If a check needs a setup step you have not run (install, build, migrate), the check is not done.
- If a fix is not verified, the bug is not fixed. Say which part is still open.

## The report

Keep it short and exact:

- what you ran: the command, in backticks
- what it returned: exit code, counts, the names of any failures
- what the output proves, and what it does not
- what is still open, and why

Example: "Ran the full suite with `npm test`: 47 passed, 0 failed, exit 0. The new regression test failed before the fix (`expected 'Email required', got undefined`) and passes now. Not run: the end-to-end suite, which needs a database I did not start."

## Rules

- Evidence before claims. Quote the command and the output; never "should pass", "probably", or "seems to".
- Fresh output only. A result from earlier in the session or a previous turn is not evidence.
- Run the whole suite, not only the file you changed. A green file is not a green suite.
- One claim, one command. A linter passing is not a build passing; a build passing is not tests passing.
- Do not trust a success report — from a helper, a previous message, or a task you delegated — over a fresh run and the diff. Read the changed files and run the check yourself.
- Do not weaken, skip, or exclude a failing test to reach a clear report.
- Every `run_command` call needs a plain-language `description`, with `workdir` set to the project folder in the vault. A command denied by the approval policy is not retried; it is reported.
- If a step could not run, say so plainly. Never imply a check passed when it did not run.
- For a change touching several files, track the claims and their checks with `update_plan`; if `update_plan` is not in the tool list, keep the checklist in the reply.
- Related skills: `tdd` for the red-green cycle, `systematic-debugging` when the check fails, `code-review` before handing the work over.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "It should work now" | Run the check. |
| "I am confident" | Confidence is not evidence. |
| "Just this once" | No exceptions; this is when wrong reports happen. |
| "The linter passed" | The linter is not the compiler and not the tests. |
| "It passed a minute ago" | Fresh output, this turn. |
| "The report said it succeeded" | Read the diff and run the check yourself. |
| "A partial check is enough" | A partial check proves nothing about the part you skipped. |
| "I am tired and it obviously works" | Tiredness is when the shortcut looks most attractive. |
| "I used different words, so it is not a claim" | Paraphrase, implication, and tone all count. |

## Red flags

- "This should work now."
- "Tests pass" with no test run in this turn.
- "Lint is clean, so the build is fine."
- Satisfaction before verification: "Done", "Perfect", "That should do it".
- Reporting done while a red test is still on the screen.
- A failure explained away as unrelated without checking it.
- Claiming done before re-reading the request.
- Pasting a command result from an earlier turn as proof.
- A partial check called complete.
- Any wording that implies success without the output to back it.
