---
name: executing-plans
description: Use when carrying out an existing implementation plan task by task in the current session
bundle: coding
source: bundled
version: 2
---

# Executing Plans

**Announce at start:** "I'm using the `executing-plans` skill to carry out this plan."

Execute the plan yourself, task by task, in this session: no fresh implementer per task and no reviewer per task. One review of the whole branch at the end.

**Core principle:** The plan already did the thinking. Execute it exactly, prove each step with a test you watched fail and then pass, and leave a record that survives your own forgetting.

**Why inline:** `subagent-driven-development` pays for a fresh context and a review gate on every task. Inline execution pays for one context (yours) and one review at the end; it is cheaper and faster, and a fully specified plan is nearly transcription plus testing. What it gives up is a fresh context per task and a second pair of eyes per task. This skill keeps that value by other means: the plan note is the brief, the ledger note is your memory, TDD is the per-task gate, and the end review is the second pair of eyes. Tell the user this trade-off when they choose inline.

**Never on main:** if the project is on `main` or `master`, your first action is to create a branch for this plan (see Setup). No commit of this plan lands on main unless the user explicitly asked for main.

**Narration:** between tool calls, say at most one short line; the ledger and the tool results carry the record.

**Continuous execution:** Do not pause to check in with the user between tasks. They chose inline execution to spend less, not to answer "should I continue?" after every task. Execute every task in the plan without stopping.

**Rulings, not stalls.** Conflicts, ambiguities, plan defects — decide them. The spec is the binding authority, the plan is its argument, and your judgment settles what neither answers. Record every decision in the ledger as `Ruling: <what you decided> — <why> — <what it costs if wrong>`, and keep going. Deviating from the plan without a ledgered ruling is a decision made in secret.

Four things stop you, and only these: an irreversible or destructive operation; a security-sensitive action; a side effect outside the project that norms say to ask about first (a merge, a push to a shared branch, a publish); and a plan so broken that every path forward is a guess. For those, stop and ask with `ask_user`.

## When to Use

- There is a plan note from `writing-plans` and the user chose inline execution at the handoff.
- The environment does not offer the `subagent-driven-development` option (no delegation tool is in the tool list) — run the plan here.
- Tasks are mostly independent — the same precondition as `subagent-driven-development`.

Prefer `subagent-driven-development` when the user wants a review gate on every task, or the plan is long enough that its later tasks would run on a compressed context. Inline execution over a long plan still works — the ledger is what makes it recoverable — but the last tasks get the least of you.

## Setup

1. **Read the plan.** Find the plan note and read it in full with `read_content`. If the plan exists only in the chat, save it as a note under `plans/` first. Note the project folder, the Global Constraints, the execution section and the Review Focus.
2. **Read the spec.** If the plan names a Spec note, read it with `read_content`. The spec is the authority the plan argues from; conflicts inside the plan resolve against it. If no spec is reachable, record that in the ledger at step 4 — rulings made without one are provisional.
3. **Branch before the first edit.** Run `git branch --show-current` with `run_command`, the project folder as `workdir`, and a plain-language `description`. If it prints `main` or `master`, create a branch named after the plan before touching any file: `git switch -c <plan-name>`. This is not a stop: it needs no permission, so do it and keep going. Commit on main only when the user has said in so many words to work on main. "Execute the plan", "implement it" and "go ahead" are requests to do the work, not consent to put it on main. Name the branch in your final message.
4. **Start the ledger.** Conversation memory does not survive compaction, and an executor that loses its place re-implements tasks whose commits already exist. The record is a ledger note beside the plan, created with `create_content({ title: '<plan title> — progress', parent_path: 'plans', content: '# Ledger — <plan note path>\n' })`; its first line names the plan note's vault path. Check `list_content({ path: 'plans' })` for an existing ledger for this plan first:
   - If its first line names this plan, tasks with a `Task <N>: complete` line are DONE — do not redo them; resume at the first task without one. Their commits exist in git even when your context no longer remembers making them: after compaction, trust the ledger and `git log` over your own recollection.
   - A ledger whose first line names a different plan belongs to that plan: leave it alone and start your own.
5. **Mirror the checklist.** If `update_plan` is in the tool list, create one step per task plus the final review, mark the current task `in_progress` and only that one. The ledger is the durable record; `update_plan` is the live view. If `update_plan` is not in the tool list, the ledger is the checklist and the reply carries a short list.
6. **Load `tdd`.** Call `read_skill({ name: 'tdd' })` now, before Task 1. It governs every step of every task; a plan whose steps already say "write the failing test first" does not exempt you from reading it.
7. **Pre-flight scan.** Before Task 1, scan the plan for conflicts between tasks. The Interfaces blocks say where to look: for every task that consumes what an earlier task produces, add one ledger row — the two tasks, what one produces against what the other consumes, and what you found. Tasks that share nothing get no row; a plan whose tasks share nothing gets the single line `Pre-flight: no shared interfaces`. Rule on each conflict a row surfaces with the spec as the binding authority, record the ruling beside its row, and start Task 1. Each task's own text is checked when you read that task, not here.

