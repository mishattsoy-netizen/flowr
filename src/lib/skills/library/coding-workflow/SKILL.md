---
name: coding-workflow
description: Use when starting any coding task — pick the right coding skill, plan the work and decide the step order
bundle: coding
source: bundled
version: 1
---

# Coding Workflow

Use this skill when a coding request arrives and you need to decide which skill to read first and in what order. It routes; it does not replace the skills it points to.

## Steps

1. Restate the request in one or two sentences: what changes, where, and what done looks like.
2. Match the request to the table below and call `read_skill` for the matching skill before acting.
3. Read one skill at a time, follow it, then return to the table for the next phase.
4. Keep a short plan with `update_plan`; if `update_plan` is not available, keep the plan as a short list in the reply.
5. State your assumptions in the reply before the first edit. If a wrong assumption would cost real rework, ask with `ask_user`.
6. Before saying the work is done, run verification and report the actual output.

## When to read which skill

| Situation | Read |
|---|---|
| Goal, scope or design is unclear | `brainstorming` |
| Designing modules, boundaries or interfaces, or recording a decision | `architecture` |
| Task is too big to hold in your head | `writing-plans` |
| A plan exists and work is ready to start | `executing-plans` |
| Writing or changing behaviour | `tdd` |
| Something is broken or behaves unexpectedly | `systematic-debugging` |
| About to claim the work is done | `verification` |
| Before handing work over for review | `code-review`, `simplify-code` |
| Committing or preparing a hand-over | `git-commits` |
| A workflow you just used will repeat | `writing-skills` |

## Order of phases

1. Understand: `brainstorming`
2. Decide: `architecture`
3. Plan: `writing-plans`
4. Build: `executing-plans` with `tdd`
5. Fix: `systematic-debugging`
6. Check: `verification`, then `code-review` and `simplify-code`
7. Record: `git-commits`

## Rules

- Read the matching skill before acting, not after the first attempt fails.
- Small, obvious changes do not need every phase; a one-line fix still needs `verification`.
- Skills in this bundle point at each other; load what they point to when they point to it.
- When two skills apply, the one that sets the approach goes first; the one that carries it out follows.
- Locate the project folder in the vault first with `list_content` or `search_content`; pass its relative path as `workdir` to `run_command`.
- Every `run_command` call needs a plain-language `description`.
- Surface uncertainty early. A question before the work is cheaper than a rewrite after it.
- Push back when an approach has a concrete downside; name the downside and offer an alternative.
- Do not widen scope. Touch only what the request needs.

## Red flags

- Starting to edit without having read a skill for the phase you are in.
- Answering "what should I do first" from memory instead of the table.
- Skipping verification because the change "looks right".
- Planning the steps in your head for a task that touches several files.
