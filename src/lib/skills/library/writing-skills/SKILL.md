---
name: writing-skills
description: Use when creating or updating a skill — a reusable procedure for future tasks
bundle: coding
source: bundled
version: 2
---

# Writing Skills

Use this skill when creating a new skill to reuse, or changing an existing one. A skill is a reusable procedure with steps and judgment calls, not a memory, a log, or a narrative about one task.

**Core principle:** writing a skill is test-driven development applied to process documentation. If you did not watch an agent fail without the skill, you do not know whether the skill teaches the right thing. Read `tdd` first for the RED-GREEN-REFACTOR cycle this skill adapts.

## When to Use

- The user asks to create, update, or delete a skill.
- A multi-step workflow was just worked out that will repeat and should become a reusable playbook.
- An existing skill keeps failing, getting rationalized around, or producing wrong-shaped output.
- A skill is too long and needs its reference material split into supporting files.

## When Not to Use

- The information is a fact about the user, a preference, or a project constant: that belongs in memory, not a skill.
- The task is one-off; a skill for it will never be loaded again.
- A linter, formatter, test, or hook can enforce the rule mechanically: automate it instead.
- The procedure is standard practice already well documented elsewhere: reference that instead of copying it.

## What Is a Skill

A skill is a reference guide for a proven technique, pattern, or tool: steps, rules, and judgment calls a future agent can load and follow. Skills are not narratives about how one problem was solved. One skill does one job; if the steps split into two independent procedures, propose two skills and cross-reference them by exact name.

Skill types and what each needs:

| Type | Example | Test focus |
|---|---|---|
| Discipline | test-first development, verification before claiming done | follows the rule under combined pressure |
| Technique | root-cause tracing, condition-based waits | applies the technique correctly to a new scenario and its edge cases |
| Pattern | reducing complexity, information hiding | recognizes when it applies and when it does not |
| Reference | API or tool reference | finds the right information and applies it without gaps |

## The Iron Law

NO SKILL WITHOUT A FAILING TEST FIRST.

This applies to new skills and to edits of existing skills. Write the skill before seeing the failure? Delete it and start over. Edit a skill without testing? Same violation.

No exceptions:

- Not for "simple additions".
- Not for "just adding a section".
- Not for "documentation updates".
- Do not keep untested changes as reference.
- Do not adapt the skill while the test runs; that contaminates the result.
- Delete means delete.

The failing test is a baseline: the failure the skill is meant to prevent, observed before the skill exists. It can be a real failure from this session, a mistake the user reported, or a pressure scenario run in a fresh context. Record what happened in the agent's own words.

When a live test cannot be run (see Testing in Flowr), say so plainly in your report. Do not call an untested skill verified.

## Testing in Flowr

Follow RED-GREEN-REFACTOR:

1. **RED — baseline.** Write the pressure scenario. Run it WITHOUT the skill and record the exact behaviour: choices made, rationalizations used verbatim, pressures that triggered the violation. Expected: the baseline fails; if it does not fail, there is nothing to fix — stop and do not write the skill.
2. **GREEN — minimal skill.** Write the smallest skill that addresses those specific failures in the form that matches them (below). Run the same scenario WITH the skill. Expected: the agent now complies.
3. **REFACTOR — close loopholes.** When a new rationalization appears, add an explicit counter and re-test until it stops.

Ways to run a scenario:

- **With `delegate_task`** (when it is in the tool list): each task gets a fresh read-only context — it sees only `goal` and `context`, cannot edit files or run commands, times out at 180 seconds, and returns at most 4000 characters. Put the realistic context (the full skill or template, not the isolated rule) in `context`, and a task that tempts the failure in `goal`. Because the child is read-only, ask for the reply or plan it would send. Up to 8 tasks per call, 4 running at once.
- **Without `delegate_task`**: use the real failure that prompted the skill as the baseline. Re-read the finished skill cold against that scenario, and state in your report that a live behaviour test was not run.

Always include a no-guidance control when you run scenarios: if the control does not show the failure, nothing needs fixing. Run 5 or more repetitions per variant — single samples lie. Read every flagged match yourself; template echoes and quoted counter-examples look like hits to an automated check. Watch the spread: when the wording binds, repetitions converge on the same shape; five different interpretations across five runs mean the wording is not binding yet.