## The task loop

Everything you print and every tool result stays in your context for the rest of the session. Keep the window small: read the task you are on, not the whole plan again, and narrow a test run to the failing test rather than pulling a whole suite's output into a step you are debugging. Bookkeeping rides along with work: append the ledger line in the same turn as the commit or the test run, never in a turn of its own.

### 1. Take the task

- Re-read the task's section of the plan note with `read_content`, including tasks you remember from setup: what you remember is a summary, and the note has the exact values, signatures and test cases.
- Mark the task `in_progress` in `update_plan` (or in the ledger when `update_plan` is absent).

### 2. Work the steps

The plan's steps are already in RED–GREEN order. Follow them in that order under `tdd`: each test step's code is written first and run first. Watching the test fail is a step, not a formality — a test that passes before the implementation exists is a finding about the test.

Every step that runs a command has an Expected line. Run the command with `run_command` (project folder as `workdir`, a plain-language `description` such as "Run the token guard tests after adding the expiry check"), read the real output, and compare. Three outcomes:

- **It matches.** Go to the next step.
- **The code is wrong.** Call `read_skill({ name: 'systematic-debugging' })` and find the cause. Never patch the symptom to make the step's output match.
- **The plan is wrong** — a step contradicts the spec, an interface from an earlier task does not match what this task consumes, a command cannot work. Rule on the smallest change that satisfies the spec, and ledger it as `Task <N>: Ruling: <finding> — <what you decided and why>`, then continue. The ruling is carried in the ledger, not in your memory: later tasks that touch the same interface read it there.

A command denied by approval policy is not retried: tell the user it was denied and treat the step as blocked, not passed.

Commit as the plan's commit steps say; call `read_skill({ name: 'git-commits' })` before the first commit — it governs the message and staging. A task that spans several commits is fine. Do not commit with `--no-verify` unless the user asks.

### 3. Meet the completion contract

Before writing a task's ledger line, all of the following are true, with evidence in this session — not inferred because the diff looks right:

- Every test the task names exists and ran in this task, and you read the output.
- The task's final test run passed, and you have its command, exit status and summary line to record.
- Every Expected line in the task was compared against real output.
- Every deviation from the plan has a `Ruling:` line in the ledger.
- The work is committed as the plan's commit steps say (or the plan has no commit step).

Call `read_skill({ name: 'verification' })` before making the claim. If any item is missing, the task is not complete: finish it.

### 4. Complete the task

Run the task's final test command (the whole command the task names, with `run_command`, project folder as `workdir`). Only if it passes, append one line to the ledger note using `update_content`'s append mode:

`Task <N>: complete (commits <first7>..<last7>, tests: <command> → exit 0 — <summary line>)`

A failing run records nothing; the task is not complete. When the line is written, mark the task done in `update_plan` if it is in the tool list, and take the next task.

## Final review

Before the review, finish the plan's closing sections.

The last task's section ends where the plan's closing sections begin (the headings after the tasks). Read them from the plan note and run every check they name, comparing each Expected line; fix any failure like a failing step before building the review. Plan-authoring sections such as Self-review and Handoff are not steps.

