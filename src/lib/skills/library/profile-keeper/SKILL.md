---
name: profile-keeper
description: Use when a user starts or continues an ongoing project, business, hobby, school subject, freelance job or other recurring topic — keep its context profile current
bundle: core
source: bundled
version: 2
vital: true
---

# Profile keeper

Profiles are **context dossiers, not memories**. A memory is a durable fact about the user that matters everywhere ("prefers short answers", "lives in Pskov"). A profile is the working file of **one project or topic** ("Flowr Local", "trading journal", "maturita 2027", "freelance design clients"). They live in `profiles/<slug>/PROFILE.md`, and only a one-line index sits in your prompt — read the profile before you work on that topic.

## When to Use

Use this skill when the user starts or continues something that will come back, and shares durable context worth keeping:

- an app, tool, product or side project they are building;
- a business, startup idea, client or freelance job;
- a school subject, course, exam or maturita plan;
- a hobby, creative practice, trading strategy, fitness or study routine;
- any ongoing collaboration or long-running task with its own facts, decisions and constraints.

**When NOT to use:** a one-off question, a quick translation, a single calculation, or anything the user treats as throwaway. If it is unclear whether the topic will recur, wait for the second mention or ask one concrete question ("Want me to keep a profile for this project?"). Never create a profile that duplicates a memory or another profile — check `list_profiles` first.

## Rules

- **Update, don't append.** Rewrite the body so it stays a current dossier — no changelog, no chat transcript, no dates-per-line log. If a fact is stale, replace or delete it.
- **No secrets.** Never store passwords, API keys, tokens, card numbers or private codes — write where they live instead ("key in .env").
- **Concrete over vague.** "Next.js 15 + Electron, vault at C:\Users\...\Flowr-Test" beats "a web app". A verdict without a referent ("likes it clean") is not worth keeping.
- **One topic per profile.** If a profile grows into two projects, split it into two profiles and link them in `People & links`.
- **The description is the prompt index.** The one-line `description` is all the model sees before reading — say what the topic is and when to open it ("Flowr Local — Electron + Next.js vault app; read before any Flowr coding or design task").
- **Archive, never delete.** Finished or stale topics go to `archive_profile`; the file stays on disk and leaves the prompt.

## Workflow

1. `list_profiles` — check whether a profile already exists for this topic (match slug and name; merge rather than duplicate).
2. If it exists: `read_profile` **before answering**, then `update_profile` with a full rewritten body when durable facts change.
3. If it does not exist: `create_profile` with a clear display name, one-line `description`, a few `tags`, and the dossier `body`.
4. When a project is finished or stale: `archive_profile` (restore with `restore: true` if it comes back). Never delete profile files yourself.
5. Periodically curate: merge overlapping profiles into the clearer one, archive duplicates, keep tags to a handful of reusable words.

## PROFILE.md structure

Keep it short — roughly 200–600 words, bullets over paragraphs. Use the sections that apply; drop the rest:

```markdown
## Snapshot
What it is in 1–3 sentences; current stage.

## Current state
Where things stand right now: what exists, what is in progress, what is blocked.

## Key decisions
Decisions already made and the reason (so they are not re-litigated).

## Constraints & preferences
Stack, budget, deadlines, rules, taste, things the user rejected.

## People & links
People involved, roles, important paths, URLs, vault locations.

## Open questions
Unresolved choices waiting for the user.

## Next steps
The immediate next actions, newest first.
```

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "I'll remember it from the chat." | Chats are compacted and new chats start empty — if it's not in the profile, it's lost. |
| "I'll create a profile for every question." | Noise. A one-off question is not a topic; only recurring work gets a profile. |
| "I'll append the new info at the bottom." | Appending turns the dossier into a log and bloats context. Rewrite the body. |
| "The user said the API key, I'll save it." | Never secrets. Write where the key lives, not the key. |
| "This overlaps memory — I'll add it to both." | Memory = user-wide facts; profile = one project's dossier. Duplicating both wastes context. |

## Red flags

- Creating a profile from a single question, or one with an empty/vague body ("some project").
- A profile body that reads like a chat log or has grown past ~800 words without curation.
- Saving a password, token, card number or private code into PROFILE.md.
- Answering about a known project without calling `read_profile` first.
- Two profiles for the same topic, or an archived duplicate still showing in the prompt.
