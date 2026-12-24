---
name: writing-plans
description: Use when a coding task is big enough to need a written plan before any code is written
bundle: coding
source: bundled
version: 2
---

# Writing Plans

**Announce at start:** "I'm using the `writing-plans` skill to create the implementation plan."

A plan is written for someone who has not seen this codebase or this conversation. They write idiomatic code in the project's language once they know the exact interface and the exact test, and they choose sensibly wherever the plan leaves a choice. What they cannot know is what you decided: which files, which names and signatures, which values from the request, which tests prove each task. Those decisions are the plan; everything else can be left out.

Length cuts both ways: a plan longer than the code it describes has written the code instead; a plan with open names, values or steps has left the decisions to guesswork. Both fail the same way.

## When to Use

Write a plan when:

- the task needs more than one or two edits, or touches several files or modules;
- the user asked for a plan, or approved one, before code is written;
- a change carries decisions the next session would otherwise have to guess (names, signatures, values, order).

Do not write a plan for a one-line fix, a typo, a review-only pass or a pure question. When in doubt, size the task first (see `brainstorming`): a single obvious edit needs `tdd` and `verification`, not a plan.

## Inputs and scope

1. Confirm the inputs before writing anything: the request or design note, the constraints, and the project folder inside the vault (usually `projects/<name>/`). Find the folder with `list_content` or `search_content`, and read the code the plan will touch with `read_content`. Read the project's test and build setup (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, README) so every command in the plan is real.
2. Check scope. If the request covers several independent parts, propose one plan per part: each plan produces working, testable software on its own. If the order matters, ask the user which part comes first.
3. Resolve open decisions now. If a behaviour choice, a user-facing name or a dependency is not settled by the request or the code, ask with `ask_user` (one call, 1–6 questions, 2–5 options each, never add an "Other" option). Do not leave the choice to the implementer and do not pick silently.

## Where the plan lives

Save the plan as a Flowr note. A plan that lives only in the chat reply dies with the session.

`create_content({ title: 'YYYY-MM-DD-<feature-name>', parent_path: 'plans', content })`

- Defaults: folder `plans/`, title `YYYY-MM-DD-<feature-name>`. If the user keeps plans elsewhere, use their folder.
- The note body is the plan, written in the note Markdown subset: H1–H3 only, bold/italic, inline code, lists and task lists, tables, fenced code blocks, blockquotes, dividers, links. No YAML frontmatter in the body.
- Give every file as a vault path from the vault root, for example `projects/todo-app/src/auth/guard.ts`, and name the project folder once in the header. The executor can then open each file with `read_content` as written, and run each step's command with that folder as `workdir`.
- Give every command as the exact command to run from the project folder, with the output that means it passed.

## File structure

Map the files before defining tasks. This is where the decomposition is fixed.

- One clear responsibility per file, with boundaries and interfaces you can name.
- Prefer small, focused files to large ones that do too much: you reason best about code you can hold in context at once, and edits are more reliable in focused files.
- Files that change together live together. Split by responsibility, not by technical layer.
- In an existing codebase, follow the patterns already there. Do not restructure unilaterally; if a file the plan modifies has grown unwieldy, planning its split is reasonable.

The file map drives the tasks: each task produces a self-contained change that makes sense on its own.

## Right-sizing tasks

A task is the smallest unit that carries its own test cycle and is worth a fresh reviewer's gate.

- Fold setup, configuration, scaffolding and documentation into the task whose deliverable needs them.
- Split only where a reviewer could reject one task while approving its neighbour.
- Each task ends with a deliverable you can test on its own. A task that only makes sense once the next one lands is too small.

## Step granularity

Each step is one action with a checkable result:

- "Write the failing test" — a step
- "Run it and watch it fail" — a step
- "Implement the minimum that makes it pass" — a step
- "Run the test and watch it pass" — a step
- "Commit" — a step

A step called "implement the feature" is not a step.

## Plan header

Every plan starts with this header:

````markdown
# [Feature Name] Implementation Plan

> **Execution:** carry this out task by task with the `executing-plans` skill, or with `subagent-driven-development` when the user chooses it. Steps are task-list checkboxes (`- [ ]`); tick each one as it lands.

**Project folder:** `projects/<name>`

**Goal:** [one sentence describing what this builds]

**Architecture:** [two or three sentences on the approach]

