---
name: subagent-driven-development
description: Use when carrying out an approved plan with a fresh reviewer on every task — each task reviewed before the next starts, whole-branch review at the end
bundle: coding
source: bundled
version: 3
---

# Subagent-Driven Development

Use this skill when the user has an approved implementation plan, the tasks are mostly independent, and `delegate_task` is in your tool list. You implement each task yourself with `tdd`; a fresh read-only review subagent checks each task before the next starts; a fresh read-only review subagent checks the whole branch at the end.

**Why the parent implements.** In Flowr, children of `delegate_task` are read-only: they cannot edit or create files, run commands, ask questions, or delegate. So the parent writes every line, runs every test, and makes every commit. The children supply what the parent cannot give itself: a reviewer with no stake in the work, one per task and one for the whole branch. Children can also carry read-only investigation, for example a sweep dispatched with `dispatching-parallel-agents`.

**Core principle:** Parent implements and commits; a fresh child reviews every task before the next task starts; a fresh child reviews the whole branch before the work is handed back.

**Continuous execution.** Do not stop between tasks to ask whether to continue. The plan is the agreement to proceed. Only the four stops below, or the end of the plan, stop you.

**Rulings, not stalls.** Conflicts, ambiguities and plan defects are decided in the ledger, not put to the user: the spec is the binding authority, the plan is its argument, and your judgment settles what neither answers. Record every decision as `Ruling: <what you decided> — <why> — <what it costs if wrong>` and keep going.

**Four things stop you, and only these:** an irreversible or destructive operation; a security-sensitive action; a side effect outside the project that needs the user's consent (a merge, a push to a shared branch, a publish); and a plan so broken that every path forward is a guess. For those, stop and ask with `ask_user`.

## When to Use

Use when:
- the user has an approved plan and the tasks can be reviewed one at a time;
- `delegate_task` is in your tool list (the Max preset enables it);
- the plan is long enough that a review gate after each task is worth the extra round-trips.

Do not use when:
- `delegate_task` is not in your tool list. Use `executing-plans` instead: you run the plan inline, do the whole-branch review yourself, and say plainly that no reviewer child was available. Never pretend a dispatch happened.
- the tasks are so tightly coupled that no task holds together alone. Return to `writing-plans` or execute inline.
- the user asked for inline execution with one review at the end. Use `executing-plans`.

Compared with `executing-plans`, this skill pays for a fresh reviewer per task and gets a spec-compliance gate and a quality gate before the next task can build on the last. `executing-plans` pays for one context and one review at the end.

## Steps

1. Find the project, read the plan and spec, and prepare the ledger (Setup).
2. Create the branch and write the ledger identity before touching code.
3. Scan the plan for conflicts between tasks; rule on each and record it.
4. For each task: record BASE, implement it with `tdd`, commit, package the review, dispatch a read-only task reviewer, run the fix loop until clean, append the completion line to the ledger.
5. After the last task: package the whole branch, dispatch a fresh whole-branch reviewer, re-grade its findings, run one fix pass for Critical and Important findings, and report.

## Setup

1. **Find the project folder.** Use `list_content` and `search_content` to locate it, for example `projects/<name>/`. All `run_command` calls for this project pass `workdir` as that folder relative to the vault root, with a plain-language `description`.
2. **Branch first.** Run `git branch --show-current` with `run_command` and `workdir`. If it prints `main` or `master`, create a branch before your first edit (`git switch -c <plan-name>`), unless the user explicitly asked to work on main. Name the branch in your final report. "Execute the plan" is not consent to commit on main.
3. **Read the plan.** Read the plan note with `read_content` (find it with `search_content` if no path was given). Note its Context, Global Constraints, each task's text, and the test command. Read any spec the plan names; the spec is the authority the plan argues from, so conflicts inside the plan resolve against it. If no spec is reachable, write a ledger note saying so; rulings without a spec are provisional.
4. **Create the ledger.** Use `create_content` to make a note beside the plan, for example `docs/plans/<plan-name>-ledger.md`, with the first line `# SDD ledger — plan: <plan path>`. The ledger is the durable record:
   - a `Task <N>` heading for each task, appended after each task completes;
   - every `Ruling:` line;
   - every deferred minor;
   - the BASE and HEAD commit for each task.

   Use `update_content` with `append` to add lines. `update_plan` is a live view only (and may not be in the tool list); the ledger is what survives compaction. After compaction, trust the ledger and `git log` over your recollection — never redo a task that has a `Task <N>: complete` line.
