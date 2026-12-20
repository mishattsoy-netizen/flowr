# Agent Memory & Initiative — design (locked)

> Status: **implemented in Slice 5c** (2026-12-21). Supersedes the multi-brain model.
> Implementation notes: tests in `src/lib/memory/*.test.ts`, `src/lib/agent/memoryReview.test.ts`, `src/lib/agent/prompt.test.ts`, `src/lib/agent/chatRoute.test.ts`; deferred to 5d: review consolidation pass, SSE push (`memory_updated`/`memory_pending`; the chat chip currently polls pending), attachment work untouched. Live smoke: Memory page CRUD / Pending / From you / Grid / Map / settings / composer breakdown verified in browser; the live LM Studio background-review call hit an LM Studio error (`The database connection is not open`) and was covered by scripted-model tests instead.
> Implementation plan: `docs/plan-v0.1.md` **Slice 5c**. Reliability follow-up: **Slice 5d** + `docs/reliability-scope.md`.

Flowr's agent should get more useful the longer the user talks to it: learn durable facts, preferences, likes/dislikes and working-style rules; build a stable profile; show everything it knows in a readable, editable Memory page; and never let learned memory bloat or break the prompt. The learning loop follows Hermes' background-review pattern, simplified for Flowr's single TypeScript engine.

## Locked decisions

1. **One memory store per vault.** Multiple "brains" are retired. Existing Brain canvas is kept as the **Map** view of the same store.
2. **Notes stay notes; memories stay memories.** A memory can link a note / folder / workspace as its source; it never copies a note into memory.
3. **Memory page has three views:** horizontal cards (1 per row), grid (2–3 per row), Map (current canvas for now).
4. **Background review after replies** is the automatic learning loop (async, after the turn, never during the reply).
5. **Pending area + in-chat chip** instead of silent writes when Ask-before is on: Approve / Edit / Discard.
6. **Budget presets locked:** Low 1k · Default 2k · High 6k · Ultra 20k (total tokens), per-memory **150 / 300 / 500 / 1000** tokens, plus **Custom** (type token counts) and the auto safety clamp.
7. **Custom instructions + About you are user-authored**, stay editable in Settings → Personalization, wired into the prompt and shown on the Memory page as a read-only pinned "From you" group.
8. **Prompt layout is cache-first:** all memory content lives in a dynamic tail block before the current message, never in the stable system prefix.
9. **Memory page owns memory settings** (saving, ask-before, suggest related, Background model, budget, default temporary lifetime, activity/stats). Settings → Personalization keeps only user instructions and links to Memory. No separate self-improvement page.

## 1. Data model & files

```
<vault>/
  memories/
    <slug>.md                 # one memory per file, frontmatter + body
    .groups.json              # group definitions: [{ id, name, order, color? }]
  .flowr/
    cache/memory/
      pending.json            # proposals waiting for approval (Ask-before)
      review-queue.json       # durable pending review jobs (see §4)
    logs/memory.jsonl         # activity feed: created/updated/merged/expired/archived/approved/discarded
```

Old `brain/main/*.md` memory nodes migrate once into `memories/` (see §7); multi-brain `.meta.json` and entity/workspace/section nodes are retired. A backup of the old `brain/` folder goes to `.flowr/backups/`.

### Memory file frontmatter (zod: `MemoryFrontmatter`)

```yaml
id: m_1a2b3c4d
title: Prefers direct answers without filler
group: Preferences          # group id/name; default groups: Personal, Preferences, Work, Design, Health, Development, Other
tags: [communication, tone]
priority: high              # low | normal | high | core
pinned: true                # pinned / core entries feed the always-on core profile
scope:                      # where the memory is relevant for retrieval
  type: global              # global | workspace | folder
  id: null                  # workspace name / folder path when scoped
lifecycle:
  temporary: false
  active_from: null
  active_until: null        # temporary memories expire automatically -> archived
status: active              # active | archived
source:
  created_by: agent         # user | agent | import
  chat_id: k_…              # optional provenance
  note_paths: []            # linked notes/folders/workspaces (plain vault paths)
created: 2026-12-21T…
updated: 2026-12-21T…
last_confirmed: 2026-12-21T…
use_count: 0
```

