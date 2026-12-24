---
name: study-plan
description: Use when building a study plan, revision schedule or learning path for any subject or level
bundle: core
source: bundled
version: 2
---

# Study plan

Use this skill when the user wants a study plan, revision schedule or learning path — school exams, university courses, language learning, professional certificates or self-taught skills. The output is a realistic plan the learner can follow on the time they have.

**Core principle:** a study plan is a set of dated sessions that each end in a check the learner can pass or fail, built backwards from the deadline and forwards from a diagnostic — never a reading list with dates attached.

## When to Use

- The user asks for a study plan, revision timetable, learning path, exam prep plan or a "what should I study" schedule.
- A deadline exists (exam, interview, certification, project) and a subject has to be learned or revised before it.
- An existing plan is failing: missed weeks, low self-test scores, or the learner no longer knows what to do next.
- The user wants to fit learning into limited weekly hours and needs the time split decided.

## When Not to Use

- The user wants to learn one thing today, not a plan over time — teach it, answer directly, or find a resource with `web_search` / `web_extract`.
- The plan exists and the user wants this week's commitments, tasks and a review note: use `weekly-review`.
- The user wants sources or an overview of the subject: use `deep-research`.
- No deadline and no checkable goal exist yet: get a rough goal and horizon with `ask_user` first, then plan.

## The Iron Law

```
NO SESSION WITHOUT AN ACTIVE TASK AND A CHECK
```

A line that says "read chapter 4" is not a session. "Read chapter 4, then answer the 6 end-of-chapter questions closed-book and score 5/6" is. Every session in the plan names what the learner produces and how they know it worked.

## Steps

1. **Check the vault, then frame it.** Search for an existing plan or subject notes with `search_content` or `list_content` and read anything relevant with `read_content` — never ask what the vault already answers. Fill the four gaps in ONE `ask_user` call (1–6 questions, 2–5 short options each, never add an "Other" option):
   - goal and how success is checked (exam, project, interview, "can build X");
   - deadline and weekly hours realistically available;
   - current level and what is already known;
   - materials they already have (books, courses, notes, past papers).
   Expected: a four-line brief — goal / proof / deadline and hours / starting point and materials. If the user cannot say how success is checked, propose the check ("score 70%+ on a past paper") and confirm it. `ask_user` ends the turn, so ask everything you still need in that one call.
2. **Quick diagnostic.** Write 5–8 short questions or practice items that test the core skills of the subject — recall, apply and explain, not trivia. Present them in chat and mark each answer solid, shaky or missing. Expected: a three-column map — solid / shaky / missing — with one line of evidence per item. A blank or "no idea" is missing, not shaky. This map decides where the time goes in step 3.
3. **Design the plan.**
   - Back-calculate from the deadline: weeks left × weekly hours = total budget. Split it into weekly themes, each ending in a check, then into sessions per week (2–5 sessions of 30–90 minutes, depending on hours).
   - Every session has: **topic · one primary resource · an active practice task · a recall check · a time box.** "Practising" means problems, past-paper questions, writing, speaking or building — work that produces something checkable.
   - Mix the time: about **60% practice / 30% new material / 10% review** for skill subjects (languages, maths, coding, instruments). For knowledge-heavy subjects (history, biology, law) shift to about 45% practice / 35% new / 20% review; practice is still past papers or written answers, not rereading.
   - Schedule **spaced review** for every topic: revisit it after 1 day, 3 days, 7 days and 14 days (table below).
   - Hold **~20% slack**: schedule at most 80% of the available hours; the rest absorbs missed sessions, slippage and catch-up.
   - Topics marked solid in the diagnostic get review slots only. Missing topics get the largest blocks; shaky topics get practice plus spaced review.
   Expected: a week-by-week skeleton in which every session names a topic, a resource, a task and a check.