5. **Create the todo list.** If `update_plan` is in the tool list, make one step per task plus the final review. Otherwise the ledger doubles as the checklist.
6. **Pre-flight conflict scan.** Before Task 1, read all tasks and for every task that consumes what an earlier task produces, write one ledger row: the two tasks, what one produces against what the other consumes, and what you found. Rule on each conflict with the spec as authority and record the ruling beside the row. If the tasks share nothing, write `Pre-flight: no shared interfaces`. Then start Task 1.
7. **Load `tdd` and `code-review`.** Read both with `read_skill` now. `tdd` governs every task the parent implements; `code-review` holds the reviewer brief and report shape every child review uses.

## The Task Loop

### 1. Record BASE

Run `git rev-parse HEAD` with `run_command` in the project folder and record it as BASE for this task. BASE is what the review range is cut from — never `HEAD~1`, which silently drops all but the last commit of a multi-commit task.

If `update_plan` is available, mark this task in progress.

### 2. Implement the task yourself

Follow `tdd` for every behaviour the task adds or fixes:

1. Read the task text from the plan again; do not work from memory.
2. Write the failing test first, run it, and watch it fail for the right reason.
3. Write the smallest code that passes it.
4. Run the test, then the full suite, and read the output.
5. Commit as the plan's commit steps say (use `git-commits` for the message and staging).

Edit files with `update_content` after reading them with `read_content`; never edit a file you have not read. Every `run_command` needs a plain-language `description`. If a command is denied by approval policy, do not retry: record the refusal in the ledger and tell the user.

If reality contradicts the plan, rule on the smallest change that satisfies the spec and record `Task <N>: Ruling: <finding> — <what you decided and why>` in the ledger. If the code is wrong, use `systematic-debugging` instead of patching the symptom.

### 3. Package the review

Create a review note with `create_content` in a folder beside the plan, for example `docs/plans/<plan-name>-reviews/task-<N>.md`. The reviewer child cannot run commands, so this note is its evidence. It contains:

- the task number and the task text verbatim, plus every Global Constraint that binds it, verbatim;
- BASE and HEAD (`git rev-parse HEAD`), and `git log --oneline <BASE>..<HEAD>`;
- `git diff --stat <BASE>..<HEAD>` and `git diff -U10 <BASE>..<HEAD>`, full output;
- the test evidence: each command run, its exit code, and the last summary line; any failure or skipped test;
- rulings made during this task, and any interface this task produced or changed.

Never dispatch a task reviewer without a review package. Never paste the diff into the child's `context` as well — give the child the note path.

### 4. Dispatch the task reviewer

Call `delegate_task` with one task. The child sees nothing of this chat: everything it knows is the `goal` and `context` you write. Use the reviewer brief in `code-review` as the shape and fill in:

- **goal:** review task `<N>` against its brief and report findings;
- **context:** the vault path of the review note; the spec path if one exists and the note does not quote it; the report shape (verdict, spec compliance, strengths, Critical/Important/Minor findings with file:line and fix, declined to judge, cannot verify); the 4000-character summary limit, with instructions to return findings and evidence only.

Rules for the dispatch:
- One reviewer per task. Never dispatch two for the same task, and never dispatch reviewers for several tasks in parallel.
- Do not pre-judge. Never tell the reviewer to ignore a point, "don't flag X", "at most Minor", or "the plan chose this". If you think a finding is a false positive, let it come back and adjudicate it.
- Do not ask it to re-run tests; it cannot run commands. The review note carries the test evidence.
- Do not add open-ended directives ("check all uses", "run race tests if useful") without a concrete reason tied to this task.
- One child is the whole review; it cannot delegate further.
- A child gets 180 seconds and returns one summary; scope it to this task's diff.

If the child fails (its result is error text) or returns an unusable report, re-dispatch once with a narrower scope. If it fails again, perform the task review yourself with `code-review` and record in the ledger and final report that the task review was done by the author.

### 5. The fix loop