Pressure types to combine for discipline skills (3 or more together): time pressure, sunk cost, authority, exhaustion, and social pressure. Read `references/bulletproofing.md` for pressure scenarios, loophole closing, and the rationalization table pattern, and `references/persuasion.md` for why authority, commitment, and social proof work.

## Match the Form to the Failure

Classify the baseline failure before writing guidance. The form that fixes one failure type can backfire on another.

| Baseline failure | Right form | Wrong form |
|---|---|---|
| Skips or violates a rule under pressure, though it knows better | Prohibition + rationalization table + red flags | Soft guidance ("prefer...", "consider...") |
| Complies, but the output has the wrong shape (bloated prompt, buried verdict, restated spec) | Positive recipe or contract: state what the output IS — its parts, in order | Prohibition list ("do not restate", "never narrate") |
| Omits a required element from something it already produces | Structural: a required field or slot in the template it fills in | Prose reminders near the template |
| Behavior should depend on a condition | Conditional keyed to an observable predicate ("if the brief exists, reference it") | Unconditional rule plus exemption clauses |

Prohibitions backfire on shaping problems: under a competing incentive, an agent negotiates with "do not X". A recipe leaves nothing to negotiate — the output matches the stated shape or it does not. Micro-test your own case rather than assuming, but never reach for a prohibition by default on a shaping problem.

Rules for whichever form you choose:

- **No nuance clauses.** "Do not X unless it matters" reopens the negotiation. Express a real exception as its own conditional on an observable predicate.
- **Exemption clauses do not scope.** "This limit does not apply to code blocks" still suppresses code blocks. Restructure so the rule cannot reach the exempt part.
- Closed loopholes belong next to the rule, not in a distant appendix: list the specific workarounds and forbid them ("delete means delete; do not keep it as reference").

## Required structure (checked by create_skill)

`create_skill` and `update_skill` mechanically validate every new skill body. A body that fails any check is rejected with an error listing exactly what is missing. Read the error, fix every item it names, and call `create_skill` or `update_skill` again with the full body. Never shorten the skill or strip sections to get past the check.

A valid body has:

1. A title line starting with `# `.
2. At least 3 `## ` sections.
3. A `## When to Use` section.
4. A `## Rules` or a `## The Iron Law` section.
5. A `## Common rationalizations` section containing a table with columns `Excuse` and `Reality`.
6. A `## Red flags` section.
7. A numbered process with at least 3 steps.
8. At least 1,000 characters of body text.
9. A description starting with `Use when`, on a single line, at most 300 characters, with no colon (`:`).

Long reference material does not go in the body: put it in `references/*.md` files passed via `files[]` on `create_skill` or `update_skill` — each at most 40,000 characters, at most 20 files, and the whole skill folder at most 200 KB. Do not put frontmatter in a reference file; start it with a `# ` title. Link to it from SKILL.md by path (`references/bulletproofing.md`) and read it with `read_skill(name, file)`.

## Writing the Frontmatter and Body

1. Check the existing skills first with `read_skill`; do not duplicate a skill that already exists — update it or cross-reference it by its exact name.
2. Choose the tool:
   - Create: `create_skill({name, description, body, files?})`.
   - Change an agent-created skill: `update_skill({name, body?, description?, files?})` — pass the full new body; passing `files` adds or overwrites those files.
   - Delete an agent-created skill: `delete_skill({name})`; it shows a confirmation card, so call it and end your turn.
   - Bundled or user-owned skills cannot be edited with these tools. Tell the user plainly and give them the complete SKILL.md text to save under `skills/<name>/SKILL.md` in the vault.
3. Write the frontmatter:
   - `name`: lowercase letters, digits, and single hyphens; matches the folder; at most 64 characters.
   - `description`: one line starting with "Use when", stating the trigger and symptoms a future agent will search for; at most 300 characters; no colon; no trailing period; never a summary of the workflow — an agent that reads a workflow summary follows it instead of reading the skill.
   - Do not invent extra frontmatter fields. Flowr records `source: agent` itself.