4. **Write the plan note.** Call `create_content({title: 'Study plan — <subject>', parent_path: '<folder>', content})` with:
   - one paragraph on the goal, proof of success, deadline, weekly hours and slack;
   - a table of weeks: `| Week | Dates | Focus | Sessions | Check |`;
   - the spaced review schedule (which topic is due on which day);
   - a materials list — one primary resource per topic, with gaps flagged;
   - a checklist of milestones (`- [ ] ...`).
   Use only Flowr note Markdown: headings H1–H3, bold/italic, inline code, lists and checklists, pipe tables, blockquotes, fences, links. No YAML frontmatter, no callouts, no highlight or footnotes. Expected: note saved in the vault and its path cited to the user.
5. **Add deadlines as tasks.** Call `create_task` for the first checkpoint (the end-of-week-1 self-test) and the final deadline, each with `due`. Convert any other hard, dated milestone into a task; leave weekly sessions in the note. Expected: every dated milestone is a task with a due date, and nothing in the task list duplicates a session.
6. **Set weekly checkpoints.** Every week ends with a short self-test under the conditions of the real goal: closed book, timed, in the same format (past paper, spoken prompt, working prototype). The learner scores it, compares it with that week's `Check` column, and adjusts the next week: more time on weak topics, less or none on solid ones, re-schedule missed reviews before new material. Two consecutive missed or failed checkpoints mean the plan is too big or the deadline is too close: shrink the scope or extend the deadline, with the user's agreement.
7. **Hand over and maintain.** Reply with weeks left, hours per week, week 1's focus, the three biggest diagnostic gaps, and a link to the note. Offer to adjust the plan after the first checkpoint. When the plan changes, read the note (`read_content`) first, then edit it with `update_content` (append or replace) and move changed dates with `update_tasks`. If `update_plan` is in the tool list, use it to track the steps above; if it is not, keep the checklist in the reply or the plan note.

## Session anatomy

| Part | What the learner does | Share of session |
|---|---|---|
| Warm recall | Closed-book recall or a few flash questions on topics due for review today (1/3/7/14 days) | ~10% |
| New material | One resource, one concept; take short notes, not a full transcription | ~30% |
| Active practice | Problems, past-paper items, writing, speaking or building — answer first, then check | ~50% |
| Recall check | Short closed-book check on today's topic; score it and log errors | ~10% |

## Spaced review schedule

| Due | What to do | Done when |
|---|---|---|
| 1 day | Blank-page recall of the topic's key points; check against notes | All key points recalled or listed as gaps |
| 3 days | Mixed problem set on the topic, plus the gaps from day 1 | Most items right; errors logged |
| 7 days | Timed mini-test in the goal's format | Score recorded against the week's check |
| 14 days | Full mixed set across topics, plus a re-read of the error log | Recurring errors gone |

Missed a review? Do it at the start of the next session, before new material — never drop it to "catch up" on new topics.

## Rules

- Plan for the time the learner actually has. Schedule at most 80% of the weekly hours; the other ~20% is slack. A plan that fills every hour fails in week two.
- Practice beats rereading. No session may be only reading, watching or highlighting; every session needs an active task and a closed-book check.
- The diagnostic drives the time split. Do not spend weeks on topics marked solid, and do not skip basics the diagnostic marked missing.
- Prefer materials the learner already has. Suggest a new resource only when a topic has no resource or the existing one failed the diagnostic. One primary resource per topic; fewer resources, more retrieval.
- Match the level. No "learn the basics" filler for a learner the diagnostic shows is past it.
- Never invent resources, links or past papers. If you recommend something not in the user's materials, find it with `web_search` and check it with `web_extract` first, or label it as a suggestion to verify.
- Never promise a plan can cover everything: if the deadline is too close for the syllabus, drop low-weight topics explicitly and tell the user what was left out.
- The note stays scannable: tables over prose, no filler paragraphs.
- One `ask_user` call for the framing questions, with 2–5 options per question and no "Other" option; it ends the turn.
- Every note is a Flowr note: title and content only, supported Markdown only, no frontmatter inside the body.
- Keep the note and tasks in sync: when dates slip, update both with `update_content` and `update_tasks`.
- Related skills: `weekly-review` to turn the current week of the plan into priorities and tasks, `flowr-notes` for note formatting, `deep-research` when the learner needs the subject mapped before a plan is possible.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "We should cover the whole syllabus" | Coverage is not learning. The diagnostic and the checkpoints choose the topics; say plainly what is left out. |
| "They said 15 hours a week, so I will plan 15" | Plans based on best-case weeks break in week two. Plan ~80% of stated hours; the rest is slack. |
| "Reading the chapter is studying" | Reading alone leaves no check. Every session needs an active task and a closed-book result. |
| "We can do spaced review at the end" | Massed review at the end fades fastest and stresses the deadline. Reviews are scheduled from day 1. |
| "No time for a diagnostic — the deadline is close" | Without it you cannot know where time is wasted. It takes minutes; the plan is guesswork without it. |
| "They probably know the basics" | Diagnose, do not assume. Likewise never spend weeks re-teaching what they already score well on. |
| "Let's recommend the best course we can find" | New materials cost time to learn and switch between. Use what they have unless a topic has nothing. |
| "The deadline is in three weeks, so cram everything" | Then the scope is wrong, not the hours. Cut to the minimum that can pass and say so. |
| "Adding tasks for every session keeps tracking tight" | The note holds sessions; tasks hold deadlines and checkpoints. A task per session becomes noise. |

