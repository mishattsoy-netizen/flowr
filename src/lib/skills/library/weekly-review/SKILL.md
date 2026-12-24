---
name: weekly-review
description: Use when planning the week, reviewing commitments, stalled work and setting next-week priorities
bundle: core
source: bundled
version: 2
---

# Weekly review

Use this skill for a weekly reset: see what actually happened, close what is finished, force a decision on every open item, choose what matters next week, and turn that into a review note and updated tasks. Works for personal planning and for work.

**Core principle:** a review ends with at most three priorities that each state a concrete outcome, and every carried-over item has a recorded decision — schedule, shrink or drop. A review that only lists open items is not a review; it is the same backlog with a new date.

## When to Use

- The user asks for a weekly review, weekly reset, "plan my week", "what did I do last week", or wants to sort overdue work.
- It is the end or start of a week and tasks need closing, rescheduling or dropping.
- Work has stalled: items have sat open for weeks and need an explicit decision.
- The user wants next week's priorities turned into a note, scheduled days and tasks.

## When Not to Use

- The user wants a brief mid-week or daily check-in: answer directly or just call `list_tasks`; a full weekly review needs a closed week.
- The user wants a study plan, revision schedule or learning path spanning weeks: use `study-plan`.
- The user asks to close one task or change a single due date: do that with `update_tasks`, no note needed.
- The user wants cited research or a project postmortem: use `deep-research` or answer the specific question.

## The Iron Law

```
AT MOST THREE PRIORITIES · EVERY CARRIED ITEM DECIDED · NOTHING INVENTED
```

Three priorities, each with a concrete outcome. Every open or overdue item is carried into the note with a decision — schedule, shrink or drop — and anything stalled for 2+ weeks gets that decision explicitly. No task, priority or commitment is added that the user did not state or confirm.

## Steps

1. **Gather from the vault first.** Call `list_tasks` and split the result into done this week, overdue, in progress, and untouched. Look for the previous review note with `search_content` (title "Weekly review —") or `list_content`, read it with `read_content`, and compare what it promised with what happened. Then ask the user for a 3–5 line brain dump of anything not in the vault — wins, worries, upcoming deadlines — either in chat or in ONE `ask_user` call (a single text question, or a few short questions; 2–5 options where options are offered, never an "Other" option; it ends the turn).
   Expected: four lists from the vault, plus a short plain-text brain dump from the user. Do not ask the user to retype anything the vault already shows.
2. **Sort.**
   - **Done this week** — record it. Progress is easy to forget, and each item is checked against last week's priorities (done, partly, dropped).
   - **Overdue or stalled** — every item gets exactly one decision: **schedule** it (new date and first step), **shrink** it (a smaller version doable next week), or **drop** it (stop carrying it). Nothing stays "open forever". Anything stalled for **2+ weeks** — meaning no movement or update for two weeks, or untouched across two reviews — gets an explicit decision now, never one more silent carry.
   - **Incoming** — deadlines and commitments in the next 2 weeks: from tasks with due dates, from the previous note, and from the brain dump.
   Expected: every non-done item appears in exactly one of three buckets — scheduled with a date, shrunk to a named smaller scope, or dropped with a one-line reason. Any item with no decision blocks the next step.
3. **Choose the priorities.** Pick **at most 3** priorities for next week. Each is one line naming a concrete outcome the user can check on Friday: "chapter 4 summary written and self-test passed", "invoice sent to three clients", "draft moved into review" — never "work on X", "look into Y" or "make progress". Add one or two maintenance items only if they fit the available hours. If the user offers more than three, say what will not fit and let them choose which three with `ask_user` (single-choice, options being their candidates) rather than deciding for them.
   Expected: three (or fewer) outcome lines, each with a checkable done state, confirmed by the user.
4. **Schedule them.** Put each priority into specific days of next week: which day, how long, and the first physical step ("open the draft and list the three missing sections"). Respect the hours actually available next week; leave roughly a fifth of the week unbooked for the unexpected, and do not schedule work into days the user said are full or away.
   Expected: a small table of days × priority × time block × first step that fits inside the user's stated availability.
