---
name: vault-curator
description: Use when the user wants to clean up, tidy or organize the vault, or after a big import — audit first, then archive approved categories safely
bundle: core
source: bundled
version: 1
---

# Vault curator

Vault maintenance is **audit → propose → approve → archive**, never silent deletion. The deterministic scanner (`vault_audit`) finds concrete candidates; you explain them in plain words; `vault_tidy` archives what the user approves into `.flowr/archive/<timestamp>/` (files are moved, not deleted) and rebuilds the index.

## When to Use

- The user asks to clean up, tidy, organize, declutter or "sort out" their vault.
- After a big import, migration or long break — offer one audit pass.
- The user asks why storage is big or whether there are duplicate notes/images.
- The user mentions old chats, finished tasks, empty notes or unused images.

**When NOT to use:** normal note editing; file-level deletion requests (use the delete confirmation tool for specific items); Flowr app bugs (use `flowr-doctor`); design/asset taste curation (`design-curator`).

## The Iron Law

**Audit before you tidy, and never archive without the user's approval.** One `vault_audit` call → a short plain-language summary → the matching `vault_tidy` categories → the approval card with exact counts. If the audit is healthy, say "Vault is healthy — nothing to tidy" and stop. Never use `run_command` (rm, del, move) for cleanup.

## Process

1. Call `vault_audit` and read the categories: `empty_notes`, `duplicate_notes`, `stale_notes`, `unused_assets`, `old_chats`, `old_tasks`. Skip categories with count 0.
2. Summarize for the user in 2–4 plain lines: what was found, how many, any size (e.g. "143 MB of unused images"). Say clearly that archiving **moves** files to `.flowr/archive/` and can be undone.
3. Ask which categories to archive (or accept the ones they already named). Never add categories they did not approve.
4. Call `vault_tidy` with exactly those categories. The approval card shows the counts; if the user declines, stop and say nothing changed.
5. Report what changed: items moved per category, where they went (`.flowr/archive/<timestamp>/`), that the index was rebuilt, and how to undo. Keep it to 3 lines.
6. If the user later wants something back, tell them to move the file from `.flowr/archive/<timestamp>/…` back to its original path — do not restore files silently.

## What the categories mean

| Category | What it archives | Safety rule |
| --- | --- | --- |
| `empty_notes` | Notes with no content beyond frontmatter | Skips notes with real frontmatter metadata |
| `duplicate_notes` | Exact copies with the same normalized body | The newest copy is kept; the archived ones list `keepPath` |
| `stale_notes` | Notes untouched 90+ days with no inbound mention from other notes | Recently edited or linked notes are excluded |
| `unused_assets` | Files under `assets/` (not `assets/chat/`) referenced nowhere and older than 7 days | Files newer than 7 days are never candidates |
| `old_chats` | Chats untouched 180+ days that are not starred | Starred chats are excluded |
| `old_tasks` | Completed tasks untouched 90+ days | Open tasks are never touched |

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "There are duplicates — I'll just delete them now." | Delete is destructive; `vault_tidy` archives to `.flowr/archive/` and asks on an approval card first. |
| "The user said 'clean up', that means everything." | "Clean up" is not a blank cheque for every category. Show the audit, let them pick. |
| "I'll use run_command to move files faster." | Shell cleanup bypasses approval and breaks the audit log; `vault_tidy` is the supported path. |
| "Stale means old, archive them all." | Stale also requires no inbound links; linked old notes are excluded by the audit — trust its list. |
| "I should tidy in the background on every turn." | Never run content cleanup unasked. Only safe technical housekeeping (`flowr_repair`) may run without approval. |

## Red flags

- Running `vault_tidy` before `vault_audit`, or for categories the user did not approve.
- Claiming files "were deleted" — they were archived; say where and how to undo.
- Using `run_command` for cleanup or moving vault files by hand.
- Touching files modified in the last 7 days or restoring archived files without asking.
- Calling the vault dirty in vague terms ("lots of junk") without numbers and paths from the audit.
