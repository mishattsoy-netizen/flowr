---
name: study-plan
description: Use when building a study plan, revision schedule or learning path for any subject or level
bundle: core
source: bundled
version: 1
---

# Study plan

Use this skill for any learner and any subject — school exams, university courses, language learning, professional certificates or self-taught skills. The output is a realistic plan the learner can follow on their own time budget.

## Steps

1. **Frame it.** Get the essentials before planning — use `ask_user` for what is missing (one call, short options):
   - goal and how success is checked (exam, project, interview, "can build X"),
   - deadline and weekly hours realistically available,
   - current level and what is already known,
   - materials they already have (books, courses, notes, past papers).
2. **Quick diagnostic.** 5–8 questions or practice items that test the core skills. Mark what is solid, shaky or missing — this drives where the time goes.
3. **Design the plan.**
   - Back-calculate from the deadline: total weeks → weekly themes → sessions per week.
   - Every session has: topic, one primary resource, a practice task (not just reading), and a recall check.
   - Mix: about 60% practice / 30% new material / 10% review for skill subjects; adjust for knowledge-heavy subjects.
   - Schedule spaced review: revisit a topic after 1 day, 3 days, 7 days, 14 days.
   - Keep ~20% slack — real weeks go wrong.
4. **Write it as a note.** `create_content` a note "Study plan — <subject>" with:
   - one paragraph on the goal and time budget,
   - a table of weeks (week · focus · sessions · check),
   - a checklist of milestones,
   - a short list of materials (one primary resource per topic; flag gaps).
5. **Add deadlines as tasks.** `create_task` for the first checkpoint and the final deadline (with `due`).
6. **Checkpoints.** Every week ends with a short self-test; tell the learner to adjust the next week from its result.

## Rules

- Plan for the time the learner actually has — never fill every available hour; keep ~30% free.
- Practice beats rereading: every session needs an active task or self-test.
- Prefer materials the learner already has; only suggest a new resource when a topic has none.
- Match the level: no "learn the basics" filler if the diagnostic shows they are past it.
- Keep the note scannable; offer to adjust the plan after the first checkpoint.
