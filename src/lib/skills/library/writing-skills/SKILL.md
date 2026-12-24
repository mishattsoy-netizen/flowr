---
name: writing-skills
description: Use when creating or updating a skill — a reusable procedure for future tasks
bundle: coding
source: bundled
version: 1
---

# Writing Skills

Use this skill when the user asks to create a new skill or change an existing one: a reusable procedure the agent can load in future tasks. A skill is a procedure, not a memory or a log.

## Steps

1. Decide whether this belongs in a skill. It is a skill if it is a repeatable procedure with steps and judgment calls. Facts about the user, preferences, and project constants belong in memory instead. One-off task details, session history, and things a linter can enforce do not belong in a skill.
2. Gather the real procedure: ask what triggers it, what steps worked, what went wrong before, and what the user wants done differently next time. Read any existing skill with `read_skill` or `search_content` before proposing changes.
3. Choose the tool:
   - creating: `create_skill` with a kebab-case name and the full SKILL.md text
   - updating: `update_skill` for a skill the agent created earlier
   - bundled or user-managed skills cannot be edited with these tools. Tell the user so plainly, then give them the complete SKILL.md text to save under `skills/<name>/SKILL.md` in their vault.
4. Write the frontmatter with exactly these fields:
   - `name`: kebab-case, lowercase letters, digits, hyphens, matching the folder name, max 64 characters
   - `description`: one line, starts with `Use when`, states the trigger and the symptom, no colon, at most 300 characters, no trailing period
   - other fields only if the user's setup defines them; do not invent fields
5. Write the body in this shape:
   - `# Title`, then one or two lines starting with "Use this skill when ..."
   - `## Steps`: numbered, imperative, concrete. Name tools and commands where they matter.
   - `## Rules`: bullets the agent must follow, including the mistakes that actually happened.
   - `## Pitfalls` or `## Red flags`: the specific failure modes to stop at.
   - optional `## Verification`: how to check the work was done.
6. Keep SKILL.md short, at most about 150 lines. Move long references, examples, or reusable templates into `references/` or `templates/` beside SKILL.md and point to them by path.
7. State triggers and failure modes in the words a future agent will search for. Write rules as commands ("run the tests before committing"), not as advice ("you might want to").
8. Re-read the result as a stranger: could someone with no context follow it? Remove anything that only made sense in this conversation.
9. Hand the created or updated skill back to the user with a one-line summary of what changed.

## Rules

- A skill is a procedure for a recurring class of task. Strip names of this session's files, bugs, and people unless the skill is explicitly project-specific.
- One skill, one job. If the steps split into two independent procedures, propose two skills and cross-reference them.
- Keep facts about the user and standing preferences out of skills; suggest memory for those.
- No narrative of "we did X and it worked". Write the rule the next run should follow.
- Do not duplicate a skill that already exists; update it or cross-reference it by name.
- Reference other skills by their exact names so the agent can load them with `read_skill`.
- Put the description line on one line, with no colon, and verify it reads as a trigger rather than a summary of the steps.
- Do not pad with background, motivation, or marketing. Cut any line that does not change behaviour.
- If the user's request is vague, ask one focused question with `ask_user`, then write.

## Red flags

- Description that summarises the workflow instead of stating when to use it.
- Description with a colon, quotes, or more than 300 characters.
- A skill that records what happened once rather than what to do next time.
- Steps that say "be careful" or "consider" with nothing concrete to do.
- Longer than ~150 lines with no supporting file extracted.
- Personal preferences or environment facts stored as a skill instead of memory.
- Invented frontmatter fields the user's setup does not define.
- Two skills covering the same trigger.