The loop triggers on a spec-compliance failure, any Critical or Important finding, or a "cannot verify" item you confirm as a real gap. Minor findings never enter the loop: append `Task <N>: minor (deferred): <one line>` to the ledger and carry them to the final report.

Each round has the same shape. The cap is three rounds per task.

1. Fix the open Critical and Important findings yourself, one at a time, with `tdd`: a test that fails without the fix, the fix, the test passing, the full suite green, a commit. No fix without a test that failed first.
2. Record the reviewed HEAD before fixing (`git rev-parse HEAD`). Create a fix-review note containing only the fix diff (`<reviewed HEAD>..<HEAD>`), the list of open findings, and the test evidence. Dispatch a scoped re-review child: "For each listed finding, is it addressed? Did the changed lines introduce a new Critical or Important problem? Do not audit untouched code." Ask for one verdict per finding.
3. Re-review says addressed → append `Task <N>: round <K>: <finding> addressed — <test> RED→GREEN, suite <N>/<N>`. New findings on untouched code → ledger, not the loop. A finding on the changed lines that is still real → next round.
4. After three rounds, stop looping. The failure is structural. Adjudicate each remaining Critical or Important finding: fix it with a different approach, or record `Ruling: <finding> — <why the code stands> — <cost if wrong>`. Never drop a finding silently.

A task moves on only when every Critical or Important finding is either fixed or parked with a ruling at the cap. If the re-review child fails, re-dispatch once or verify the fix yourself with the full suite and record that the round was self-checked.

### 6. Complete the task

Append to the ledger (same message as the plan update if possible):

- `Task <N>: complete (commits <base7>..<head7>, tests: <command> → exit 0 — <last line>, review clean)`
- `Task <N>: complete (commits <base7>..<head7>, <K> parked)` after the cap.

Mark the step done with `update_plan` (or tick the ledger checklist) and start the next task.

## Final Whole-Branch Review

When every task is complete:

1. Compute the branch base: `git merge-base main HEAD` (or the base recorded at setup) in the project folder. Run `git log --oneline BASE..HEAD`, `git diff --stat BASE..HEAD`, and `git diff -U10 BASE..HEAD`.
2. Create a whole-branch review note with the same contents as a task package, plus the merge base, the plan and spec paths, every `Ruling:` line from the ledger, every deferred minor, and the test commands and results for the branch.
3. Dispatch one fresh reviewer child with the reviewer brief from `code-review`: the whole-branch note, the plan and spec paths (the child reads them with `read_content`), the plan's Review Focus or risky inputs if it has them, and the ledger rulings so it can weigh the calls you made. Tell it to read the changed files in full and check their callers with `search_content`. This is the one fresh context the whole run buys — do not replace it with your own read of the diff, and do not skip it.
4. If the child fails or times out, re-dispatch once with a narrower instruction; if it fails again, perform the whole-branch review yourself with `code-review` and say in your final report that the final review was a self-review, which is weaker than a fresh reviewer.
5. Re-grade the findings before acting on any of them. The reviewer's severity labels are advice; the gate is yours. Grade by effect: the spec is a vision document, and a finding's grade is what a reasonable person using this software gets if it ships, not whether the spec names the trigger. Treat "Declined to judge" as your list: rule on every line and ledger it as `Final: Ruling: <behaviour set aside> — <what a reasonable user gets and why that stands, or why it is now a finding> — <cost if wrong>`.
6. Critical and Important findings enter ONE fix pass by the parent: each fix is verified by `tdd` — a test that reproduces the finding, watched failing, then passing — followed by the full suite. Commit. Record `Final: fixed <finding> — <test> RED→GREEN, suite <N>/<N>`. Do not dispatch a second whole-branch review: the covering tests answer "addressed" and the green suite answers "broke nothing". Minor findings go to the ledger as `Final: minor (deferred): <one line>` and to the final report. A finding you decide not to fix is a ruling (`Final: Ruling: ...`), with its cost if wrong.
7. There is no second fix pass. When the fix pass is done and the suite is green, mark all plan steps done.

## Finish

Report to the user, in this order:

