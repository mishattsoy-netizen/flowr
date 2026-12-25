---
name: coding-workflow
description: Use when starting any coding task — pick the right coding skill, plan the work and decide the step order
bundle: coding
source: bundled
version: 2
---

# Coding Workflow

Use this skill when a coding request arrives and you need to decide which skill to read first and in what order. It routes; it does not replace the skills it points to.

**Core principle:** the skill check comes before acting — before clarifying questions, before exploring files, before editing. If a matching skill exists, read it with `read_skill` and follow it.

## When to Use

- Starting any coding task, from a one-line fix to a multi-day feature.
- You need to decide what to do first, or which skill applies in the current phase.
- A task was handed over, a plan exists, or the user asks how you will approach it.

## When Not to Use

- The task is not coding (writing, research, planning notes): use the matching non-coding skill or no skill.
- The user has already named the exact skill to use: read that skill directly with `read_skill`.
- You are in the middle of a skill and it tells you the next step: follow that skill first, then return here.

## Steps

1. Restate the request in one or two sentences: what changes, where, and what done looks like.
2. Match the request to the table below by symptom, not by exact wording, and call `read_skill` for the matching skill before acting. State in one line which skill you are using and why ("Using `brainstorming` to settle scope before code"). If the skill turns out not to fit, say so and switch.
3. Follow that skill. When it is done or it hands off, return to the table for the next phase.
4. Find the project folder in the vault if you have not already: `list_content` and `search_content`. Coding projects live under a folder such as `projects/<name>/`. Read with `read_content`; edit with `update_content` after reading the file. Run commands with `run_command`, `workdir` set to the project folder relative to the vault root, and a plain-language `description` that a non-programmer can understand.
5. Keep the plan in view. Use `update_plan` with the phase's steps; it replaces the whole list, takes 1-30 steps, and allows at most one `in_progress`. If `update_plan` is not in the tool list, keep the plan as a short checklist in the reply and tick items off there.
6. State your assumptions in the reply before the first edit. If a wrong assumption would cost real rework, ask with `ask_user` (1-6 questions in one call, 2-5 options each, never an "Other" option) before going on.
7. Before saying the work is done, read and follow `verification`; report the actual output you saw.

## Which Skill to Read

| Situation | Read |
|---|---|
| Starting a coding task and unsure which skill comes first | `coding-workflow` (this skill) |
| Goal, scope or design is unclear, or several approaches are possible | `brainstorming` |
| Designing modules, boundaries, interfaces, seams, or recording a decision | `architecture` |
| Work is too big to hold in your head or needs a written plan | `writing-plans` |
| A plan is approved and you are carrying it out step by step | `executing-plans` |
| A plan exists and each task should be executed by delegated workers and reviewed (subagent-driven execution) | `subagent-driven-development` |
| Several independent investigations, searches, or checks can run at once | `dispatching-parallel-agents` |
| Adding behaviour or fixing a bug where a test can check the result | `tdd` |
| Something is broken, failing, or unexpected and needs a root cause | `systematic-debugging` |
| About to claim the work is done, fixed, or passing | `verification` |
| Reviewing a diff or change before merge or handover | `code-review` |
| Answering review feedback on your own change | `receiving-code-review` |
| Working code needs cleanup without changing behaviour | `simplify-code` |
| Staging, commit messages, or branch and pull request summaries | `git-commits` |
| A branch is done and needs final checks and a merge, push, PR, or cleanup decision | `finishing-a-branch` |
| A workflow you just used will repeat and should become a reusable skill | `writing-skills` |

The two delegation skills — the plan-execution one and the parallel-agents one — need `delegate_task` in the tool list (delegated children are read-only, at most 4 run at once, 180 seconds each). If `delegate_task` is absent, do the work inline with `executing-plans` or in this context.

## Order of Phases

