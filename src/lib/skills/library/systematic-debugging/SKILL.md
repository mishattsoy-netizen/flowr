---
name: systematic-debugging
description: Use when something is broken, a test fails or a bug appears — build a tight failing repro, trace the root cause and fix it once
bundle: coding
source: bundled
version: 2
---

# Systematic Debugging

Use this skill when a bug, a test failure, a crash, or an unexpected result needs a root cause instead of a guess.

## Core principle

Always find the root cause before attempting a fix. A change that only hides the symptom is a failure, even when the symptom goes away.

## The Iron Law

```
NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST
```

Until Phase 1 is finished, you have nothing to fix yet.

## The feedback loop rule

Before reading code to build a theory, create or find one tight command that fails on the user's exact symptom and passes once the bug is fixed. The loop is the debugging work: it is how a guess becomes evidence.

A tight loop is fast, deterministic, runnable through `run_command` without a person in the middle, and sharp enough to catch this bug — it asserts the symptom the user reported, not merely "did not crash".

When a clean reproduction is hard, spend disproportionate effort on the loop. A failing repro you can run ten times a minute is worth more than an hour of reading code. Guessing without a red-capable loop is the failure this skill exists to prevent.

## When to use

Use it for any technical issue: a failing test, a bug in production, a crash, wrong output, a performance problem, a build failure, an integration that stopped working.

Use it especially when:

- time pressure makes guessing tempting
- a "quick fix" looks obvious
- you have already tried a fix and it did not hold
- you do not fully understand the behaviour

Do not skip it because the issue looks simple, or because the user wants it fixed now. Simple bugs have root causes too, and this process is faster than thrashing.

## Steps

The four phases, in order. Complete each before starting the next.

### Phase 1 — Root cause investigation

1. **Read the error.** Read the message, the whole stack trace, and every warning around it. Note the file, line, and error code. Use `search_content` to find the error string in the code so you land on the line that raises it.
2. **Reproduce the symptom.** Build the tight loop described above and run it with `run_command` (plain-language `description`, `workdir` set to the project folder). Confirm you see the same failure the user reported.
   - If you cannot reproduce it, you are not ready to fix it. Gather more data: a fix for a bug you cannot trigger is a guess.
   - If the bug is intermittent, raise the reproduction rate until it is debuggable: repeat the trigger many times, add load, narrow timing windows, or insert delays. A bug that fails half the time can be debugged; one that fails once in a hundred runs cannot.
   - Ways to build a loop, roughly in order of preference: a failing test at the seam that reaches the bug; an HTTP script against a dev server; a CLI run with fixture input, comparing output against the expected output; a headless browser script asserting on DOM, console, or network; a replay of a captured request or payload; a throwaway harness that boots the smallest slice of the system and calls the failing path; a property or fuzz loop for intermittent wrong output; a bisection script for a bug that appeared between two known-good states; a differential run comparing old against new, or two configs; a scripted human step as a last resort.
3. **Tighten the loop.** Make it faster (cache setup, narrow the scope). Make the signal sharper (assert the exact symptom, not generic success). Make it more deterministic (pin the clock, seed randomness, isolate the filesystem, freeze the network).
4. **Check what changed.** Run `git status --short`, `git diff --stat`, and `git log --oneline -10` with `run_command`, then `git diff` on the suspect files. Look at new dependencies, config edits, and environment differences. A fresh break usually has a fresh cause.
5. **Isolate the failing layer.** When several parts are involved (for example interface, API, service, database, or CI, build, sign), instrument each boundary: log what enters the component, log what leaves it, check config propagation, read the state at each layer. Run once to see where the bad data appears. Then investigate that component only.
6. **Trace the value back to its origin.** Where did the bad value come from? Who called with it? Keep going up the call chain until you reach the source, and fix the source, not the line where the error surfaced. Backward tracing, stack capture, and bisecting the test that pollutes state are covered in `references/debugging-techniques.md`.

Phase 1 is done when you can say what is wrong, where it starts, and why it happens. Until then, do not propose a fix.

### Phase 2 — Pattern analysis

1. **Minimise the reproduction.** Once the loop is red, cut it down to the smallest scenario that still fails: remove inputs, callers, config, data, and steps one at a time, re-running after each cut. Stop when removing anything else makes it pass. A minimal repro narrows the hypotheses and is usually the regression test.
2. **Find a working example.** Locate similar code in the same project that does work. Search with `search_content`.
3. **Compare against the reference.** If you are implementing a documented pattern, read the reference or the documentation completely, not the first example in it. Partial understanding is where bugs come from.
4. **List the differences.** Every difference between the working and the broken case, however small. Do not assume "that cannot matter".
5. **Understand the dependencies.** What else does this code need — settings, config, environment, data shape, ordering? What does it assume about its caller?

### Phase 3 — Hypothesis and test

1. **Form hypotheses that can be falsified.** Write three to five plausible causes before testing any of them. Rank them by likelihood and by how cheap they are to check. For each, state the prediction: "if X is the cause, then observing or changing Y will do Z." A hypothesis that predicts nothing is a hunch; drop it or sharpen it. When several remain plausible and the user is available, state the ranked list in your reply or ask with `ask_user` — their knowledge of the system can re-rank it at once.
2. **Test with the smallest probe.** One variable at a time. Prefer a debugger or a REPL inspection to another log line; one breakpoint beats ten prints. If you add temporary logging, tag every line with a unique marker such as `[DEBUG-a4f2]` so cleanup is one search.
3. **Read the result.** Confirmed: move to Phase 4. Not confirmed: remove the probe, and form a new hypothesis from the new evidence. Never stack a second fix on a failed first one.
4. **When you do not know, say so.** "I do not understand X yet" is a finding. Do not pretend to know, and do not edit code to see what happens. Ask the user, read the library's documentation or its source, add evidence.