**Tech stack:** [key technologies, plus the exact full-suite command]

**Spec:** [vault path of the design note, brainstorming note or request summary this plan implements — the plan argues from it, and the executor reads both]

## Global Constraints

[The spec's project-wide requirements — version floors, dependency limits, naming and copy rules, platform requirements — one line each, with the exact values copied verbatim from the spec. Every task's requirements implicitly include this section.]

## Review Focus

[The five input classes or failure modes the spec implies that no task's tests yet exercise, one line each, naming the input or condition and the behaviour a reasonable person expects, most likely first. The spec says what the software must do, not everything it will meet, and silence is not permission to break. Write the list once with the spec in front of you, then add the test that pins each line to the task that owns the code.]

---
````

If there is no separate spec note, point **Spec** at the request (the user's message or note) and copy its constraints into **Global Constraints** — the executor needs something written to rule conflicts against.

## Task shape

````markdown
### Task N: [Component Name]

**Files:**
- Create: `projects/todo-app/src/auth/guard.ts`
- Modify: `projects/todo-app/src/server.ts`
- Test: `projects/todo-app/tests/auth/guard.test.ts`

**Interfaces:**
- Consumes: [exact signatures from earlier tasks — what this task calls]
- Produces: [exact function names, parameter and return types that later tasks rely on]

- [ ] **Step 1: Write the failing test**

```ts
test('rejects an expired token', () => {
  expect(rejectsExpired(EXPIRED_TOKEN, NOW)).toBe(false)
})
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npm test -- tests/auth/guard.test.ts -t "rejects an expired token"`
Expected: FAIL — `rejectsExpired is not defined`

- [ ] **Step 3: Implement `rejectsExpired(token: Token, now: Date): boolean` in `projects/todo-app/src/auth/guard.ts`**

Compare `token.expiresAt` with `now`; no other checks.

- [ ] **Step 4: Run the test and watch it pass**

Run: `npm test -- tests/auth/guard.test.ts -t "rejects an expired token"`
Expected: PASS

- [ ] **Step 5: Commit**

Run: `git add tests/auth/guard.test.ts src/auth/guard.ts`
Run: `git commit -m "fix(auth): reject expired tokens"`
````

**Files** and inline paths are vault paths, so `read_content` opens them as written. **Run:** lines are typed relative to the project folder, which is the `workdir` of every `run_command` call.

## What a step contains

A step is done when the implementer can write exactly one reasonable thing from it. That is the whole requirement: unambiguous, not complete.

- **A test step:** the test's name and its assertions, as code, with the spec's exact values in them.
- **A code step:** the exact signature (name, parameters, return type), the file it lives in, and the values the spec pins. The implementer writes the body. Include a body only for an algorithm the signature and tests do not determine, or for exact copy the spec fixes.
- **A verification step:** the command and the output that means it passed.
- **A reference to another task:** point at that task's Interfaces block; do not repeat its code.

Two opposite failures to avoid: a line that decides nothing ("TBD", "handle edge cases", "add appropriate validation", "write tests for the above", a type or function no task defines), and a transcript that writes out bodies the signature and tests already determine. The self-review catches both.

## Self-review

After writing the complete plan, read the spec again with fresh eyes and check the plan against it. This is your own checklist; run it yourself and do not hand it to someone else.

1. **Spec coverage:** skim every section and requirement in the spec. Can you point to a task that implements it? List the gaps.
2. **Step scan:** every step must let the implementer write exactly one reasonable thing, and no more. Fix lines that decide nothing and bodies the tests already determine.
3. **Type consistency:** do the types, signatures and property names in later tasks match what earlier tasks define? A function called `clearLayers()` in Task 3 and `clearFullLayers()` in Task 7 is a bug in the plan.
4. **Review Focus:** for each input class or failure mode the spec implies, is there a task whose tests exercise it? Add the missing test to the task that owns the code. An empty section means you checked and found none, not that you skipped the check.
5. **Proportion:** compare the plan's length with the spec's. A plan several times longer than the spec is a transcript of the program, not a plan. If code blocks are most of the document, replace bodies with signatures, test names and assertions, and check each step is still unambiguous.

Fix what you find in place; do not re-review afterwards. A spec requirement with no task gets a task.

## Handoff

After saving and self-reviewing the plan, give the user the note's vault path so they can open it. Wait for their review before any code is written.

**If the user already named an execution method:** ask one question with `ask_user` — "Does the plan capture what you want?" — with an option to confirm and proceed with that method and an option to revise it first. When they confirm, load the method's skill with `read_skill` and continue there.

**If no execution method was named:** ask in one `ask_user` call. Set `intro` to "Plan complete and saved to `<plan note path>`. Please review it before any code is written." Set the question to "Does the plan capture what you want, and which execution approach should we use? I recommend <approach>, because <one sentence: how much the tasks depend on each other's interfaces, how many there are, and what a shipped mistake would cost>." Offer exactly these two options:

- **`executing-plans` — inline execution:** "I implement every task in this session, task by task, then one review of the whole branch at the end. Cheapest and fastest; works without delegation."
- **`subagent-driven-development` — review gate per task:** "Every task gets a review before the next begins, plus a whole-branch review at the end. Most thorough; offered when delegation is available."

`ask_user` ends your turn while the user answers. Do not start implementing before the answer. When it arrives, call `read_skill` for the chosen skill — `executing-plans` for inline execution, `subagent-driven-development` for the per-task review option — and continue there.

## Rules

- Name real files, real functions, real types and real values. A plan that leaves names open forces the implementer to guess.
- Every step is one action with an expected result that can be checked from the output.
- No speculative features; leave out anything the request does not need (YAGNI). Do not plan a second copy of logic that already exists (DRY).
- Prefer the smallest change that satisfies the spec, and commit at every task boundary as the commit steps say.
- Do not write code beyond signatures, precise test code, and short snippets for algorithms the tests do not determine.
- Do not leave a decision to the implementer. If the spec does not fix it, ask the user now.
- Write for an executor who reads only the plan note and the spec note. Do not refer to "as we discussed" or to the chat.
- Track your own progress while writing a long plan: `update_plan` if it is in the tool list, otherwise a short list in the reply.
- Commands run through `run_command` may need the user's approval; if one is denied, do not retry it — tell the user it was denied and plan with what you can read.
- Related skills: `brainstorming` when the request is not settled, `architecture` when module boundaries are the question, `executing-plans` to carry the plan out.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "The names and signatures are obvious; the implementer will pick something sensible" | Whatever they pick is a guess the reviewer then has to check. Name the file, the signature and the value. |
| "I'll leave the test step loose; the implementer knows TDD" | A loose step lets any test count as done. Name the test and write its assertions. |
| "I'll paste the implementation in, so nobody can get it wrong" | A body the tests already determine is a transcript that goes stale. Give the signature, the test and the values. |
| "I'll describe the plan in the reply instead of saving a note" | A plan that lives in the chat dies with the session. The note is what the executor reads. |
| "One big task is faster than several small ones" | A task that cannot be tested on its own cannot be reviewed or ruled on. Split it. |
| "The spec is vague here — I'll write TBD and let the implementer decide" | TBD is a decision left to guesswork. Settle it with the user, or pick the smallest option that satisfies the spec and write it down. |
| "I just wrote it; self-review is wasted time" | Self-review is where missing tasks, wrong names and transcripts surface. Fixing it now costs minutes; finding it mid-execution costs a rewrite. |
| "The request covers several parts; one plan can hold them all" | Separate plans produce working software one at a time. A mixed plan cannot be finished or dropped cleanly. |
| "The user said 'go ahead', so I can start coding" | "Go ahead" is not a review of the plan. The handoff waits for the user to read it. |
| "There is no spec note, so there is nothing to check against" | The request and the constraints are the spec. Write them into the header and check the plan against them. |
| "The plan is long and detailed, so it must be good" | Length is not quality. If code blocks are most of the plan, you wrote the program, not the plan. |

## Red flags

- Tasks described only by outcome, with no files and no test.
- Steps whose result cannot be checked from the command output.
- "TBD", "handle edge cases", "add proper validation" — a step that decides nothing.
- A function, type or file used in one task that no task defines.
- Names or signatures in later tasks that do not match what earlier tasks produce.
- A plan that relies on context the reader will not have (the chat, the spec, a file's contents).
- Code blocks that make up most of the plan.
- A plan several times longer than the spec it implements.
- Implementation starting before the user has read the plan.
- A plan saved only in the chat reply, or two subsystems crammed into one plan.
