---
name: simplify-code
description: Use when code works and needs cleanup — remove duplication, dead branches, over-engineering and unnecessary edits
bundle: coding
source: bundled
version: 2
---

# Simplify Code

Use this skill after a change already works and its tests pass, to make the code easier to read without changing what it does. It is a cleanup pass, not a bug hunt and not a redesign.

**Core principle:** four narrow review angles — reuse, quality, efficiency, altitude — find more than one broad pass, because each searches deeply for a single class of problem. Every finding must name a concrete cost, and every change must be proved by tests. The default is one careful inline pass; parallel delegated reviewers are optional and only when `delegate_task` is available.

## When to Use

- The user asks to simplify, clean up, or tidy recent changes.
- Code works and tests pass, and duplication, dead branches, over-engineering, or leftover edits are in the way.
- A review pointed at structural cleanup rather than correctness.
- Before a handover, after `verification`, as a deliberate separate pass.

Optional modifiers from the user:

- **Focus:** "simplify, focus on efficiency" narrows or weights that angle. Recognized focuses: `reuse`, `quality` (also `simplification`), `efficiency`, `altitude`.
- **Dry run:** "just report", "do not change anything" — present the findings, apply nothing, and ask with `ask_user` before applying anything.
- **Scope:** "the last commit", "staged changes", "this branch", "src/foo.py" — narrow the diff source as below.

## When Not to Use

- The code does not work yet or tests fail: fix it first with `systematic-debugging` and `tdd`.
- You are looking for correctness bugs, security holes, or missing tests: use `code-review`. Report a bug you stumble on separately; never fold a fix into cleanup.
- The code needs a new structure, boundary, or design: use `architecture` or `writing-plans`.
- You do not understand the code yet: read it first; do not "simplify" what you cannot explain.
- There is no diff and no named change: say so; there is nothing to clean up.

## Phase 1 — Capture the Change

1. Confirm the starting point: the work is finished, tests pass, and the diff is small enough to reason about. Find the project folder with `list_content` and `search_content` if needed, then run the tests with `run_command` (a plain-language `description`, `workdir` set to the project folder, e.g. `projects/<name>`), and note the exact command and result. Expected: a passing run recorded before any edit. If tests cannot run, say so and say what you will use to check behaviour instead; never claim behaviour is unchanged without evidence.
2. Capture the diff from the source that matches the request, in this default order:
   ```bash
   git diff                 # uncommitted tracked changes (default)
   git diff HEAD            # include staged changes if the first is empty
   git diff --staged        # "staged changes"
   git diff HEAD~1          # "the last commit"
   git diff main...HEAD     # "this branch" / "this PR"
   git diff -- src/foo.py   # specific files
   ```
   If git shows nothing, fall back to files the user named or files just created or edited in this session. If you cannot find any changed code, say so and stop.
3. Note the diff size. If it is very large (more than about 2000 changed lines), warn the user that a full review will be heavy and offer to scope it down (per folder or per commit) before going on.
4. Read the changed files in full with `read_content`, and their callers with `search_content`. Answer before editing: what is this responsible for, what calls it, what are its error paths, and why might it have been written this way? Check `git log -S <symbol>` or `git blame` for guards and odd code before calling anything dead. Edit only after reading, with `update_content`.

## Phase 2 — Review from Four Angles

Work through all four angles yourself, in order. Skip or narrow only the angles the user's focus excludes. Gather evidence by searching the codebase; a finding from the diff alone is a guess.

### 1. Reuse

Duplication of functionality that already exists. Search utility modules, shared helpers, and adjacent files with `search_content` for existing functions, constants, or patterns the new code could call instead of reimplementing. Flag:

- new functions that duplicate an existing one;
- hand-rolled logic an existing utility already does (string or path manipulation, environment checks, type guards, parsing, date formatting);
- copies of a helper that have drifted from the original.

For each, name the existing thing to use and where it lives (`file:line`). A reuse finding with no pointer to the existing utility is noise; drop it.

### 2. Quality

- **Redundant state:** values that duplicate or could be derived from existing state; caches that need not exist.
- **Parameter sprawl:** new parameters bolted onto a function that should have been restructured.
- **Copy-paste with variation:** near-duplicate blocks that should share one helper.
- **Leaky abstractions:** exposing internals or breaking an existing encapsulation boundary.
- **Stringly typed code:** raw strings where a constant, enum, or registry already exists; check the canonical registry before flagging.
- **Deep nesting:** ternary chains and three-level if/else pyramids; flatten with guard clauses, early returns, or a lookup table.
- **Dead and leftover code:** unused imports and variables, dead branches, unreachable error paths, commented-out code, debug prints, formatting churn unrelated to the task.
- **Wrappers with one caller:** pass-through functions or abstractions that add no clarity; apply the deletion test.
- **Slop:** comments restating the code (`// increment counter` above `count++`), defensive null checks on already-validated inputs, casts that bypass the type system, patterns inconsistent with the rest of the file.
- **Names:** `data`, `temp`, `util`, `handle`, `helper1` where a real name fits.

