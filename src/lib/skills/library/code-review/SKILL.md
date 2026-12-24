---
name: code-review
description: Use when reviewing a diff, a file or a change before merging or handing it over
bundle: coding
source: bundled
version: 1
---

# Code Review

Use this skill when you are asked to review a diff, a file, or a finished change before it merges or is handed over. Use it on your own work too, not only on someone else's.

## Steps

1. Establish the goal first: what the change is supposed to do and what "done" means. Read the plan, task, or issue. If the goal is unclear, ask with `ask_user` instead of guessing.
2. Inspect the real diff. Run `git status --short`, `git diff --stat`, then `git diff` or `git diff <base>...HEAD` with `run_command`. Read each changed file in full with `read_content`, not only the changed hunks.
3. Review the tests before the code: do they exist, do they test behaviour rather than internals, would they fail if the change broke? Run the suite with `run_command` and name the command and result in your report.
4. Walk every changed file against the checklist below.
5. Classify each finding as Blocking or Nit. Drop anything that callers, guards, or tests already rule out.
6. Report each finding with file and line, what is wrong, why it matters, and a concrete fix. Put blocking findings first. End with a verdict: approve, or request changes with the must-fix list.
7. Zero findings is a valid result. Say so instead of inventing nits.

## Checklist

- Correctness: does the code do what the goal asked? Look for off-by-one errors, null or empty values, ordering bugs, async races, state left inconsistent on failure.
- Edge cases: empty input, very large input, missing fields, permission denied, the dependency failing.
- Security: input validated at the boundary; SQL parameterised, shell and HTML and file paths escaped; no secrets, tokens, keys, or passwords in code, tests, or logs; user-supplied paths checked for `..`, absolute paths, and symlink escapes; authorisation checked, not just authentication.
- Dead code: unused imports and variables, unreachable branches, commented-out blocks, leftover debug output.
- Duplication: the same logic in two places, or a copy of a helper that already exists.
- Naming: names that describe the value or action; no `data`, `temp`, `result` where a real word fits.
- Error handling: failures are caught or propagated deliberately; no silent swallow, no bare catch that hides the cause.
- Tests: cover the new behaviour and the bug being fixed, not only the happy path.
- Structure: new conditionals bolted onto an unrelated flow, a function doing several jobs, a file growing past a healthy size.

## Rules

- Review against the original goal, not against how you would have written it. Style taste that breaks no project rule is a nit at most.
- Every finding needs a file, a reason, and a fix. "This is confusing" is not a finding.
- Label Blocking or Nit explicitly. Blocking means wrong behaviour, a security hole, data loss, or broken build and tests. Nit means naming taste, formatting, or optional cleanup.
- "Tests pass" alone is not a review.
- Do not report a problem you have not checked against the code that calls or guards it.
- Defects in untouched code are not blocking for this change. List them separately as pre-existing.
- Send structural cleanup to `simplify-code`, suspected bugs to `systematic-debugging`, missing tests to `tdd`, and missing design to `architecture`.
- After fixes land, re-read the changed lines and re-run the tests before approving.
- For a change spanning many files, track progress with `update_plan`.

## Red flags

- Approving without reading the full diff.
- A bug fix with no regression test.
- Secrets or credentials visible anywhere in the diff.
- SQL, shell commands, or file paths built by string concatenation from user input.
- Unbounded loops or queries over user-controlled data.
- "I will clean it up later" accepted as a resolution.
- Only cosmetic comments on a change with a real correctness problem.
