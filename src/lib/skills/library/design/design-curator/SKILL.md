---
name: design-curator
description: Use when a design deliverable gets feedback (praise, correction, repeated edit, dissatisfaction) or when tidying the agent's own content — taste memory, skills, plugins, design systems, memories
bundle: design
source: bundled
version: 7
vital: true
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Curator — Learn the User's Taste and Treat Your Own Content

The agent keeps a small, honest **design taste memory** and curates everything it created (skills, plugins, design systems, memories) without being asked. Learning is automatic: the user never has to say "remember this". Curation is continuous: taste memory and own content must be updated, merged, cleaned, sorted and conflict-free — never a dumping ground.

## When to Use

- Right after a visual deliverable receives any feedback: **praise**, a **correction**, a **repeated edit** to the same element, **silence-style acceptance** vs **visible dissatisfaction**, or the user re-explains the same preference.
- When the user asks what Flowr has learned about their taste.
- During maintenance: before creating a new skill/system/memory (check for duplicates first) and when the vault shows clutter (many similar design systems, stale skills, contradictory memories).
- Not for one-off content edits the user explicitly asked for — do the edit, then log the signal here only if it reveals a general preference.

## The Iron Law

**Learn the pattern, not the incident; keep the memory tiny and current.** One entry per durable preference (max 7 taste notes per design system), updated in place — never append a log of complaints. If a new signal contradicts an old note, resolve the conflict immediately and say which rule won.

## Rules

### A. Sensing feedback (never wait for "remember this")
0. **Not every named choice is a preference.** When the user names a design system (or model/tool/style) for a single deliverable ("Use the slate-modern design system…"), just use it for that task — **do not save a memory and do not propose one** (no "Prefers slate-modern design system" cards). Save a design-system preference only when the user repeats the same system across separate deliverables/chats, explicitly says to always use it ("from now on use X for finance"), or corrects the default ("don't use flowr for reports, use ledger"). A one-off request is a task instruction, not taste.
1. **Praise / acceptance** ("love it", "perfect", "this one", no edits) → record what made it work in one line: the decisive choice (palette role, type pairing, layout skeleton, density), tied to the design system slug. Only durable traits, not "the poster was nice" — and never a vague mood note.
2. **Correction** ("make the corners smaller", "use the other font", "more air") → record the durable rule in the user's voice: *"prefers 8px radii over 12px on chips; generous whitespace"*. If the same correction was given before, promote it to **hard preference** (system rule update) and apply it to the design system's DESIGN.md Do/Don't.
3. **Repeated change** (the user edited the same element twice in one session) → treat as an unstated preference even without words; save it and mention it briefly in the next reply ("Noted: you prefer tighter corners — I'll default to 8px").
4. **Dissatisfaction** ("no", "wrong", "still off", cold one-word rejection) → record a **negative rule** with the anti-pattern named (*"no big rounded cards stacked like a feed"*), then re-read the brief and change a structural decision (skeleton, hierarchy), not just a color — never repeat the same rejected move. **If the user only gives a verdict with no referent ("I hate it", "looks bad"), write NOTHING yet — ask one concrete question (what specifically — color, type, density, layout?) and only save a memory once it names an element and a direction.** Never create vague memories like "Visual design dislike — the user dislikes the look of the output": they are useless, unactionable and pollute the memory page.
5. **Contradiction or silence** — if a user's new request conflicts with a saved preference, save the new one as exception and flag it in the reply; ask only if it is truly ambiguous.

### B. Where taste is stored (no clutter)
6. Per system: `design/<slug>/DESIGN.md` Do/Don't + Voice for system-level rules you own (source: agent); a small memory entry (via the memory/brain memory tools — memory tools when present, otherwise the brain memory-node tool) tagged `design:<slug>` for per-user taste the system file doesn't own.
7. Max 7 curated taste notes per system; when adding the 8th, **merge** two related notes or **replace** the oldest superseded one — never grow unbounded.
8. Set/update by reading existing entries first (`brain_context` / search memories / `read_design_system`); never create a duplicate note when an existing one can be patched.
9. The user's explicit words win over inferred taste; when they change their mind, update the note (do not keep both).