For each, give the concrete refactor.

### 3. Efficiency

- **Unnecessary work:** redundant computation, repeated reads, duplicate network or API calls, N+1 access patterns.
- **Missed concurrency:** independent operations run one after another.
- **Hot-path bloat:** heavy or blocking work on startup or on a per-request path.
- **TOCTOU checks:** an existence pre-check before an operation where doing the operation and handling the error is safer.
- **Memory:** unbounded growth, missing cleanup, listener or handle leaks; long-lived closures that capture more of the surrounding scope than they need.
- **Overly broad reads:** loading a whole file, table, or response when a slice would do.
- **Silent failures:** empty catch blocks, ignored error returns, bare `except: pass`, `.catch(() => {})` with no handling. Flag these; at minimum the error should be logged or handled. Do not remove error handling as "cleanup" without checking intent.

For each, give the concrete fix and why it is faster or safer.

### 4. Altitude

Changes made at the wrong depth — band-aids layered over shared infrastructure instead of fixes to the infrastructure. Signs of a too-shallow fix:

- a special case in a generic code path for one caller (`if caller == X`, a type check, a magic-value escape hatch);
- a symptom patched at one call site while sibling call sites keep the same flaw;
- a workaround stacked on an earlier workaround;
- a wrapper added to avoid touching the thing that actually needs changing;
- a config flag or option routing around a broken default instead of fixing the default.

For each, name the underlying mechanism the change is dodging and describe the deeper fix: generalize the shared path, fix the root default, or fix the whole class of bug. Note honestly when the deeper fix is large enough to be its own task. Read the surrounding code and check history first: what looks like a band-aid is sometimes a deliberate boundary (compatibility shims, staged migrations, isolation around vendored code). Do not flag those.

## Optional — Parallel Review with delegate_task

The inline pass above is the default. Use parallel delegated reviewers only when `delegate_task` is in the tool list, the diff is moderate, and the user asked for a thorough or parallel review (or the change clearly spans all four angles). Otherwise stay inline.

- Send all reviewers in ONE `delegate_task` call with one task per angle you are using (up to four: reuse, quality, efficiency, altitude). Limits: at most 8 tasks per call, 4 running at once, 180-second timeout, and a summary of at most 4000 characters per task.
- Delegated children are read-only: they cannot edit files or run commands, and they see only the task's `goal` and `context`. Give each task the complete diff (not fragments — cross-file duplication hides in the gaps), the project folder path, the conventions that apply, the finding format, and the evidence rule. Tell it to read the wider codebase read-only and to check history where it can.
- Keep every angle's goal narrow, and drop the angles the user's focus excludes.
- When results return, merge and deduplicate, discard weak or wrong suggestions (you have the most context), and resolve conflicts as below.
- If a task times out, is truncated, or the call fails, cover that angle inline rather than dropping it.
- Say plainly in your report whether the review ran inline or was delegated.

## Findings Format

Write each finding on one line so findings can be merged and sorted:

```
file:line → problem → cost (what is duplicated, wasted, or harder to maintain) → suggested fix | confidence: high/medium/low | risk: SAFE/CAREFUL/RISKY
```

- The **cost** field forces each finding to justify itself. A finding that cannot say what the problem costs is probably a nit.
- **SAFE:** proven not to change behaviour — unused imports, commented-out code, pass-through wrappers, redundant type assertions. Auto-apply these.
- **CAREFUL:** improves without changing semantics — rename a local, flatten a nested ternary, extract a helper, consolidate duplicates. Apply one file at a time with test verification.
- **RISKY:** may change behaviour or break a public contract — N+1 restructuring, public API rename, concurrency change, error-handling change, memory lifecycle change. Flag for the user; do not auto-apply. Altitude findings usually land here.
- Skip nits and style-only churn. Only flag what materially improves the code.

## Phase 3 — Aggregate and Apply

