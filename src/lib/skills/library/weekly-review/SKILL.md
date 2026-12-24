---
name: weekly-review
description: Use when planning the week, reviewing commitments, stalled work and setting next-week priorities
bundle: core
source: bundled
version: 1
---

# Weekly review

Use this skill for a weekly reset: see what happened, close what is finished, decide what matters next week, and turn that into notes and tasks. Works for personal planning and for work.

## Steps

1. **Gather.** Call `list_tasks` and read the current state: done, overdue, in progress, stalled. Ask the user (or use `ask_user`) for a 3–5 line brain dump of anything not in the vault: wins, worries, upcoming deadlines.
2. **Sort.**
   - Done this week — record it (progress is easy to forget).
   - Overdue or stalled — for each: schedule it, shrink it, or drop it. Nothing stays "open forever"; flag anything stalled for 2+ weeks for an explicit decision.
   - Incoming — deadlines and commitments in the next 2 weeks.
3. **Choose.** Pick at most 3 priorities for next week, each with a concrete outcome ("X shipped", "chapter 4 done" — not "work on X"). Add one or two maintenance items if needed.
4. **Schedule.** Put the priorities into the week: which days, how long, what first step. Respect the time actually available.
5. **Write the review note.** `create_content` "Weekly review — <YYYY-MM-DD>" with: last week's wins · carried over or dropped (and why) · 3 priorities · schedule · one risk.
6. **Update tasks.** `create_task` for new commitments (with `due` where known); `update_tasks` for status or date changes; leave unrelated tasks alone.
7. **Close.** Reply with the 3 priorities in one short list and link the note.

## Rules

- Three priorities, not ten — a long list is the same as none.
- Every carried-over item gets a decision (schedule / shrink / drop) and stays in the note.
- Do not invent tasks the user did not mention; propose and let them choose.
- Keep the note short enough to re-read in a minute.