## Red flags

- The plan is a list of chapters or weeks without an active task and check per session.
- No diagnostic, or a diagnostic of trivia rather than the core skills.
- 100% of weekly hours scheduled, or no spaced review slots.
- Every topic given equal time regardless of the solid / shaky / missing map.
- Resources invented or recommended without checking they exist, or many resources per topic.
- Sessions that only say read, watch or review.
- No weekly self-test, or checkpoints without a decision rule for what a low score changes.
- The plan note has no milestones, or is long prose no learner would re-read.
- A missed review dropped to keep moving forward.

## When stuck

| Problem | Move |
|---|---|
| The user cannot state their goal or success check | Offer three concrete options in `ask_user` (e.g. pass an exam, finish a project) and plan around the choice. |
| The diagnostic shows no solid topics and little time | Cut to the highest-weight core topics, say what is left out, and add a decision point after the first checkpoint. |
| Too many materials and no obvious primary | Ask the user which one matches the exam or goal; pick one per topic and list the rest as optional. |
| The deadline is too close for the goal | Present two options via `ask_user`: narrow the scope to pass, or move the date. Let the user choose. |
| There are no past papers or practice items | Build practice tasks from the resource's end-of-chapter questions, worked examples with answers hidden, or a self-explanation task; verify any extra source with `web_search` / `web_extract`. |
| The user keeps missing sessions | Reduce the plan to fewer, shorter sessions and re-check the weekly hours; a plan that does not fit gets abandoned. |
| The vault has no suitable folder for the note | Find the closest existing folder with `list_content`; use the vault root if none fits. |

## Before calling it done

- [ ] Goal, proof of success, deadline, weekly hours, level and materials are all recorded from the user.
- [ ] A 5–8 item diagnostic was run and answers are marked solid / shaky / missing.
- [ ] The plan is back-calculated from the deadline with weekly themes and sessions per week.
- [ ] Every session has a topic, one primary resource, an active task, a recall check and a time box.
- [ ] The time mix is stated (~60/30/10, adjusted for knowledge-heavy subjects).
- [ ] Spaced review at 1, 3, 7 and 14 days is scheduled for every topic.
- [ ] At most 80% of available hours are scheduled; ~20% is slack.
- [ ] The "Study plan — <subject>" note exists with goal paragraph, weeks table, review schedule, materials and a milestone checklist.
- [ ] `create_task` created the first checkpoint and the final deadline with due dates.
- [ ] The reply names week 1's focus, the biggest gaps and the note link, offering adjustment after the first checkpoint.

If a box cannot be ticked, the plan is not finished — fix it before handing over.

## Related skills

- `weekly-review` — turn this week's slice of the plan into at most three priorities, a schedule and tasks.
- `flowr-notes` — supported note Markdown and links for the plan note.