5. **Write the review note.** Call `create_content({title: 'Weekly review — <YYYY-MM-DD>', parent_path: '<folder>', content})` using the Monday date (or the user's chosen date) of the week being planned. The note contains, in this order:
   - last week's wins, including each prior priority marked done / partly / not;
   - **carried over or dropped** — every carried item, its decision (scheduled, shrunk or dropped) and the one-line reason; items stalled 2+ weeks are marked as such;
   - the priorities for next week with their concrete outcomes;
   - the schedule table (day · priority · time · first step);
   - one risk for the week and what would trigger a re-plan.
   Use Flowr note Markdown only: headings H1–H3, bold/italic, inline code, lists and checklists (`- [ ]` / `- [x]`), pipe tables, blockquotes, fences, links. No YAML frontmatter, no callouts, no highlight, no footnotes. Keep it short enough to re-read in a minute.
   Expected: the note exists, lists every carried item with a decision, and is linked back to the user.
6. **Update tasks.** Create tasks for new commitments the user confirmed with `create_task` (with `due` where a date is known). Change status or dates of scheduled and shrunk items with `update_tasks`. Record dropped items in the note with their reason, and close or update them via `update_tasks` only as the user agreed. Leave unrelated tasks alone — no mass clean-ups nobody asked for.
   Expected: every task the review touched matches the note: new commitments exist with dates, rescheduled items carry the new date, dropped items are no longer open. Read the tasks back with `list_tasks` if anything is uncertain.
7. **Close.** Reply with the three priorities as one short list (each with its outcome and day), mention what was dropped or shrunk in one line, and link the note as `[Weekly review — <YYYY-MM-DD>](flowr:note/<path>)`. Do not paste the whole note into the chat.
   Expected: the reply is at most a short list plus a link; the user can read the three priorities without opening the note.

## The three decisions

| Decision | When it fits | What goes in the note |
|---|---|---|
| **Schedule** | The item still matters and can start next week; it just lacked a date or first step | New date, time block, first step — and the task's due date updated |
| **Shrink** | It matters but is too big for the available time, or has stalled because it is too vague | The smaller scope as one checkable outcome, with a date |
| **Drop** | It no longer serves the user's goals, the deadline passed, or the user says so | One line: dropped, and why (cancelled, superseded, not worth the time) |

Every item gets one of these. "Carry forward" with no change is not a decision — it is how a backlog grows.

## What counts as stalled

- No update, movement or edit for 2 or more weeks, or the item appeared untouched in two consecutive review notes.
- The user mentions it with a sigh ("still haven't done X") and no date is attached to it.
- It keeps being rescheduled to "next week" without a first step.

Stalled items are not failures — they are decisions the user has not made yet. Put the three options (schedule / shrink / drop) in front of the user with `ask_user` and record the answer.

## Rules

- Three priorities, not ten. A list longer than three is the same as none; if the user insists on more, ask them to cut it to three with `ask_user`.
- Every priority has a concrete, checkable outcome. "Work on X" is not a priority.
- Every carried-over item gets a decision (schedule / shrink / drop) and stays in the review note — including dropped ones, with the reason.
- Items stalled 2+ weeks get an explicit decision in that review; never let one roll over silently a third time.
- Never invent tasks, commitments or deadlines the user did not mention. Propose and let them choose; create a task only after the user confirms it.
- Do not turn the user's worries into tasks on your own: a worry becomes a task only when the user agrees it is one.
- Do not delete or close tasks the user did not agree to close; dropped items are recorded in the note and updated as agreed.
- Respect the time actually available next week: plan for the hours the user has, not the hours an ideal week has; leave roughly 20% unbooked.
- Leave unrelated tasks untouched. This review is about this week, not a vault clean-up.
- The previous review note is read before writing the new one so carried items are traced, not guessed.
- The review note uses Flowr note Markdown only, no frontmatter in the body, and stays readable in about a minute.
- One `ask_user` call with 2–5 options per question and no "Other" option; it ends the turn. If `update_plan` is in the tool list, use it to track the steps; otherwise keep the checklist in the reply.
- Related skills: `study-plan` for the multi-week plan behind this week's study priorities, `flowr-notes` for note formatting.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I'll just carry it forward to next week" | That is how an item stalls for months. Every carried item gets schedule, shrink or drop, written down. |
| "The user listed six priorities, so six it is" | A list longer than three is the same as none. Ask the user to cut it to three; record the rest as backlog or next-week candidates in the note. |
| "The user seemed worried about X, so I made it a task" | A worry is not a commitment until the user says it is. Ask first. |
| "The old overdue item is probably obsolete, I'll close it quietly" | Closing silently hides a decision. Put drop on the table as an option and record the user's answer in the note. |
| "I'll skip the note, the chat summary is enough" | The note is how next week's review traces carried items and how progress stops being forgotten. |
| "I'll schedule everything into every free hour" | A full week collapses on the first surprise. Leave about a fifth unbooked. |
| "I should clean up all the stale tasks while I'm here" | Out of scope. Touch only what this review decided. |
| "I'll write the note first and sort afterwards" | The note records decisions; writing it before sorting produces a list of open items with no decisions. |

## Red flags

- More than three priorities, or a priority without a concrete outcome ("work on X", "make progress").
- Open or overdue items carried forward with no schedule / shrink / drop decision.
- An item stalled 2+ weeks that rolls over again without a recorded decision.
- A task, due date or commitment that the user never mentioned or confirmed.
- A dropped item missing from the note, or its reason missing.
- No review note written, or the note missing the carried-over section, schedule or risk.
- A reply that dumps the whole note instead of the three priorities and a link.
- Scheduling into hours the user does not have, or no slack at all.
- Unrelated tasks edited, closed or re-dated.

## When stuck

| Problem | Move |
|---|---|
| The user gives no brain dump | Ask in chat: "Anything not in your tasks — wins, worries, deadlines in the next two weeks?" If none comes, proceed on vault data and note that no brain dump was provided. |
| No tasks exist in the vault | Start from the brain dump and the last note; build priorities from what the user says, not from an empty list. |
| Twenty overdue items | Group them: stale (2+ weeks) first, then the rest. Put batch options to the user with `ask_user` (e.g. "drop the shortlist, reschedule the rest") and record per-item decisions in the note. |
| The user wants ten priorities | Ask them to pick three with `ask_user` (single-choice from their list); the rest go in the note as "not this week" so nothing is lost. |
| Conflicting deadlines next week | Show the clash in the risk line and ask which one moves; never silently re-date a commitment. |

## Before calling it done

- [ ] `list_tasks` was called and the previous review note read (or its absence noted).
- [ ] The user's brain dump was requested and captured, or its absence recorded in the note.
- [ ] Done items are listed as wins, checked against last week's priorities.
- [ ] Every non-done item has a decision: scheduled (with date) / shrunk (with smaller scope) / dropped (with reason).
- [ ] Items stalled 2+ weeks have an explicit, recorded decision.
- [ ] At most three priorities exist, each with a concrete, checkable outcome.
- [ ] The schedule names days, time blocks and a first step, fits the real availability, and leaves about 20% slack.
- [ ] The "Weekly review — <YYYY-MM-DD>" note exists with wins, carried/dropped, priorities, schedule and one risk.
- [ ] Tasks were created only for confirmed commitments, with due dates, and changed items were updated with `update_tasks`.
- [ ] The reply lists the three priorities in one short list and links the note.

If a box cannot be ticked, the review is not finished — finish it before replying.

## Related skills

- `study-plan` — when next week's priorities come from a multi-week study or revision plan.
- `flowr-notes` — supported note Markdown, links and formatting rules for the review note.
- `deep-research` — when the review needs cited facts rather than commitments.