Body: markdown, one idea per entry, capped by the **per-memory token limit**. Empty/oversized proposals are rejected or shortened at write time.

Rules:
- `status: archived` + `active_until` in the past are excluded from retrieval; kept for history, renewable/pinnable.
- `priority` + `pinned` drive prompt ordering; `scope` filters retrieval per context (active workspace/folder + global); tags are optional filters/search labels, not a second taxonomy.
- Secrets (API keys / env key names / password-like values) are never accepted into memory; validation rejects and logs without content.

### Config (`flowr.yaml`)

```yaml
personalization:
  instructions: ""          # Custom instructions (Settings → Personalization)
  about_you: ""             # About you
memory:
  saving: default           # off | low | default | often
  ask_before: false
  suggest_related: true
  budget_preset: default    # low | default | high | ultra | custom
  total_tokens: 2000        # explicit values; presets write their numbers here
  per_memory_tokens: 300
  background_model: auto    # auto (same as chat) | { provider, model }
  temporary_ttl_days: 30    # default lifetime for temporary memories
```

## 2. Budget & auto safety clamp

| Preset | Total | Per memory |
|---|---|---|
| Low | 1,000 | 150 |
| Default | 2,000 | 300 |
| High | 6,000 | 500 |
| Ultra | 20,000 | 1,000 |
| Custom | typed | typed |

**Auto safety clamp:** `effective_total = min(configured_total, floor(0.40 × model_context_window))`. The setting is never overwritten — the bar and prompt builder show the effective value and why (e.g. "Ultra · clamped to 3.2k on this 8k model"). Unknown context window falls back to 8,192 → 3.2k. Custom total range 250–50,000 tokens; per-memory range 50–4,000 tokens.

- **Core profile share:** pinned/core memories may use at most **25% of effective_total**; the rest is filled on demand from retrieved memories.
- Token counting uses the app's existing character-based estimator (`estimateTokens`, ~4 chars/token) at build time; real provider usage is shown after a reply.
- Per-memory cap is enforced at write/proposal time, shown live in the card editor (`184 / 300 tokens`), and used by extraction to split or shorten overly long facts.

### Budget bar (macOS-storage-style segmented bar)

Two places, same component:
- **Memory page top:** effective memory budget used (`core + retrieved`) / total, plus what it means inside the context window.
- **Composer context popover:** full prompt breakdown replacing the simple total.

Segments (fixed colours + legend): **System & tools** · **Vault guide (AGENTS.md)** · **Your instructions** (Custom instructions + About you) · **Skills** · **Memories** (core + retrieved) · **Conversation history** · **Dynamic now** (date/time block) · free. Segment values are estimates from char counts; the overall "used" number switches to the provider's real `promptTokens` after a reply.

## 3. Prompt assembly & caching (locked layout)

Providers cache the longest unchanged prefix (OpenAI/OpenRouter, Gemini implicit, Ollama/LM Studio prefix reuse). Flowr's job is keeping the prefix stable.

```
[stable prefix — cached]
  IDENTITY + behaviour rules + TOOL_RULES
  tool schemas (deterministic sorted order)
  AGENTS.md
  Custom instructions + About you        ← changes only when the user edits them
  Skills index (sorted)

[conversation history — cached up to previous turn]

[dynamic tail — rebuilt each turn, immediately before the current user message]
  <current_context>Date/time, relevant runtime bits</current_context>
  <memory_context> core profile + retrieved memories (budget-packed) </memory_context>
  user message
```

