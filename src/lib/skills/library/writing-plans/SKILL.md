---
name: writing-plans
description: Use when a coding task is big enough to need a written plan before any code is written
bundle: coding
source: bundled
version: 1
---

# Writing Plans

Use this skill when the change is too large to hold in your head, or when the work will be carried out in several steps and needs a written record. A plan is written for someone who has not seen the codebase or the discussion.

## Steps

1. Confirm the inputs: the request or design, the constraints, and the project folder. Run `list_content` and `search_content` to read the code the plan will touch.
2. Check scope. If the request covers several independent parts, propose one plan per part; each plan should produce working, testable software on its own.
3. Map the files first. List every file to create or modify and one line on its responsibility. Split by responsibility, keep code that changes together together, and follow the project's existing layout.
4. Copy the constraints in verbatim: version floors, dependency limits, naming and copy rules, platform requirements. One line each.
5. Break the work into tasks. A task is the smallest unit with its own tests and a checkable result. Fold setup, config and docs into the task that needs them; split only where a reviewer could reject one task and approve its neighbour.
6. For each task list its files, what it consumes from earlier tasks and what it produces for later tasks, with exact names and signatures.
7. Write the steps as checkboxes, one action each with a checkable result: write the failing test, run it and see it fail, implement the minimum to pass, run the tests and see them pass, commit.
8. Add the short list of risky inputs or conditions the request implies but no task's tests cover, and add a test for each to the task that owns the code.
9. Save the plan with `create_content` in the project's docs folder (for example `docs/plans/YYYY-MM-DD-name.md`), or in the reply if the project has no docs folder. Ask the user to review it before any code is written.
10. Hand the approved plan to `executing-plans`.

## Plan shape

- Title and goal in one sentence.
- Approach in two or three sentences.
- Tech stack and the tests command the project uses.
- Constraints, one line each.
- Tasks, each with files, interfaces, and checkbox steps. The test command in each step should be exact, for example `npm test -- path/to/file` or `pytest tests/path/test_x.py -k name`.
- The first step of a task is the failing test; no step is "implement the feature".

## Rules

- Name real paths, real function names and real types. A plan that leaves names open forces the builder to guess.
- Every step is one action with an expected result. "Implement the task" is not a step.
- Keep tasks small enough to verify on their own. Avoid a task that only makes sense after the next one.
- No speculative features. Leave out anything the request does not need.
- Do not write code in the plan beyond short signatures and test sketches.
- Re-read the plan against the request before handing it over; fix gaps rather than adding a note about them.
- If the plan reveals an open decision, take it back to the user with `ask_user` instead of choosing silently.
- Track the plan's progress with `update_plan` while writing if it helps; if `update_plan` is not available, keep the plan as a short list in the reply.

## Red flags

- Tasks described only by outcome, with no files and no test.
- Steps that cannot be checked from the command output.
- A plan that assumes context the reader will not have.
- Plans longer than the work needs, or with one giant task at the end.