### Phase 4 — Fix

1. **Write the failing test first.** Turn the minimal repro into a test that fails on the current code and passes once the bug is fixed. Follow the `tdd` skill: watch it fail before touching the code. If the project has no test framework, a one-off script that exits non-zero while the bug is present is the minimum.
2. **Make one fix for the root cause.** The smallest change that removes the cause. No "while I am here" cleanup, no renames, no bundled refactor.
3. **Verify the fix.** Run the regression test, then the project's whole suite, then the original repro from Phase 1. Use `verification` before claiming the bug is fixed.
4. **If the fix did not work, stop.** Count the fixes you have tried. Under three: go back to Phase 1 with the new information and investigate again — do not add a second patch on top. Three or more: stop fixing and question the design, below.
5. **Add defence in depth after the cause is fixed.** Add validation at each layer the bad value passes through — the entry point, the business rule that depends on it, an environment guard, and debug logging — so the same bad value cannot reach the dangerous line by another path. Layers and examples are in `references/debugging-techniques.md`.

### When three fixes fail — question the design

If three fixes in a row did not hold, the problem is the design, not the line. The signals:

- each fix reveals new shared state or coupling in another place
- each fix needs a large refactor to implement
- each fix creates new symptoms somewhere else

Stop and ask the fundamentals: is this pattern sound, or are we defending it out of inertia? Should the structure change rather than the symptom be patched again? That is the user's decision: explain what you found and ask with `ask_user` before attempting a fourth fix. A fourth attempt on the same design is a guess with a schedule.

## Rules

- No fix before the cause is found. A patch that makes the symptom disappear is not a fix.
- One hypothesis at a time, one variable per experiment. Revert an experiment that failed before trying the next.
- Reproduce before the fix and again after it; the original symptom must be gone.
- Minimal fix only. No bundled refactors, renames, or style changes in the bug fix.
- Keep the regression test. A bug fix without a test invites the bug back.
- Read vault notes with `read_content`, `search_content`, and `list_content`; use `run_command` only for commands such as tests, builds, searches, and git.
- Every `run_command` call needs a plain-language `description`, with `workdir` set to the project folder in the vault. If the approval policy denies a command, do not retry it — tell the user the exact command and why it is needed.
- Track the phases with `update_plan` when the bug is not a one-liner; if `update_plan` is not in the tool list, keep the phase list in the reply or a vault note.
- Do not guess at a library's behaviour. Read its documentation or its source.
- Related skills: `tdd` for the regression test, `verification` before reporting, `code-review` after the fix, `simplify-code` if the fix needs cleanup.

## Red flags

- "Quick fix now, investigate later."
- "Just try changing X and see if it works."
- "It is probably X" — fixing an assumption you have not confirmed.
- "I do not fully understand, but this might work."
- Several changes in one edit, then a test run.
- A fix proposed before the data flow is traced.
- Cannot reproduce the bug, but "fixed" it anyway.
- Adding a try/catch or a null check to silence an error without knowing why the value was bad.
- The same fix failed twice and you are trying a third variant.
- "One more attempt" after two fixes have already failed.
- Each fix reveals a new problem in a different place.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "The issue is simple, no need for the process" | Simple issues have root causes too, and the process is fast for them. |
| "There is no time, it is an emergency" | Systematic debugging is faster than guess-and-check thrashing. |
| "Just try this first, then investigate" | The first fix sets the pattern. Do it right from the start. |
| "I will write the test after confirming the fix works" | Untested fixes do not stick. The failing test is what proves it. |
| "Several fixes at once saves time" | You cannot tell what worked, and you add new bugs. |
| "The reference is long, I will adapt the pattern" | Partial understanding guarantees bugs. Read it completely. |
| "I can see the problem, let me fix it" | Seeing the symptom is not understanding the cause. |
| "One more fix attempt" (after two failures) | Three failures mean the design is wrong. Question it; do not patch again. |
| "It is flaky, there is nothing to find" | A flaky bug has a cause. Raise the reproduction rate until it shows. |

## Quick reference

| Phase | What you do | Done when |
|---|---|---|
| 1. Root cause | Read the error, build a tight red loop, check recent changes, instrument boundaries, trace the value back | You can say what is wrong, where it starts, and why |
| 2. Pattern | Minimise the repro, find a working example, compare, list differences | You know what is different about the broken case |
| 3. Hypothesis | Rank falsifiable causes, test one with the smallest probe | One cause is confirmed by evidence |
| 4. Fix | Failing test, one fix at the root, verify, add defence in depth | The bug is gone, the suite passes, no new failures |

## When the process finds no root cause

If the investigation genuinely shows the cause is environmental, timing-dependent, or external:

1. You have completed the process — that is the finding.
2. Document what you investigated and what you ruled out.
3. Add the handling the failure needs: a retry with a limit, a timeout, a clearer error message.
4. Add logging so the next occurrence leaves evidence.

Most "no root cause" verdicts are an incomplete investigation. Before you accept one, say which layers you ruled out and how you ruled them out.

## Supporting techniques

Read `references/debugging-techniques.md` with `read_skill({name: 'systematic-debugging', file: 'references/debugging-techniques.md'})` for the detail and code:

- **Root-cause tracing** — follow a bad value backward through the call chain to the line that produced it. Log before the dangerous operation, capture the stack, and bisect the tests when state leaks between them.
- **Defence in depth** — after the fix, validate at every layer the value passes through: entry point, business rule, environment guard, debug logging.
- **Condition-based waiting** — replace arbitrary sleeps in tests with a poll for the condition plus a timeout. A flaky timing failure is a bug in the test.
