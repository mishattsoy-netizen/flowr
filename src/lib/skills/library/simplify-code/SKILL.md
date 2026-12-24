---
name: simplify-code
description: Use when code works and needs cleanup — remove duplication, dead branches, over-engineering and unnecessary edits
bundle: coding
source: bundled
version: 1
---

# Simplify Code

Use this skill after a change already works and its tests pass, to make it easier to read without changing what it does. Do not use it to redesign code you do not understand yet.

## Steps

1. Confirm the starting point: the work is finished, tests pass, and the diff is small enough to reason about. Run the suite with `run_command` and note the result.
2. Read the code you plan to touch in full with `read_content`, plus its callers with `search_content`. Answer before editing: what is this responsible for, what calls it, what are its error paths, why might it have been written this way?
3. List concrete simplification targets, not vague smells:
   - duplication of five or more lines, or a copy of an existing helper
   - deep nesting that guard clauses or early returns would flatten
   - dead branches, unused variables, unreachable error paths, commented-out code
   - wrappers and abstractions with one caller that add no clarity
   - boolean flag parameters that hide two different functions in one
   - names like `data`, `temp`, `util`, `handle` that say nothing
   - leftover edits and formatting churn unrelated to the task
4. Apply one change at a time. Re-run the tests after each. If a change fails, revert it and reconsider instead of editing tests to match.
5. Review your own diff with `run_command` (`git diff`). If the result is harder to follow than the start, revert.
6. Report the simplifications made, the tests run after each, and anything you deliberately left alone.

## Restraint rules

- Keep behaviour identical: same outputs, same errors, same side effects, same ordering. If unsure a change preserves behaviour, skip it.
- Do not refactor code the task did not touch. Note the opportunity instead of making a drive-by edit.
- Do not introduce speculative abstractions, new configuration, new layers, or generic helpers for a second use case that does not exist yet.
- Do not rename or reformat to match personal taste. Match the conventions of the files around you.
- Do not remove error handling, validation, or logging to make code look shorter.
- Do not rewrite working code you do not understand. Check history with `run_command` (`git log -S <symbol>`) to learn why a guard exists before deleting it.
- Do not simplify performance-critical paths unless you measure a difference.
- Do not mix this pass with feature work or bug fixes in one commit. Reference `git-commits` for splitting them.

## Rules

- Simplification means easier to understand, not fewer lines. A one-line nested ternary is not simpler than an if/else.
- Exact behaviour first. Changing a test to make a simplification pass means you changed behaviour.
- Keep each step reviewable. Batch only changes that are trivially safe.
- Prefer the version that deletes a branch, mode, or layer over one that moves the same logic elsewhere.
- If you cannot tell whether an abstraction still earns its complexity, keep it and note it.
- After the pass complete, run the full suite, build, and linter once more with `run_command`.
- If the code needs a new structure rather than cleanup, stop and use `architecture` or `writing-plans`.
- After the pass, offer a review with `code-review`.

## Red flags

- Tests modified to make a simplification pass.
- The "simplified" file is longer and harder to follow than the original.
- Renames that follow personal preference rather than project convention.
- Error handling or input validation removed.
- New helper introduced for a single call site that reads fine inline.
- Unrelated files or lines in the diff.
- Dead code left behind as unused imports or unreachable branches.
- A claim that behaviour is unchanged with no test run to back it.