1. **Merge** findings into one list, deduplicating where angles overlap. When two findings target the same line or mechanism, collapse them.
2. **Discard** false positives silently; you do not have to argue with a reviewer.
3. **Resolve conflicts.** Angles can disagree (reuse: "call existing util X"; efficiency: "X is slow, inline it"). Resolution order: correctness > the user's stated focus > readability and reuse > micro-performance. Do not apply a performance "fix" that hurts clarity unless the path is genuinely hot. When two suggestions are mutually exclusive and both defensible, pick the one that touches less code and note the alternative.
4. **Apply in risk order.**
   - SAFE first, then run the tests.
   - CAREFUL next, one file at a time, running the tests after each; revert any change that breaks a test and reconsider.
   - RISKY last: present each with its risk description and test coverage; let the user decide. For a dry run, present all tiers and apply nothing.
5. **Verify.** Run the targeted tests for the touched files and any linter or type check the project uses with `run_command`. At the end of the pass, run the full suite, build, and linter once more. If a change fails, revert that change and report it. Expected: the final runs are recorded with their real output.
6. **Report.** List the simplifications applied, grouped by angle and risk tier; the tests run after each and their result; findings deliberately skipped and why; whether the review was inline or delegated; any separate bug noticed.

## Rules

- Keep behaviour identical: same outputs, same errors, same side effects, same ordering. If unsure a change preserves behaviour, skip it.
- Simplification means easier to understand, not fewer lines. A one-line nested ternary is not simpler than an if/else.
- Editing a test to make a simplification pass means you changed behaviour. Revert the change instead.
- Stay inside the diff. Do not refactor code the task did not touch; note the opportunity instead.
- Do not introduce speculative abstractions, new configuration, new layers, or generic helpers for a second use case that does not exist.
- Do not rename or reformat to personal taste; match the conventions of the files around you. Public names — exports, API routes, database columns, config keys — are contracts: tag renames RISKY, never auto-rename.
- Do not remove error handling, validation, or logging to make code look shorter. An empty catch or ignored error may be intentional; flag it, do not delete it.
- Do not rewrite working code you do not understand. Check history (`git log -S <symbol>`, `git blame`) before deleting a guard.
- Do not simplify performance-critical paths unless you measure a difference.
- Do not mix this pass with feature work or bug fixes in one commit; use `git-commits` to split.
- Keep each step reviewable; batch only changes that are trivially safe.
- Prefer the version that deletes a branch, mode, or layer over one that moves the same logic elsewhere.
- After the pass, offer a review with `code-review` when the user wants a second pair of eyes.
- Track a multi-file pass with `update_plan`; if `update_plan` is not in the tool list, keep the checklist in the reply.
- Related skills: `code-review`, `systematic-debugging`, `tdd`, `architecture`, `git-commits`.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "It is an obvious cleanup, the tests cannot fail" | Run them. "Obvious" is how behaviour changes slip in. |
| "I will fix this unrelated corner while I am here" | Stay inside the diff. Note the opportunity instead. |
| "The code is hard to read, I will restructure the module" | That is a redesign. Use `architecture` or `writing-plans`. |
| "Renaming will make it clearer" | Public names are contracts and taste is not a finding. Local renames only, with tests. |
| "I am sure this guard is dead" | Check history and callers first. If intent is unclear, leave it and mark confidence low. |
| "Fewer lines is simpler" | A nested one-liner is not simpler than an if/else. Easier to follow wins. |
| "There are no tests, so I will just say behaviour is unchanged" | No evidence. Say what you checked and what is unverified, or skip the change. |
| "The reviewer said to drop the catch" | Error handling may be deliberate. Flag it; do not remove it. |
| "I will batch all the safe edits in one go" | Keep steps reviewable. Batch only what is trivially safe. |
| "The diff is huge, I will give reviewers fragments" | Each reviewer needs the complete diff, or scope the pass down first. |
| "Four angles is overkill for a small diff" | The angles are a lens, not a quota. Run them inline; it is one careful pass. |
| "I can fold the bug fix into the cleanup commit" | Bugs and cleanup are separate changes with separate verification. Report the bug separately. |

## Red flags

- Tests modified to make a simplification pass.
- The simplified file is longer and harder to follow than the original.
- Renames that follow personal taste rather than project convention.
- Error handling, input validation, or logging removed.
- A new helper introduced for a single call site that reads fine inline.
- Unrelated files or lines in the diff.
- Dead code left behind as unused imports or unreachable branches.
- A claim that behaviour is unchanged with no test run behind it.
- A public name renamed without a RISKY flag.
- A bug fix folded into a cleanup change.
- Delegated reviewers handed fragments of the diff.