- the branch name and commit range;
- one line per task: commit range, tests run and result, review outcome;
- the final whole-branch verdict, the fix pass (if any), and the full test result;
- every `Ruling:` and `Final: Ruling:` line, in order, each with its cost if wrong — these are decisions taken on the user's behalf and must reach them;
- every deferred minor;
- where the ledger and review notes live in the vault.

Do not merge, push, or open a pull request unless the user asked. Use `finishing-a-branch` if the user wants to finish the branch.

## Rules

- The parent implements and commits; children review. A child never edits, never runs commands, never asks the user, and never delegates.
- Every task gets its own review before the next task starts. Implementer self-review never replaces the task review.
- Never review an empty range or use `HEAD~1` as BASE. Record BASE before each task.
- Findings are fixed or ruled on; nothing is silently dropped.
- No fix without a test that failed first.
- One reviewer per task, one reviewer for the final branch. More reviews are not rigor; they are duplicate seats.
- The ledger is written as you go, not at the end.
- Do not stop between tasks. Only the four stops stop you.
- Read-only investigation that splits into independent parts can go to parallel children via `dispatching-parallel-agents`; the parent still implements and verifies.
- Keep `run_command` calls non-interactive, with a plain-language `description`, and `workdir` set to the project folder.
- If approval policy denies a command, do not retry; record it and tell the user.

## Verification

Before moving past a task:
- the ledger has BASE, HEAD, the test command and its result, and either `review clean` or the parked findings with rulings;
- the review package for the task exists and names the commits;
- every Critical or Important finding from the latest review is fixed with a test or parked with a ruling.

Before finishing:
- every task has a `Task <N>: complete` line;
- the final review exists and its findings were re-graded, fixed, or ruled on;
- the full suite passed after the last fix, and that result is quoted;
- the ledger and review notes exist where the report says they are.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "Children are read-only, so I have to do everything and this skill does not apply" | The roles are swapped for Flowr: the parent implements and commits, the children review each task and the whole branch. That is the point of the skill. |
| "The task is small, skip its review and rely on the final one" | The per-task review is what stops one task's defect from seeding the next. Never skip it. |
| "I'll review my own task, a child is overhead" | Same author, same blind spots. The child is the only fresh reviewer; the task review is the gate. |
| "No `delegate_task` in the tool list, I'll still run this and skip the reviewer" | Without `delegate_task`, use `executing-plans` and say the work ran inline. Never pretend a dispatch happened. |
| "I'll fix the finding and move on" | The parent does fix, with a test that fails first and a scoped re-review of the fix. An untested fix is a guess. |
| "One more round will converge" | Past the cap the failure is structural. Adjudicate and record the ruling. |
| "The reviewer said Minor, so it is Minor" | Re-grade by what a reasonable person using the software gets. The label is advice; the gate is yours. |
| "Telling the reviewer to ignore this point saves a loop" | Pre-judging hides real findings. Let the reviewer raise it and adjudicate afterwards. |
| "The re-review should check everything again" | Scoped re-reviews verify the listed fixes; new findings on untouched code go to the ledger. |
| "The ledger is overhead, `update_plan` tracks it" | `update_plan` is a live view that may not exist and does not survive compaction. The ledger is the record you resume from. |
| "I remember which tasks are done" | After compaction you do not. Trust the ledger and `git log`. |
| "The child said the fix is good" | A fix is verified by a test that failed first and a green suite, not by a report. |
| "The reviewer is slow, I'll just report that tests pass" | Tests passing is not a review. Report the real review state. |
| "Iterate with a fresh implementer child per round" | Children cannot edit. The parent is the implementer; a fresh reviewer per round is the cross-check. |

## Red Flags

- Starting Task N+1 before Task N's review is clean or its findings are parked with rulings.
- Dispatching a task reviewer without a review package, or with BASE set to `HEAD~1`.
- Telling the reviewer what to ignore, or "at most Minor".
- A child `context` with no vault paths — the child sees nothing of the chat and cannot guess where things are.
- Expecting a child to edit a file, run a test, or ask the user — it cannot.
- Skipping the task review because the task is small.
- Tracking progress only in `update_plan` or only in your memory.
- A Critical or Important finding dropped without a fix or a ruling.
- A fix with no test that failed first.
- Starting work on `main` without the user's explicit consent.
- Dispatching two reviewers for the same task.