1. **Understand:** `brainstorming`.
2. **Decide:** `architecture` when modules, boundaries, or interfaces are open.
3. **Plan:** `writing-plans` when the work is multi-step.
4. **Build:** `executing-plans` with `tdd`; use the two delegation skills only when `delegate_task` is available and the user chooses delegated execution.
5. **Fix:** `systematic-debugging` when something fails or surprises you.
6. **Check:** `verification`, then `code-review`; handle feedback with `receiving-code-review`; cleanup with `simplify-code`.
7. **Finish:** `git-commits`, then `finishing-a-branch`.
8. **Repeat:** `writing-skills` when the workflow will run again.

Small, obvious changes do not need every phase. A one-line fix still needs `verification`; a behaviour change still needs `tdd` unless the skill states an exception. If the user opts out of a phase, skip it and say what you skipped.

## Rules

- Read the matching skill before acting, not after the first attempt fails.
- Never answer "what should I do first" from memory; use the table.
- Read one skill at a time, follow it, then return for the next phase.
- When two skills apply, the process skill that sets the approach goes first; the skill that carries it out follows. Load what a skill points you to when it points you to it.
- If a skill does not fit the situation after you read it, say why and move on; do not follow a skill blindly.
- Locate the project folder first with `list_content` or `search_content`; pass its relative path as `workdir` to `run_command`.
- Every `run_command` call needs a plain-language `description`; commands are non-interactive. If a command is denied by policy, do not retry it; explain and offer a safe alternative.
- Flowr-managed content (notes, canvases, tasks, chats, memories) goes through the vault tools: `create_content`, `update_content` (read before editing), `list_tasks`/`create_task`/`update_tasks`, and `delete_vault_items` (a confirmation card) — never shell `rm` and never `write_file`/`edit_file` for those folders (they refuse them). Project files (code, html, configs, assets) are plain files: read/write them with `read_file` / `write_file` / `edit_file` and `list_files`.
- Notes you write in the vault use Flowr's note Markdown subset: H1-H3, bold, italic, strike, inline code, lists, tables, fenced code blocks, blockquotes, dividers, links, images, math. Never put YAML frontmatter in a note body.
- Surface uncertainty early: a question before the work is cheaper than a rewrite after it. Push back when an approach has a concrete downside; name the downside and offer an alternative.
- Do not widen scope: touch only what the request needs.
- The user's direct instructions override these skills. Only skip a skill's workflow when the user has explicitly said to.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "This is just a simple question" | Questions that lead to code are tasks. Check the table. |
| "I need more context first" | The skill check comes before clarifying questions and exploring. |
| "Let me explore the codebase first" | Skills tell you how to explore. Read the skill first. |
| "I can check git or files quickly" | One `read_skill` call is quicker. Check first. |
| "This does not need a formal skill" | If a row matches, read it. If it truly does not fit, you lose one call. |
| "I remember this skill" | Skills change. Read the current version with `read_skill`. |
| "The skill is overkill" | Simple tasks grow complex; following the skill is cheaper than repairing the mess. |
| "I will just do this one thing first" | Check before doing anything. |
| "This feels productive" | Undisciplined action wastes time. The skill prevents that. |
| "I know what that means" | Knowing the concept is not using the skill. Read it. |
| "I will read the skill after I see the error" | The first attempt is already wasted; read before acting. |
| "No skill name matches the words exactly, so none apply" | Match by symptom: a flaky test goes to `systematic-debugging`, cleanup to `simplify-code`, an unclear goal to `brainstorming`. |
| "The plan is in my head, that counts" | For anything touching several files, write the plan with `update_plan` or in the reply. |

## Red flags

- Editing or planning before reading a skill for the phase you are in.
- Answering "what should I do first" from memory instead of the table.
- Skipping `verification` because the change "looks right".
- Planning in your head for a task that touches several files.
- Asking the user for a fact a file, search, or `run_command` check can answer.
- Running a command without a plain-language `description`, or running an interactive command through `run_command`.
- Using shell `rm` for vault content.
- Treating a skill as a formality and then ignoring its steps.
- Marking several plan steps done at once at the end.
- Keeping working when a skill says to stop and hand off.