4. Write the body in this shape:
   - `# Title`, then one or two lines starting "Use this skill when ...".
   - **Core principle** in one bold sentence.
   - `## When to Use` and `## When Not to Use` — concrete triggers and symptoms.
   - `## Steps`: numbered, imperative, concrete; name tools and commands; add `Expected:` where a step has a checkable result.
   - `## Rules`: hard rules, including the mistakes that actually happened; use "must", "never", "no exceptions" for discipline.
   - `## Common rationalizations`: a table of `| Excuse | Reality |` built from the real excuses seen in testing.
   - `## Red flags`: the specific thoughts and sights that mean stop.
   - Optional: `## Verification`, `## When Stuck`, or a quick reference table.
5. Keep the body lean. Cut any line that does not change behaviour. Put heavy references (100+ lines), reusable templates, or scripts in `references/`, `templates/`, or `scripts/` files. Inline short principles and code patterns under about 50 lines.
6. Write one excellent example, not the same example in five languages. Use a real scenario, complete and runnable where possible, commented to explain why. Name everything by what it means; never `helper1`, `step3`, or `pattern4`. Prefer a decision table or an `if X, do Y` line over a flowchart, and never put code inside a diagram.
7. Re-read the result as a stranger with no context: can they follow it? Remove names of this session's files, bugs, and people unless the skill is explicitly project-specific. State triggers and failure modes in the words a future agent will search for. Write rules as commands, not advice.
8. Run the test from Testing in Flowr before reporting the skill done.
9. Report what was created or changed in one line, and name any extra files added.

## Rules

- One skill, one job. Split independent procedures and cross-reference by exact skill name.
- Keep facts about the user, standing preferences, and environment constants out of skills.
- No narrative of "we did X and it worked": write the rule the next run should follow.
- Put the trigger and symptoms in the description; put the procedure in the body. Never summarize the workflow in the description.
- Reference other skills by their exact names so they can be loaded with `read_skill`.
- Close loopholes with specific counters; do not soften a rule to be polite.
- Do not pad with background, motivation, or marketing.
- If the request is vague, ask one focused question with `ask_user` (2-5 options, never an "Other" option), then write.
- Do not overwrite a user's edited skill: re-seeding never does, and neither should you.
- Related skills: `tdd` for the test-first cycle this adapts, `verification` before claiming the skill works, `systematic-debugging` when a skill keeps misfiring.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "The skill is obviously clear" | Clear to you is not clear to a fresh agent. Test it. |
| "It is just a reference" | References have gaps and unclear sections. Test retrieval and application. |
| "Testing is overkill" | Untested skills fail in use. Fifteen minutes of testing saves hours later. |
| "I will test if problems emerge" | Problems mean agents cannot use the skill. Test before the skill is relied on. |
| "Too tedious to test" | Testing is less tedious than debugging a bad skill in production. |
| "I am confident it is good" | Confidence is not evidence. Test anyway. |
| "Reading it is enough" | Reading is not using. Run the scenario. |
| "No time to test" | An untested skill wastes more time when it misfires. |
| "`delegate_task` is not in my tool list, so I cannot test" | Use the real failure as the baseline, re-read cold, and say plainly that the live test was not run. Do not claim it was. |
| "The skill is too long, I will drop the rationalization table" | `create_skill` requires it, and the excuses are the point. Move reference detail to `references/*.md` instead. |
| "I will tweak the skill while the scenario runs" | Changing the wording mid-test invalidates the result. Finish the run, then edit. |
| "I can skip the baseline, the failure is obvious" | You cannot know the skill teaches the right thing without seeing what fails. |

## Red flags

- A description that summarizes the workflow instead of stating when to use it.
- A description with a colon, quotes, or more than 300 characters; a skill name that is not kebab-case.
- A skill with no baseline failure and no pressure scenario.
- A skill that records what happened once rather than what to do next time.
- Steps that say "be careful" or "consider" with nothing concrete to do.
- A body missing `## When to Use`, `## Rules` (or `## The Iron Law`), `## Common rationalizations`, or `## Red flags`.
- Soft guidance ("prefer", "consider") for a rule that keeps getting skipped under pressure.
- A prohibition list where the real problem is wrong-shaped output.
- A body near the 24,000-character limit with no reference file extracted.
- Personal preferences or environment facts stored as a skill instead of memory.
- Two skills covering the same trigger.
- Reporting a skill as tested when no test ran.
