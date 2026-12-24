---
name: verification
description: Use when finishing a task or claiming a change works — run it and read the actual output
bundle: coding
source: bundled
version: 1
---

# Verification

Use this skill before saying a change works, is fixed, or is done. Run the check and read what it returned.

## Steps

1. List the claims you are about to make: tests pass, build succeeds, types check, lint is clean, the bug is gone, the request is met.
2. For each claim, name the command that proves it. Use the project's own scripts from `package.json`, `Makefile`, `pyproject.toml`, or the README.
3. Run the full command with `run_command` and a plain-language `description`. Run it now; a result from earlier in the session or a previous turn does not count.
4. Read the entire output: exit code, failure count, error lines. Do not skim the last line only.
5. Compare the output with the claim. If it does not confirm the claim, report the real state.
6. Re-read the original request or plan and check it line by line. Each item needs evidence, not a feeling.
7. For a bug fix, run the original reproduction or regression test and confirm it now passes.
8. If a step could not run (no test setup, missing dependency, command not available), say so plainly and say what you did instead. Never imply a check passed when it did not run.
9. Write the report: what you ran, what it returned, and what is still open. Name any failing test, even one you did not cause.
10. Only then mark the task done, commit, or say it works.

## Rules

- Evidence before claims. Run the command and quote the result; do not say "should pass".
- Run the whole suite, not only the file you touched. A green file is not a green suite.
- Do not trust "it worked before", memory, or a partial check. Fresh output only.
- A linter passing is not a build passing. A build passing is not tests passing. Each claim needs its own command.
- If the output has warnings or skipped tests, say so; do not round up to clean.
- When something fails, report it by name, with the failing output line. Hiding a failure is worse than the failure.
- If a command has to be created (no test script exists), say that and what you used instead.
- Use `run_command` with a plain-language `description` for every command.
- Related skills: `tdd` for the red-green check, `systematic-debugging` when the check fails, `code-review` before finishing.

## Red flags

- "This should work now."
- "Tests pass" with no test run in this turn.
- "Lint is clean, so the build is fine."
- Reporting done while a red test is still on the screen.
- Explaining a failure away as unrelated without checking.
- Claiming "done" before re-reading the request.
- Pasting a command result from an earlier turn as proof.