1. **Assemble the review package.** In the project folder, run `git merge-base <base-branch> HEAD`, `git log --oneline <merge-base>..HEAD`, `git diff --stat <merge-base>..HEAD` and `git diff <merge-base>..HEAD`. The package is those commits and the diff, the changed file paths, the plan note path, the spec note path, the plan's Review Focus lines verbatim, and the ledger's `Ruling:` lines.
2. **Use a fresh reviewer when delegation is available.** If `delegate_task` is in the tool list, call it with one task whose `goal` asks for a code review of the branch and whose `context` carries: the project folder, the merge-base and head commits, the changed file paths (the reviewer opens them with `read_content`), the plan note path, the spec note path, the Review Focus lines verbatim (the input classes and failure modes the plan's tests do not exercise — the reviewer checks each one deliberately), the ledger's `Ruling:` lines so it can weigh the calls you made, and the `code-review` skill name. Ask for findings graded Critical, Important or Minor, each with file, line, why it matters and a concrete fix. The reviewer is read-only and has a short time budget; keep the brief to the range and the paths. This is the one fresh context the whole run buys: do not skip it, and do not replace it with your own read of the diff.
3. **Without `delegate_task`, review it yourself.** Call `read_skill({ name: 'code-review' })` and perform that review against the same package as a separate pass after the last task's ledger line. Write `Final review: self-review (no delegation tool)` to the ledger, and say so in the final message: a self-review by the author is weaker than a fresh reviewer, and the user decides whether that is enough before merge.
4. **Re-grade, then gate.** The reviewer's severity labels are advice; the gate is yours. Re-grade first by effect: a finding's grade is what a reasonable person using this software gets if it ships, not whether the spec names the input that triggers it. Then:
   - **Critical and Important** enter the fix pass.
   - **Minor** goes to the ledger as `Final: minor (deferred): <one-liner>` and to the final message under "Deferred minors". Minors never enter the fix pass and are never rulings — a ruling is a decision about a conflict, not a note that a polish suggestion was declined.
   - Any behaviour the reviewer declined to judge is yours to rule on: `Final: Ruling: <behaviour> — <what a reasonable user gets and why that stands> — <cost if wrong>`.
5. **One fix pass.** Fix the Critical and Important findings yourself — you are the implementer here — in one pass. Each fix is verified by TDD, not by a second review: write the test that reproduces the finding, watch it fail, make it pass, then run the whole suite. Record each as `Final: fixed <finding> — <test name> RED→GREEN, suite <N>/<N>`. A fix with no test that failed first is not verified; a suite that is not green means the pass is not over. Do not send the work for another review: the covering test answers "fixed" and the green suite answers "nothing broke". A finding you decide not to fix is a ruling — `Final: Ruling: <finding> — <why the code stands> — <cost if wrong>` — and reaches the user in the rulings list. There is no second fix pass.

## Finish

1. Read the ledger note back and collect every line containing `Ruling:` into the final message under "Rulings I made", in the order you made them, each with what it costs if wrong. Collect every `minor (deferred)` line under "Deferred minors". Both lists are exhaustive: the final message is the only place the decisions you took on the user's behalf, and the findings you chose not to act on, reach them. Add a short "Noticed, not changed" line for anything out of scope you left alone.
2. Leave the plan note and the ledger note in the vault. They are the record; do not delete them with `delete_vault_items` unless the user asks.
3. Call `read_skill({ name: 'finishing-a-branch' })` and use it to merge, push, hand over or discard the branch.

## Rules

- One step at a time. Finish and verify the current step before starting the next.
- The spec is the authority and the plan is its argument. Do not rename files, reorder steps or skip steps to save time.
- Read the task from the plan note at every task boundary; do not work from memory.
- No out-of-scope refactors. Do not fix unrelated code, rename things or clean up files the plan does not mention. Note the issue in the ledger and in the final message instead.
- If a step needs new behaviour, write the test first under `tdd`; never add untested code because "it is just a helper".
- Every `run_command` call needs a plain-language `description`, and commands must be non-interactive. If one is denied by approval policy, do not retry it — tell the user it was denied.
- Ledger a ruling in the same turn as the work it changes; an unledgered deviation is a decision made in secret.
- Do not ask "should I continue?" between tasks. Only the four stops stop you.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "They said implement it, and the repo is on main, so main is fine" | The request is to do the work, not where to put it. Branch first; the user merges when ready. |
| "I remember what Task N says" | You remember a summary. The note has the exact values. Read it. |
| "The plan's code is right, so skip watching the test fail" | A test you never saw fail proves nothing. It is one step. Run it. |
| "I'll run the full suite at the end instead of at each step" | Per-step runs show which step broke it. The task-end run is the contract, not a substitute. |
| "The plan is wrong here, I'll just do the right thing" | Do the right thing and ledger the ruling. An unledgered deviation is a decision made in secret. |
| "I'll write the ledger lines after a few tasks" | Compaction does not wait for a convenient moment. One line per task, in the same turn as the commit. |
| "Let me check in before the next task" | The user chose inline to spend less. Check-ins spend their time instead. Only the four stops stop you. |
| "I read my own diff carefully; a final review is redundant" | Same author, same blind spots. The review is the only fresh context this run buys. |
| "Tests should pass, the change was trivial" | "Should" is not evidence. The contract needs the command and its output. |
| "Delegation is slow and expensive, so I'll skip the final review too" | Inline already dropped the per-task reviews. One review of the whole branch is the floor, not the ceiling. |
| "The reviewer said Minor, so it is Minor" | The label graded the spec's silence. Grade what the user gets. Re-grade, then gate. |
| "The fix is obvious, no need for a failing test first" | The failing test is the only proof the finding was real and is now gone. Without it you have a diff and a hope. |
| "I'll fix the minors too while I'm in there" | Every minor you fix is a test, a fix and a suite run the user did not ask for. Ledger them; the user decides. |
| "The ledger note is clutter now that the work is finished" | It is the only record of the rulings and deferred minors. Leave it; the user can delete it. |

## Red flags

- Editing a file before `git branch --show-current` has been checked.
- A test step run without watching the test fail first.
- An Expected line never compared with real output.
- "While I am here" changes outside the plan.
- A deviation from the plan with no `Ruling:` line in the ledger.
- Marking several steps or tasks done at once at the end.
- Continuing past a failed or blocked step because the next one looks unrelated.
- A final message with no "Rulings I made" or "Deferred minors" section.
- The final review skipped, or replaced by a quick read of the diff, when `delegate_task` was available.
- Deleting the plan note or the ledger note.