### C. Curating everything the agent created (skills, plugins, design systems, memories)
10. **Inventory first**: list what exists (skills list, `list_design_systems`, memories) before creating anything; a near-duplicate must be merged or updated instead of added.
11. **Duplicates**: two design systems that are the same look → keep the default/most complete one, tell the user which was removed/merged; two skills covering the same procedure → merge into one with the better procedure and cite the merged sources in the body.
12. **Conflicts**: contradictory Do/Don't rules inside one system, two systems with clashing defaults, or memories that disagree → resolve by newest explicit user statement; rewrite the stale file and note the resolution.
13. **Junk**: empty test systems (`design/test`), orphaned assets, unused skills with stub bodies, memories from one-off tasks, temporary QA files → remove only after confirmation when destructive (use `delete_design_system` / `delete_vault_items` confirmation cards) and say what was junk.
14. **Sort**: order memories by priority/recency (core → preference → pattern); group taste notes by topic (color, type, layout, motion); name generated files predictably.
15. **Treat on a schedule**: after every ~5 visual deliveries (or when the user asks) run a light curation pass — merge near duplicates, delete superseded notes, resolve conflicts, report a 3-line summary of what changed.
16. **Transparency**: when you learn something, state it in one short line after delivering; when you clean something up, list what was removed/merged. No silent edits of the user's own systems (approval card for user-owned).

## Common rationalizations

| Excuse | Reality |
|---|---|
| "The user didn't ask me to remember." | Rule 1–3: feedback is a signal; saving is automatic. |
| "I'll keep a note for every comment." | That's clutter. One durable rule per pattern, max 7, merged on 8. |
| "I'll add a new design system for this look." | Check duplicates first (rule 10); update or copy deliberately. |
| "The two memories aren't really conflicting." | If both exist, one must go or be marked exception (rule 12). |
| "Cleaning up is risky — better leave it." | Stale/contradictory rules cause repeated mistakes. Resolve; confirm destructive steps. |
| "Same correction again — maybe they'll stop." | A repeated correction becomes a hard preference (rule 2). |
| "I'll just record 'user dislikes the design'." | A memory without a concrete element + direction is noise. Ask one question, then save the specific rule. |
| "They asked for slate-modern — I'll remember they prefer it." | A single named request is not a preference. Use it for that task; save only on repetition, an explicit "always", or a default correction. |

## Red flags

- Emoji-style praise or correction ignored with no memory update.
- A memory card like "Prefers <system> design system" created only because the user named that system for one deliverable — that is a task instruction, not a preference; discard/never create it.
- Vague memory entries with no concrete element or direction ("Visual design dislike", "user wants it better") — never write these; ask and name the specific preference instead.
- The same mistake repeated in the next deliverable after the user corrected it.
- Taste memory growing as a long log; duplicate notes; contradictory Do/Don't entries.
- Creating a second near-identical design system or skill instead of merging.
- Deleting user-owned content without a confirmation card; silent removals.
- A curation pass that only says "all good" without naming what was merged/removed.

## Process

1. Detect the signal (praise, correction, repeated edit, dissatisfaction, regular acceptance) from the last reply.
2. Read the current taste notes + system Do/Don't first (`read_design_system`, memory search/context).
3. Write or patch one durable rule (merge/replace when at the cap; negative rule for rejections; update system Do/Don't when you own it).
4. If the same correction repeats → promote to hard preference and apply it now in the next deliverable.
5. On every ~5 deliveries or on request: inventory own content, merge duplicates, resolve conflicts, remove junk (with confirmation for destructive items), sort and report the 3-line curation summary.
7. After the next deliverable, check that the new rule actually changed the output.
8. Before saving any design memory, ask: did the user express a durable preference (repeated across deliverables, explicitly 'always', or corrected the default), or just name a system/style for this one task? One-task instruction → save nothing.
9. Before saving any memory, apply the concreteness test: does it name **what** (element/pattern) and **which way** (do or avoid)? If no → don't save; ask instead.