Concrete changes from today:
- Remove `[CURRENT CONTEXT] Date…` from the top of the system prompt; date/time moves to the tail block. Vault name/path and platform remain in the stable prefix (they don't change).
- Remove `## Brain` from the system prompt entirely. Memory content is appended to the current user message (ephemeral, never persisted into the transcript) as two context blocks.
- Sort tool names and skills deterministically; never write timestamps, random ids or "last updated" into the prefix.
- **Cache effect:** a background memory write only changes the tail of the *next* turn; system + prior history stay byte-identical, so the provider/local model reuses the prefix and cloud cached-token pricing applies. System prefix only rebuilds when the user edits instructions/AGENTS/skills or the toolset changes; compression intentionally rewrites history.
- Background review uses its own small prompt, never the chat system prompt.

### Retrieval

1. Core profile: pinned/core memories (and high-priority patterns), ordered by priority, capped at 25% of effective budget.
2. On-demand (when `suggest_related` is on): rank active, non-expired memories by scope match (global + current workspace/folder), FTS/keyword overlap with the latest message, tag match, priority and recency; pack until the remaining budget is full. `scope`-mismatched memories are skipped. Expired/archived/pending never injected.
3. Empty result → no `<memory_context>` block (zero tokens).
4. Injection updates `use_count`/`last_used` asynchronously.

## 4. Background learning loop

Pipeline (server-side, after the reply finishes and the transcript is written):

1. **Snapshot**: user message + final assistant reply (+ compact tool outcome digest), capped (~4k chars). Not the whole conversation.
2. **Signal gate** (cheap, local): decides whether to enqueue a review based on the saving slider and signals (explicit remember/preference/correction, praise/complaint, new personal fact, repeated behaviour). Pure task turns skipped.
3. **Queue**: durable `review-queue.json` per vault, coalesced per chat; one worker per vault; for local providers deferred while a generation is active (idle check) so it doesn't fight the next prompt; resumes after restart (ties to Slice 5d).
4. **Review call**: small prompt with snapshot + up to ~10 candidate existing memories (FTS/keyword from snapshot) + group list + strict JSON instructions; output ops `create | update | merge | archive | forget` with title/body/group/tags/priority/scope/lifecycle/reason. Output capped by per-memory and total limits; max ~5 ops.
5. **Validation**: zod schema, allowed fields only, group/scope validity, secret filter, body token cap, dedupe against candidates/current memories (exact + normalized near-duplicate), conflict safety (don't overwrite user-edited pinned memory silently — propose update instead).
6. **Write path**:
   - `ask_before: true` → append proposals to `pending.json`; Memory page **Pending** area + small in-chat chip; Approve / Edit / Discard.
   - `ask_before: false` → apply via the single vault writer; log to `memory.jsonl`; UI refreshes.
   - User-authored `About you` / `Custom instructions` are never auto-edited.
7. **Consolidation** (not every turn; every N accepted memories or idle/weekly): merge duplicates, promote repeated facts into high-level **pattern** memories, archive expired/stale entries. Under Ask-before, consolidation proposals go to Pending too.

**Saving slider semantics**

| Mode | Behaviour |
|---|---|
| Off | No automatic review. Manual add/edit and Ask-agent changes still work; an explicit "remember this" is saved only via confirmation. |
| Low | Precise: only clear explicit signals (user states preference/correction, "remember…"). Minimal inference. |
| Default | Meaningful turns only; reviewed with cadence (every few turns or when a signal fires); skips chit-chat/task-only turns. |
| Often | After every turn with any candidate info; updates patterns quickly; still deduped and capped. |

**Background model**: default `auto` = same provider/model as the chat. Setting allows choosing any configured model/provider; review then replays only the compact digest (never assumes warm cache). Paid API reviews are tiny (a few thousand input tokens + small output) but are real billed calls — the setting page says so. Local models defer while busy. Failure/timeout never affects the chat; logged and skipped.

**Self-improvement scope**: what it learns are memories — profile facts, preferences (likes/dislikes), and **working-style rules** ("direct answers, no filler", "plain-language reports"). Skills stay separate `SKILL.md` files (not touched in 5c). No autonomous system-prompt edits, no tool creation, no hidden changes; every write appears in Activity and can be edited/deleted. Wiring thumbs up/down as a review signal comes later.

## 5. Memory page & settings

Replaces the Brain page. Sidebar entry becomes **Memory**; the existing canvas is the **Map** view (same store, links; entity/workspace/section canvas nodes retired).

- **Header:** title, search field (title/body/tags/groups), **Ask Flowr** input ("merge these two", "forget my old address", "what do you know about my design taste?"), view switch **Cards · Grid · Map**, settings gear.
- **From you** pinned group: About you + Custom instructions as read-only cards with Edit → Settings → Personalization.
- **Groups** as sections (default groups + custom; group management in gear/menu). Each card: title, short body, group, tags, priority/pin, scope, lifecycle badge (Temporary · expires in N days), source link (chat / note), token counter, actions (edit inline, pin, archive/delete, renew, change group/scope).
- **Pending** area (visible when Ask-before proposals exist, or count badge in header): diff-style proposal cards with Approve / Edit / Discard, plus a small chip inside chat for proposals from that reply.
- **Stats strip** (real numbers only): total memories, groups, active vs temporary, new this week, "used in N replies", core profile budget use, effective memory budget vs context window. + **Activity** feed from `memory.jsonl` (added / updated / merged / expired / approved / discarded).
- **Ask Flowr** runs a memory-scoped background agent (memory tools only) returning proposed edits as a diff; Apply / Discard. Never edits notes/tasks/system files.
- **Settings sheet (gear on Memory page):** Memory saving, Ask before saving, Suggest related memories, Background model, budget preset slider + Custom numeric fields, core/budget explanation, default temporary lifetime, reset/clear options. Settings → Personalization: Custom instructions + About you (now actually saved in `flowr.yaml` and sent to the prompt) + a link to Memory; its mock Memory card is removed.
- **Pending / activity persistence:** `.flowr/cache/memory/pending.json` and `.flowr/logs/memory.jsonl`; gitignored (.flowr). Memory entries themselves are vault files, so git sync and external editing keep working.

## 6. API surface (proposal)

- `GET/POST /api/vault/memories` — list (filters: group/status/search), create (user-authored).
- `PATCH/DELETE /api/vault/memories/[id]` — edit/pin/scope/lifecycle/archive/delete.
- `GET/POST /api/vault/memories/pending` — list proposals; `[id]/approve|edit|discard`.
- `POST /api/memory/ask` — memory-scoped agent request (returns diff/proposal).
- `GET /api/memory/status` — queue/worker/background-model state, effective budget, clamp reason, activity.
- Config via existing `/api/local/config` (`memory`, `personalization`).
- SSE vault events extended: `memory_updated`, `memory_pending`.
- All writes go through the single server writer; rejections become 400 with plain-language errors.

## 7. Migration

- One-time on vault open after slice ships: `brain/main/*.md` nodes with `type: memory` → `memories/<slug>.md` (`group: Other`, priority mapped low/normal/high, pinned preserved, created_by preserved, scope global); entity/workspace/section nodes are dropped from memories (sources can re-add links); backup old `brain/` to `.flowr/backups/brain-pre-memory-<date>/`; write marker `.flowr/cache/memory-migrated.json`.
- Map view reads the migrated memory files + links. Old brain API routes may stay as compatibility wrappers during migration, then retire.
- Rollback: restore backup folder; memory files are plain markdown.

## 8. Out of scope for 5c

Embeddings/vector search; skill self-creation; thumbs feedback wiring; Telegram memory commands; subagent visualization; multi-chat concurrency; crash/quit recovery (these last two + error UX are **Slice 5d — Reliability**, `docs/reliability-scope.md`). The review queue is designed durable from day one so 5d can harden it without redesign.


## Revision — memory UX pass (2026-12-21)

The first build exposed inline editing, a stacked page, fixed default groups, and a 30-day temporary default. Locked changes:

- **Memory details popup** (`src/components/memory/MemoryDialog.tsx`) replaces inline editing on cards and the old inline New-memory card. It follows the canvas node details card: top percentage bar (`tokens / per-memory limit`, blue → amber → red), serif title, muted memory text, divider, icon + label rows with coloured pills (Importance High/Medium/Low red/amber/blue; group colour dot; tags; Applies to). Footer holds archive/restore, delete, Cancel, Save; the change-request strip sits above it. Pending-suggestion Edit also opens a `Popup` (`Edit suggestion`) instead of editing inline.
- **Temporary memories require an end date.** `active_until` is mandatory whenever `temporary` is true (repo `createMemory`/`updateMemory`, create/patch/pending routes, UI Save validation and `normalizeProposal`). The absolute `Ends on` date is stored end-of-day local time. `memory.temporary_ttl_days` is removed from `flowr.yaml`, config API, types and settings — there is no default lifetime. Trips/events use the chosen end date; expiry filtering in `context.ts` already hides expired memories. A rewrite proposal keeps the target's existing end date.
- **Groups are manageable.** Settings → Memory → Groups lists all groups with colour dots; add custom groups and remove any group except `Other` (fallback). Removing reassigns its memories to `Other`; removing a default hides it via `.groups.json {removed:[…]}` and re-adding restores it. API: `POST /api/vault/memories/groups` `{action:'add'|'remove', name|id}`.
- **Plain-language labels:** "Core profile"/"On demand" → **Always included** (formerly pinned) and **When relevant**, with a one-line explanation under the budget bar. Page lead is one line; the 4 stat columns are removed; cards show only meaningful coloured badges (High priority, Always included, Ends/Ended date, Archived) plus a small percentage bar instead of token numbers. Ask Flowr is a visible card (AI tile + blue button) under the toolbar. Empty sections use solid subtle borders, and "Nothing written by you yet" is dimmed. No personal examples in placeholders.
- **Per-memory change request:** the popup has a compact AI strip ("Ask Flowr to change this memory…" + send). It calls `POST /api/memory/ask` with `{message, target_memory_id}`; the route restricts context and proposals to that memory, and the result lands in Pending for approval/discard.


## Revision 2 — memory polish pass (2026-12-21)

- **Cards:** titles use the normal UI font (not serif), a dim `Edited <date>` appears under the text (and in the grid footer), and group counts sit next to the group name. Delete hover is red-tinted (no conflicting hover text class).
- **Popup:** 500px wide with larger type and spacing; title and memory text sit in separate filled boxes (radius 12); parameter rows use a fixed 160px label column so each pill/switch/date control sits close to its label. Temporary memories show **Starts** (optional) and **Ends on** (required) using the custom `Calendar` popover (Clear / Today footer; 264px panel), not the native date input. Tags pill shows the first three tags + `+N`. Last edited is shown dimmed in the top bar.
- **Tooltips:** all memory UI tooltips use the app `Tooltip` component (cards, dialog controls, send/close/archive/delete, settings gear, group delete, budget segments/legend, chat chip, accent swatches) instead of native `title` attributes.
- **Budget bar semantics:** the Memory page bar now summarizes stored active memories — **Always included** = tokens of pinned/core memories, **When relevant** = tokens of all other active memories, remainder **Free**. (The composer popover still shows the live prompt estimate.)
- **Settings segmented controls:** `Segmented` accepts per-option `icon` and `color`; active pill is tinted with that option's color and a small colored dot appears for coloured options. Memory saving (Off grey · Low blue · Default green · Often amber) and Memory budget (Low blue · Default green · High amber · Ultra violet · Custom grey) use colours; Appearance adds relevant icons to Colour mode (Monitor/Moon/Sun), Context meter (Minus/Circle/Percent), App font (Type/Feather) and Sidebar density (Rows3/AlignJustify).
