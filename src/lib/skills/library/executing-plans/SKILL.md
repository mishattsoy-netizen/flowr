---
name: executing-plans
description: Use when carrying out an existing plan step by step and tracking progress
bundle: coding
source: bundled
version: 1
---

# Executing Plans

Use this skill when you already have a written plan and need to carry it out step by step.

## Steps

1. Read the whole plan before touching code: goal, steps, files, expected results, and the order they must run in.
2. Read the files the first step names. Confirm the plan still matches what is in the vault.
3. Turn the plan into a checklist with `update_plan`. If `update_plan` is not available, keep the plan as a short list in the reply and tick items off there.
4. Mark the current step in progress, and only that step.
5. Do exactly what the step says. If it says write a test first, use `tdd`. If it says change a specific file, read it with `read_content` before editing with `update_content`.
6. Verify the step's expected result by running the command, test, or check it names with `run_command`. Pass a plain-language `description` such as "Run the login tests after adding the guard".
7. Read the real output. If it matches the expected result, mark the step done and move on.
8. If the step fails, use `systematic-debugging` to find why. Do not move to the next step with a broken one behind you.
9. Keep going through the steps in order. Do not pause between steps to ask whether to continue; the plan is the agreement to proceed.
10. After the last step, run the full test suite and the plan's own verification commands, then report what ran and what it returned.
11. If a commit is part of the plan, use `git-commits` for the message and staging.

## Rules

- One step at a time. Finish and verify the current step before starting the next.
- The plan is the spec. Do not rename files, reorder steps, or skip steps to save time.
- Stop and report when reality deviates from the plan: a missing file, an API that is not there, a test the plan expected to pass that fails, or a step that makes no sense against the code. Say what the plan said, what you found, and what you recommend.
- On a small deviation you can settle yourself, note the decision in the plan list: what you chose, why, and what it costs if wrong. Never deviate silently.
- No out-of-scope refactors. Do not fix unrelated code, rename things, or clean up files the plan does not mention. Note the issue for the user instead.
- If the step needs new behaviour, write the test first with `tdd`; do not add untested code because "it is just a helper".
- Every `run_command` call needs a plain-language `description`.
- Re-read the plan at every step boundary; do not work from memory of the plan.
- If a step is blocked and no path forward is obvious, stop and ask with `ask_user`. Irreversible or destructive operations also need a stop.
- Tools: `read_content` and `search_content` to read, `update_content` and `create_content` to edit, `run_command` to run, `update_plan` to track.

## Red flags

- Skipping verification because the step "looks fine".
- Editing three files in one step when the plan names one.
- "While I am here" changes outside the plan.
- Marking several steps done at once at the end.
- Continuing past a failed step because the next one seems unrelated.
