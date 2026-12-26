---
name: flowr-doctor
description: Use when Flowr itself is broken or misbehaving — errors, invalid settings, missing skills/folders, stuck replies, cache or index problems — diagnose with flowr_health and repair safely
bundle: core
source: bundled
version: 2
vital: true
---

# Flowr doctor

When the user reports that **Flowr itself** is misbehaving (not the task they asked for), diagnose before touching anything: run `flowr_health`, map the symptom to the right `flowr_repair` action, run it, then run `flowr_health` again to confirm. Never use shell commands to repair Flowr.

## When to Use

- Chat errors, missing API-key warnings, unreachable local server, no model selected.
- `flowr.yaml` invalid / settings reset unexpectedly; safe mode active; search returns nothing or stale results.
- Missing vault folders or missing core skills; interrupted replies stuck after a crash; orphan background processes.
- Cache bloat or stale web pages; orphan attachments left after deleting chats.
- The user says "Flowr is broken", "settings are gone", "it won't search", "the reply is stuck".

**When NOT to use:** a normal task request, a design/document issue (use the design skills), or a question about how the app works (`flowr-guide`).

## The Iron Law

**Diagnose → repair one thing → verify.** Never run a repair blindly, never run several destructive repairs in a row, and never edit or delete vault files with `run_command` to "fix" Flowr. If `flowr_health` shows no problem, say so instead of guessing.

## Process

1. Call `flowr_health` and read the checks: `[error]` first, then `[warn]`, then `interrupted`, memory queue, orphans, config summary.
2. Pick the single matching repair from the table below. If the cause is not clear, report the failing check to the user and ask one concrete question — do not fire repairs at random.
3. Run `flowr_repair` with that action. Destructive actions (`repair_config`, `clear_web_cache`, `clear_tool_results_cache`, `clear_orphan_attachments`, `discard_turn_journal`) show the user an approval card first — if they decline, stop and say nothing changed.
4. Call `flowr_health` again and confirm the check is now `ok` (or explain what still needs the user's hand, e.g. entering an API key in Settings → Providers).
5. Report in plain words: what was wrong, what you ran, what is fixed, what the user still needs to do. Never paste raw logs or keys.

## Symptom → action

| Symptom in `flowr_health` | Repair |
| --- | --- |
| Settings file: `flowr.yaml could not be read` / `was invalid` | `repair_config` (rewrites valid defaults, backs up the broken file) |
| Search index unavailable or `safeMode` after a crash | `rebuild_index` |
| Web pages stale or cache too big | `clear_web_cache` |
| Oversized tool outputs piling up | `clear_tool_results_cache` |
| Interrupted replies waiting after a crash | `discard_turn_journal` (only if the user doesn't want to resume them) |
| Unreferenced `assets/chat/` files or temp uploads | `clear_orphan_attachments` |
| Vault folders missing (e.g. after moving files) | `reseed_missing_dirs` |
| Core skills deleted from `skills/` | `reseed_core_skills` |
| Provider key missing / local server unreachable / no model | Not a repair: tell the user where to fix it (Settings → Providers / Models) |
| Orphan background commands listed | Not a repair: the user confirms the cleanup in Settings → System, or run `flowr_repair` only if an action exists; otherwise report the PIDs |

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "I'll skip health and just repair the likely cause." | Repairs touch settings, caches and drafts; diagnose first so you fix the real problem. |
| "The config looks broken, I'll rewrite flowr.yaml with write_file." | `repair_config` keeps readable values and snapshots the broken file — hand-editing loses settings and skips the backup. |
| "I'll delete the cache with run_command." | Shell calls stall on approval cards and bypass the safe repair path; `flowr_repair` is the supported way. |
| "The user probably doesn't need these interrupted drafts." | `discard_turn_journal` is destructive — let the user confirm on the card. |
| "Health still shows a warning, I'll run every repair." | One cause, one fix, then re-check. Unrelated warnings get explained, not "fixed". |

## Red flags

- Running any repair before `flowr_health`.
- Running more than one destructive repair without re-checking health between them.
- Using `run_command` / `write_file` to edit `flowr.yaml`, delete caches or delete vault files.
- Claiming something is fixed without a second `flowr_health` showing the check is `ok`.
- Echoing API keys or env values from diagnostics (they are redacted — keep them that way).
