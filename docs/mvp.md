# Flowr Local — MVP & Rebuild Spec

> **License note (2026-12-23):** Flowr's project license changed from MIT to **CC BY-NC-SA 4.0** (source-available, non-commercial, attribution + share-alike). MIT references below are historical planning notes; the current license is in `LICENSE` and `README.md`.


**Date:** 2026-12-19
**Status:** Draft for review — supersedes the storage/architecture parts of `docs/superpowers/specs/2026-12-19-flowr-local-design.md` and `docs/superpowers/plans/2026-12-19-flowr-local.md`
**Last cloud state (restore point):** private `mishattsoy-netizen/flowr-app`, tag `restore-point-pre-local` (`a5ba7935`)
**New public repo:** planned — `mishattsoy-netizen/flowr`, fresh history, MIT

---

## 1. The goal

**Flowr Local is an open-source desktop workspace (notes, canvas, tasks, dashboard) stored as plain files in one folder — readable and writable by any AI agent — with a Brain you can see and edit and an AI that lives in that same folder.**

One line for the README:

> Your second brain as a folder of files. Notes, canvas, tasks and a visible memory graph — open to Claude Code, Hermes, or Flowr's own agent.

What changed in the thinking (2026-12-19):

| Decision | We chose |
|---|---|
| Direction | Open-source, local-first desktop app. Not SaaS. Not competing with Claude Cowork on features. |
| Storage | **Files are the source of truth** (markdown + JSON in a vault folder). SQLite is only a hidden index/cache. *(Replaces the earlier "SQLite tables + repo" plan.)* |
| Structure reference | **Hermes Agent** — config layout, skills, plugins, memory files, project context files, git-based sync |
| AI engine | Flowr's own TypeScript agent loop behind an `AgentEngine` interface; Hermes/Claude adapters optional later |
| Other agents | Vault folder is directly readable (no app needed) + Flowr exposes an **MCP server** for structured ops/search |
| Sync | The vault is a git repo. GitHub connector = `git remote` + commit/pull/push (same technique as `hermes-vault` sync) |
| Model providers (v0.1) | Ollama, LM Studio, OpenRouter, Gemini API |
| Money | None. MIT license. |
| Codebase strategy | **Fork-clean** — the public repo contains only local code; cloud code stays on `main` of the private `flowr-app`; no `isLocalMode()` dual-mode branches in the new repo |
| Backend shape | **One writer process** — the Next server (forked by Electron) owns vault files, index, watcher, agent, MCP and git; the renderer only calls `/api/*`; Electron main = window, updater, PDF |
| Quality bar | Stability, one consistent visual language, boring/futureproof code, tidy repo — see §15 |

---

## 2. Why we rebuild

1. **The generic pitch is gone.** Claude merged chat + Cowork into one product with canvas, docs, memory, projects and skills. AFFiNE (~83k stars) and AppFlowy (~80k stars) already own "open-source Notion + Miro with local AI". A one-person SaaS competitor in that space loses.
2. **What is not copied:** a user-curated memory graph (the Brain), all workspace content visible to one agent, and files that outlive the app. Claude's memory is a flat topic list; Obsidian MCP sees a flat vault; AFFiNE has no editable memory graph.
3. **The old architecture blocks the strongest feature.** Today Flowr's content and AI stack live in Supabase (cloud). "Accessible to other agents" would depend on Flowr running and an API. Files-as-truth makes every other agent a first-class client for free.

---

## 3. Core principles

1. **Files are truth.** Every note, canvas, task, chat, brain node, skill and plugin is a file in the vault. Delete the app, the data stays readable.
2. **The vault is agent-readable.** `AGENTS.md` at the vault root explains the layout to any agent (Claude Code, Hermes, Codex, Flowr's own agent). No proprietary format, no account.
3. **Hermes-shaped extensibility.** Settings in `flowr.yaml`, secrets only in `.flowr/.env`, knowledge in `skills/<name>/SKILL.md`, behavior extensions in `plugins/`, external tools via MCP. Nothing hidden behind an admin panel.
4. **Borrow, don't invent.** Where a standard exists (SKILL.md, AGENTS.md, plugin manifest, kanban in markdown, frontmatter properties, git sync), copy it and adapt.
5. **Bring your own model.** Ollama / LM Studio / any OpenAI-compatible endpoint / hosted API key. Local works offline.
6. **Git is the sync engine.** No realtime, no accounts, no server. Conflict handling adapted from `hermes-vault`.
7. **Keep Flowr's design.** The dark editorial UI, bento dashboard, canvas and kanban stay. Quality is part of the product.
8. **Boring dependencies.** Electron, Next, React, Zustand, better-sqlite3, chokidar, gray-matter, FTS5, `@modelcontextprotocol/sdk`. No new frameworks.

---

## 4. Borrow, don't invent — reference table

| Source | Where | What we take |
|---|---|---|
| **Hermes Agent** | github.com/NousResearch/hermes-agent, hermesagent.com/docs | `config.yaml` vs `.env` split; `skills/<name>/SKILL.md` (+ `references/`, `scripts/`, `templates/`); `plugins/<name>/plugin.yaml` + code with hooks; `AGENTS.md`/`CLAUDE.md` context-file convention; `state.db` SQLite+FTS5 as *index* (Hermes keeps sessions there; ours stay files); `SOUL.md`/memory-as-markdown idea → our Brain; tool-call loop, hop caps, repeat-failure guard (already mirrored in `toolLoopConfig.ts`) |
| **hermes-vault sync** (your own `mishattsoy-netizen/hermes-vault`, `sync/hermes_sync.py`) | local | The sync model: git repo as hub, whitelist of synced paths, **never sync secrets/index**, deletions propagate, 3-way per-file merge (`local != baseline ? local : remote`), offline-safe push/pull, run lock, one-line run log |
| **Claude Code** | code.claude.com/docs/en/skills.md, /plugins/manifest-reference.md | `SKILL.md` frontmatter (`name`, `description`, `when_to_use`, `allowed-tools`, `argument-hint`, `disable-model-invocation`, `user-invocable`); custom commands merged into skills (skills double as `/slash commands`); plugin layout `.claude-plugin/plugin.json` + `skills/ commands/ agents/ hooks/ .mcp.json`; progressive disclosure (only the skill index is in the system prompt, the body loads on use) |
| **Agent Skills standard** | agentskills.io | SKILL.md is the cross-tool standard (Claude, Hermes, Codex…). Flowr reads/writes the same files → skills are portable Hermes ↔ Claude ↔ Flowr |
| **AGENTS.md** | agents.md (Linux Foundation) | One `AGENTS.md` at the vault root: setup, layout, conventions, "how to edit this vault" rules. No custom format; works with every agent that reads AGENTS.md |
| **Obsidian** | help.obsidian.md, obsidianmd/obsidian-sample-plugin | Vault = folder; hidden `.obsidian/` for app config; markdown + YAML frontmatter properties; plugin = `manifest.json` (`id, name, version, minAppVersion, description, author, isDesktopOnly`) + `main.js` + `styles.css`; `.gitignore`-able config |
| **Obsidian Bases** | help.obsidian.md/bases/syntax | `.base` = YAML view definition (filters, formulas, views over note properties). Reference for Flowr's kanban/task views as a *view over task files' frontmatter* (one file per task, board = grouped view) |
| **Obsidian Kanban** | mgmeyers/obsidian-kanban (archived) | Markdown-backed boards: lanes as `##` headings, cards as `- [ ]` tasks. We take the "board is derivable from markdown" idea but use **one file per task with `status` in frontmatter** (no merge conflicts on git sync) |
| **Obsidian Git** | Vinzent03/obsidian-git | UX reference: auto-commit on interval/change, pull on start, "Vault backup: message" commit format, manual push/pull buttons |

Not copied: Obsidian's plugin runtime (TS bundle) — our plugins are a small manifest + JS module; Obsidian's proprietary `.obsidian` naming.

---

## 5. The vault

### 5.1 Layout

```
~/Flowr/                          ← the vault (chosen on first run; a git repo)
├─ AGENTS.md                      ← how any agent reads/edits this vault
├─ flowr.yaml                     ← settings (never secrets)
├─ .gitignore                     ← ignores .flowr/ and OS junk
├─ .flowr/                        ← hidden, NEVER synced
│   ├─ .env                       ← API keys only
│   ├─ index.sqlite               ← FTS5 search index + parse cache (rebuildable)
│   ├─ cache/web/                 ← cached web_extract pages
│   └─ logs/
│
├─ notes/                         ← the user tree = the sidebar tree
│   ├─ Flowr/                     ← top-level folder = workspace
│   │   ├─ AI Model Landscape Report.md
│   │   ├─ Security/…             ← folder = sidebar folder
│   │   └─ Canvas 1.flowr.json    ← canvas = a .flowr.json file in the same tree
│   └─ Personal/…
├─ tasks/
│   ├─ finalize-settings-page.md
│   └─ review-trading-notes.md
├─ chats/
│   └─ 2026-12-19-best-cars-under-3k.md
├─ brain/
│   └─ main/
│       ├─ personal-identity.md
│       └─ tech-stack.md
├─ skills/
│   └─ weekly-review/
│       ├─ SKILL.md
│       └─ references/checklist.md
├─ plugins/
│   └─ github-sync/
│       ├─ plugin.yaml
│       └─ plugin.mjs
└─ assets/                        ← images / video / attachments referenced by notes & canvases
```

### 5.2 `AGENTS.md` (vault root, generated on vault creation, user-editable)

```md
# Flowr vault

This folder is a Flowr workspace. Everything is plain files. Flowr (the app) is a viewer/editor
over this folder — you do not need it to read or write anything here.

## Layout
- notes/**.md            Notes. Markdown body with YAML frontmatter (id, title, tags, created, updated).
- notes/**/*.flowr.json  Canvas documents (JSON blocks, shapes, arrows). Do not hand-edit unless asked.
- tasks/*.md             One task per file. Frontmatter: id, title, status (todo|in-progress|done),
                         priority (low|medium|high), due (YYYY-MM-DD), workspace, tags[].
                         Today / Overdue are computed from `due` — never write them as status.
- chats/*.md             Saved conversations. Append new turns as `## User` / `## Flowr` sections.
- brain/<brain>/*.md     Memory nodes. Frontmatter: id, type (memory|entity|workspace|section), label,
                         priority, pinned, position {x,y}, links[{to,label}], ref. Body = the memory text.
- skills/<name>/SKILL.md Skills and slash commands (Agent Skills format: name + description frontmatter).
- plugins/<name>/        Flowr plugins (plugin.yaml + plugin.mjs).
- assets/                Images / video / attachments referenced from notes and canvases.
- flowr.yaml             Settings: model, mcp servers, sync.  NEVER put secrets here.
- .flowr/                App internals (index, keys, logs). Never read/write .flowr/.env.

## Rules
- Creating a task → add a new tasks/<slug>.md (see frontmatter above). Don't reorder or rewrite others.
- Updating a task → edit its frontmatter in place. Never rename a file to change status.
- Adding a memory → brain/<brain>/<slug>.md and link it from related nodes via `links:`.
- New ids: `<prefix>_<8 hex>` (n_ note, t_ task, b_ brain node, c_ chat).
- Keep frontmatter valid YAML. Keep unknown frontmatter fields you find.
```

### 5.3 `flowr.yaml` (settings — Hermes `config.yaml` style)

```yaml
version: 1
vault:
  name: Main

model:
  provider: ollama              # ollama | lmstudio | openrouter | gemini
  model: qwen3:8b
  temperature: 0.7
  # ollama      native API http://127.0.0.1:11434 (auto-detected, no key)
  # lmstudio    OpenAI-compatible http://127.0.0.1:1234/v1 (auto-detected, no key)
  # openrouter  needs OPENROUTER_API_KEY in .flowr/.env
  # gemini      needs GEMINI_API_KEY in .flowr/.env

web:
  backend: ddgs                 # shared default: ddgs | searxng | brave | exa | tavily | firecrawl | none
  search_backend: ddgs          # per-capability override (falls through to backend)
  extract_backend: local        # local (built-in fetch + Readability → Markdown, free) | firecrawl | tavily
  extract_char_limit: 15000     # head 75% / tail 25% window; full text cached to .flowr/cache/web/
  extract_timeout: 120
  cache_enabled: true
  cache_ttl_minutes: 20
  # searxng_url: http://127.0.0.1:8888
  # keys in .flowr/.env: BRAVE_SEARCH_API_KEY (free 2k/mo) · EXA_API_KEY · TAVILY_API_KEY · FIRECRAWL_API_KEY

agent:
  max_hops: 8
  history_messages: 30
  confirm_writes: false         # true = ask before the agent creates/edits files

skills:
  dirs: [skills]                # progressive disclosure: only name+description go in the system prompt

mcp:
  servers: []
  # - name: github
  #   transport: stdio
  #   command: npx
  #   args: ["-y", "@modelcontextprotocol/server-github"]
  #   env: { GITHUB_TOKEN: "${GITHUB_TOKEN}" }   # resolved from .flowr/.env

sync:
  provider: git
  remote: origin
  branch: main
  auto_commit: true
  interval_min: 10
```

**Invariant (from Hermes): settings in `flowr.yaml`, secrets only in `.flowr/.env`.** `${VAR}` in `flowr.yaml` resolves from `.flowr/.env`.

`.gitignore` (generated):

```
.flowr/
.DS_Store
Thumbs.db
```

### 5.4 File formats

**Note — `notes/<folder>/<Title>.md`**

```md
---
id: n_8f2a1c04
title: Hypertech AI Tools & Products Roundup
workspace: Flowr
tags: [ai, research]
created: 2026-07-18T08:08:00Z
updated: 2026-12-19T10:12:00Z
---

## GitHub Monetization

People are quietly printing cash with free GitHub repos…
```

Folders on disk = folders in the sidebar. A "workspace" is a top-level folder under `notes/` (a folder with `workspace: true` in a `_workspace.md`, or declared in frontmatter).

**Task — `tasks/<slug>.md`** (one file per task; kanban column = `status`)

```md
---
id: t_5c1e77aa
title: Finalize settings page
status: in-progress        # todo | in-progress | done   (Today/Overdue are computed, never stored)
priority: high             # low | medium | high
due: 2026-12-20            # YYYY-MM-DD; optional end: 2026-12-22, include_time: true
workspace: Flowr           # optional — top-level folder name
position: 3.5              # float — manual order inside the column
tags: [flowr, ui]
created: 2026-07-12T09:00:00Z
updated: 2026-12-19T10:00:00Z
---

Checkbox/filter option, wire MCP panel.

- [ ] checkbox/filter option
- [x] wire MCP panel
```

Body checklist = subtasks (`SubTask[]` in the old model). Attachments → `[name](assets/…)` links in the body. `completed` is represented by `status: done` (+ optional `completed_at`); the old `overdue`/`today` columns are computed views (`today`: `due == today`; `overdue`: `due < today && status != done`), not stored statuses.

**Canvas — `notes/<folder>/<Title>.flowr.json`** (same tree as notes)

```json
{
  "formatVersion": 1,
  "id": "e1734521a9c4",
  "title": "Canvas 1",
  "background": { "color": "#141414", "opacity": 1, "pattern": "dots", "patternOpacity": 0.4, "patternColor": "#ffffff" },
  "blocks": [
    { "id": "e9d0…", "type": "shape", "shapeKind": "rect", "x": 120, "y": 80, "width": 240, "height": 120, "zIndex": 0,
      "canvasStyle": { "fill": "#1c1c1c", "stroke": "#3a3a3a", "cornerRadius": 12 } },
    { "id": "e7b2…", "type": "shape", "shapeKind": "arrow", "points": [[0, 0], [180, 60]], "zIndex": 1,
      "startBinding": { "blockId": "e9d0…", "side": "right" }, "endArrowhead": { "type": "triangle" } },
    { "id": "e5c1…", "type": "text", "content": "Note title", "x": 130, "y": 90, "zIndex": 2, "containerId": "e9d0…" }
  ]
}
```

Blocks are the store's `EditorBlock` objects verbatim minus `canvasId` — keeps ids, `zIndex`, `groupId`, frame `parentId`, arrow `points`/bindings/`pathMode`/arrowheads, `containerId` text labels, `canvasStyle`/`canvasStyleExt` → lossless round-trip. Replaces the dead `src/lib/canvas/flowrFile.ts` Excalidraw envelope (not adopted; no Excalidraw compat in v0.1). PNG/JPG export stays as-is.

**Chat — `chats/YYYY-MM-DD-<slug>.md`**

```md
---
id: c_4b9d02e1
title: Best cars under 2–3k USD
model: ollama/qwen3:8b
created: 2026-12-19T10:01:00Z
---

## User
what are the best cars under 2-3k usd

## Flowr
Finding a reliable car for 2,000–3,000 in 2026 requires…

<!-- tool: create_task {"title":"Compare Mazda Miata listings","status":"todo"} → ok -->
```

Append-only per exchange. `<!-- tool: … -->` comments are the transcript's tool log (readable, ignorable).

**Brain node — `brain/<brain>/<slug>.md`**

```md
---
id: b_1f0c9d22
type: memory               # memory | entity | workspace | section
label: Personal Identity
priority: 3                # 1–5, higher = more likely kept when the prompt budget is tight
pinned: true
enabled: true
position: { x: 242, y: 118 }   # graph placement (px on the brain canvas)
links:
  - to: b_9a0e5b11
    label: relates to
    from_side: right       # optional pinned port: top | right | bottom | left
    to_side: left
  - to: b_77c2d4f0
    label: works on
ref: null                  # optional: note/workspace id this node points at
tag_name: identity         # optional chip
tag_color: "#3d7a5a"
active_from: null          # optional lifecycle window (ISO date)
active_until: null
created_by: user           # user | bot
created: 2026-07-14T12:00:00Z
updated: 2026-12-19T09:30:00Z
---

I like: startup founder (Flowr), Forex trader, software developer…
```

The graph is derived from nodes + `links`. The existing pure compiler (`lib/bot/services/brainCompiler.ts`) reads this shape: node → `resolved` (from `ref` or `content`). `compiled` prompt section identical to today.

**Skill — `skills/<name>/SKILL.md`** (Agent Skills standard; identical to Hermes and Claude Code)

```md
---
name: weekly-review
description: Weekly reset of tasks, commitments and stalled work. Use when the user asks for a weekly review or "plan my week".
---

# Weekly review
1. Read tasks/todo + tasks/overdue …
```

Optional sibling dirs: `references/`, `scripts/`, `templates/`, `assets/` (loaded on demand). Optional Claude-compatible fields: `when_to_use`, `allowed-tools`, `argument-hint`, `disable-model-invocation`, `user-invocable`. `/skill-name` in chat = invoke skill. Skills dropped in from Hermes (`~/.hermes/skills/**`) or Claude Code (`~/.claude/skills/**`) work as-is.

**Plugin — `plugins/<name>/plugin.yaml`** (Hermes-style manifest; runtime is **v0.2**, v0.1 ships spec + one example)

```yaml
name: github-sync
version: 0.1.0
description: Commit and push the vault to a GitHub repo; pull remote changes.
author: you
provides:
  connector: true
  hooks: [on_vault_change, on_timer]
main: plugin.mjs
```

```js
// plugin.mjs (shape, v0.2 runtime)
export default {
  tools: [{ name: 'github_status', description: '…', parameters: {}, run: async (args, ctx) => ({}) }],
  hooks: { on_vault_change: async (ctx) => {} },
  connectors: [{ id: 'github', init: async (ctx) => {}, push: async (ctx) => {}, pull: async (ctx) => {} }],
}
```

### 5.5 What lives where inside the app

| Layer | Location | Synced? | Rebuildable? |
|---|---|---|---|
| Content | `notes/ tasks/ chats/ brain/ skills/ plugins/ assets/` | yes (git) | — |
| Settings | `flowr.yaml` | yes | — |
| Keys | `.flowr/.env` | **never** | no (user re-enters) |
| Search index / parse cache | `.flowr/index.sqlite` (FTS5) | no | yes (watcher full scan) |
| UI prefs (tabs, layout, theme) | renderer storage (IndexedDB) | no | yes (defaults) |

---

## 6. What changes — system by system

| System | Before (Flowr beta) | After (Flowr Local MVP) |
|---|---|---|
| **Accounts / auth** | Supabase email+password, beta approval gate, admin role, middleware redirect to `/login` | None. No login. No middleware gates. App opens straight into the vault |
| **Content storage** | Zustand store + localStorage/IndexedDB persist; mirrored to local SQLite via Electron IPC; synced to Supabase Postgres (entities/tasks/spaces) with realtime | Files in the vault are the truth. App keeps an in-memory store for UI; every write goes to disk (debounced); `chokidar` watcher imports external edits; `.flowr/index.sqlite` (FTS5) powers search |
| **Sync** | Supabase realtime + debounced push + merge logic (`lib/sync.ts`, 757 lines) | Git: commit/push/pull on the vault with a `hermes-vault`-style engine (never sync `.flowr/`, deletions propagate, per-file 3-way merge). Optional auto (interval + on change) |
| **AI transport** | UI → `/api/ai/chat` → (desktop proxies to hosted backend) → Supabase auth/tier/credits → `runChain` classifier → chain router (DB-configured model chains) | UI → `/api/ai/chat` (local) → `AgentEngine.stream()` → built-in loop → OpenAI-compatible model client; no classification step, no chains |
| **Model choice** | Admin-defined `router_chains`/`models` tables + provider keys in Supabase `vault` table | `flowr.yaml` `model:` block + keys in `.flowr/.env`. v0.1 providers: **Ollama**, **LM Studio**, **OpenRouter**, **Gemini API** |
| **AI tools** | 8 tools in `lib/bot/tools/`, executed server-side against Supabase (`handlers.ts`, 1167 lines) | Vault tools: `search_content`, `read_content`, `create_content`, `update_content`, `list_tasks`, `create_task`, `update_task`, `brain_context`, `brain_add_node`, `brain_link`, `brain_remove_node`, `web_search`, `web_extract` (+ external MCP tools as `server__tool`) |
| **Memory / Brain** | Supabase tables `brains`, `brain_nodes`, `brain_edges`, `brain_revisions`; UI through API routes; compiler injects into system prompt | `brain/<brain>/*.md` files; links in frontmatter; graph UI reads the index; same pure compiler injects into prompt; agent can add/edit nodes; files visible to any agent |
| **Chats** | `web_interactions`-style DB logs via `logWebInteraction` / `logModelWebMessage`; temp chats ephemeral | `chats/YYYY-MM-DD-<slug>.md` markdown transcripts (append-only); temp chat = not written |
| **Tasks** | `tasks` SQLite table + Supabase; kanban columns hard-coded to status values incl. "overdue" | `tasks/<slug>.md` files with frontmatter; board groups by `status`; overdue is computed |
| **Skills** | None (prompts hard-coded under `Final prompts*`, `lib/bot/prompts`) | `skills/<name>/SKILL.md` — Agent Skills format; index injected into system prompt; `/name` invokes; portable with Hermes/Claude |
| **Plugins** | None | `plugins/<name>/plugin.yaml` spec + example in v0.1; runtime (tools/hooks/connectors) in v0.2 |
| **MCP** | None | Server (`/api/mcp`, bearer token) exposing content + Brain to Claude Code / Hermes / others; client: connect external MCP servers into the Flowr agent |
| **Search** | Supabase queries + in-store filters | SQLite FTS5 over notes/tasks/chats/brain + simple `LIKE` fallback; rebuilt from files |
| **AI personalization** | Global prompt + memories in cloud, advisor mode, thinking mode, classifier tint, status labels | System prompt = identity/behavior core + `AGENTS.md` + Brain section + skills index; model "thinking" is the provider's own reasoning; no advisor pipeline in MVP |
| **Image generation** | Pollinations/Puter providers, upload to Supabase Storage | Out of MVP (later: optional plugin/tool) |
| **Telegram bot + connectors** | Dormant stack (`telegram.ts`, webhook, parity work) | Rebuilt as the first **connector**: in-process, Bot API long polling (no webhook, works behind NAT), allow-listed chats, same agent loop + vault tools; `lib/connectors/` interface so Discord/Slack/email bolt on later — see §10.1 Connectors |
| **Billing / tiers** | `resolveUserTier`, `reserve_credit`/`reconcile_credit`, upsell gates, `usageGuard` | Removed |
| **Admin panel** | `/admin` 15 routes, model config, cost tracking, logs, Telegram, vault mgmt | Removed (settings live in `flowr.yaml`; `flowr.yaml` is the admin panel) |
| **Landing / pricing / roadmap / get-the-app** | In-app routes + hosted site | Removed from the app; README is the front door |
| **Desktop specifics** | Electron forks Next server; packaged app proxies AI to hosted backend when no service key | Electron forks Next server with `FLOWR_LOCAL=1`, `FLOWR_DB_PATH`; **no proxy** — everything local |
| **Dashboard** | Bento widgets reading the store (all backed by store data / some cloud) | Same bento UI, computed from vault data; cloud-dependent widgets removed |
| **Tests / tooling** | Vitest (760 passing, 2 known failing), broken ESLint 9 config | Keep Vitest; fix lint config; new tests for vault repo, parser, sync |

---

## 7. UX / workflow: before vs after

### 7.1 First run

**Before**
1. Download installer → app opens → redirect to `/login`
2. Create account with email + password (Supabase), confirm email
3. Wait for beta approval; if not approved → blocked
4. Post-login: welcome/onboarding → data fetched from Supabase
5. AI only if Pro tier; paste Flowr-managed keys or plan credit errors (429/403)

**After**
1. Install → open → **first-run screen:** "Choose your vault folder" (default `~/Flowr`) → creates the folder structure with `AGENTS.md`, `flowr.yaml`, `.gitignore`, empty dirs
2. "Pick your model": Ollama detected automatically at `127.0.0.1:11434` (list models), or paste an API key / base URL → "Test" → save to `.flowr/.env` + `flowr.yaml`
3. Optional: "Sync with GitHub" → init git repo, add remote, first commit
4. Inside the app. Works offline from here on.

### 7.2 Daily workflows

| I want to… | Before | After |
|---|---|---|
| Write a note | Editor → saved to store → Supabase (+ SQLite mirror) | Editor → saved to `notes/….md`; visible in Finder/Explorer/VS Code immediately |
| Ask the AI something | Chat → classifier → router chain → model; tools write to Supabase | Chat → agent loop → model with vault tools; tools write the same files you could edit yourself |
| Let the AI act on my workspace ("make a task, link it in the brain") | Works, cloud-only; results in DB | Same, but every result is a file (`tasks/x.md`, `brain/main/y.md` with `links:`) |
| Use my notes from Claude Code / Hermes | Not possible without export; Flowr has its own account/DB | `cd ~/Flowr && claude` — Claude reads `AGENTS.md`, notes, tasks, brain as text. Optionally adds Flowr MCP endpoint for search/structured ops. Hermes: point it at the folder or add the MCP server |
| Remember something | Brain UI popup or bot tool → Supabase | Brain node = `brain/main/….md`; can be edited in any editor; graph view redraws on save |
| Sync Mac ↔ PC | Supabase account, realtime; local-only entities excluded | Git: pull/push (buttons or every 10 min); conflicts per-file; exactly how your hermes-config sync behaves. `.flowr/` (keys, index) never syncs |
| Back up / time travel | Supabase; no user-visible history | `git log` — every change is a commit you can diff and revert |
| Change AI model | Admin panel / tiers | `flowr.yaml` → `model:` (or Settings → AI in app, same file) |
| Extend the AI with a procedure | Edit prompts in repo, redeploy | Drop `skills/<name>/SKILL.md` (or copy one from Hermes/Claude skills) — reloads automatically; call with `/name` |
| Extend the app | Code change + redeploy | Planned v0.2: drop `plugins/<name>/plugin.yaml` + `plugin.mjs` |
| Add a tool source | None | `flowr.yaml` → `mcp.servers:` (stdio or http) — its tools become available to the Flowr agent |
| Customise behaviour per folder | None | Add `AGENTS.md` in a subfolder (agent conventions — nearest file wins, same as Hermes/Codex) |
| Uninstall the app | Data locked in cloud + SQLite file | Files remain; any markdown editor can read the vault |

### 7.3 Mental model shift

- **Before:** Flowr is an app with a database; the AI is a feature inside it; the account is the identity.
- **After:** Flowr is a **viewer and agent over a folder**; the folder is the identity; any agent or editor can take part; the AI is one of many possible clients.

### 7.4 UI changes the user sees (v0.1)

- No login / welcome / upgrade / "get the app" screens.
- Sidebar: keeps Dashboard / Tasks / Chat entry points, workspaces tree, **plus one new section: "Vault"** (a file tree for notes/canvases/tasks/chats/brain/skills/plugins, aggregated in the same sidebar tree as today — folders map to the disk folders).
- Chat: same side panel + AI page; shows tool activity as before (tool call → tool result chips), now with a small "file changed on disk" toast when an external editor changes an open note.
- Settings: **Providers** (one page for every key and endpoint — spec below), **Model** (pick provider + model among the configured ones, Test), **Vault** (path, Reveal in file manager, rebuild index), **Connectors** (Telegram bot: token, enable, allowed chat IDs, Test message; more connectors later), **Connections** (MCP server: URL + token + copy snippet; MCP clients: add/remove/toggle), **Sync** (git remote, auto-sync toggle, status/last commit, Push / Pull buttons — Hermes widget style), **Skills** (list installed skills, open folder).
  - **Providers page (decided 2026-12-19):** two groups on one page.
    - *AI models:* Ollama (local URL, "Detect" lists `/api/tags`, no key), LM Studio (local URL `http://127.0.0.1:1234/v1`, "Detect" lists `/v1/models`, no key), OpenRouter (API key + Test), Gemini API (API key + Test).
    - *Web:* Brave Search (API key, free tier), Exa (API key, free tier), Tavily (API key), Firecrawl (API key), SearXNG (instance URL, self-hosted, no key).
    - Every row: masked key field with Save / Replace / Clear, a status dot (not set · set · test ok · test failed), and a **Test** button that makes one cheap real call. Keys are written only to `.flowr/.env`; selection is written to `flowr.yaml` (`model:`, `web:`). The API never returns a key — `GET` gives `{ configured: boolean, last4 }` per key. Missing keys are a normal state (DDGS + local extract still work; Ollama/LM Studio need none).
- Tasks board: unchanged look; columns = `todo / in-progress / today / done`, overdue = computed red marker on due date (task card unchanged).
- Brain: same canvas graph; nodes edit frontmatter fields via the same inspector; edges written into `links:`.
- Top bar: shows vault name + sync state dot (green synced / amber pending / red failed).

---

## 8. What we keep

**UI (keep, adapt I/O only)**
- Design system + dark editorial look (`DESIGN.md`, `supabase/PREFERENCES.md`, icons, typography)
- Note editor (custom block editor — slash menu, tables, checklists; markdown via the single `lib/vault/noteFormat.ts` converter). Kept, feature-frozen for v0.1: fix only what the §17.3 round-trip needs
- Canvas → **forked Excalidraw engine** (MIT, vendored under `vendor/excalidraw/`, Flowr chrome + Flowr theme, our own panels/toolbar) → stored inside the `notes/` tree as `.flowr.json` (decision #19). The old custom canvas code is not carried over (stays in the old repo)
- Kanban/tracker UI (drag between columns, subtasks, tags, priorities, due dates, inspector) → stored as `tasks/*.md`
- Dashboard bento grid (`lib/bento-engine.ts`) and local widgets (clock, timer, calendar, recent files, tasks, shortcuts, goals/routines) → served from vault data
- Tabs + split view, command palette, sidebar entity tree (now backed by folders + frontmatter), DnD
- Brain graph UI (nodes, edges, inspector, multi-brain, prompt compile) → nodes/edges from `brain/**/*.md`
- Chat UI (streaming, attachments, voice recording?, temp chats, message actions) → transcripts from `chats/*.md`
- Settings shell + AI settings tab (repurposed: local model config)

**Code / infra (keep)**
- Electron shell: window, IPC, auto-update, PDF export, SQLite opener (`electron/db.js` becomes index/name cache only)
- Providers layer (`lib/bot/providers/`) — keep only what's needed: Ollama + LM Studio + OpenRouter (OpenAI-compatible) + Gemini adapters, plus DDGS/Brave/SearXNG/Exa/Tavily/Firecrawl web search and the local extractor; delete the rest
- Tool-loop guards (`lib/bot/toolLoopConfig.ts`: hop caps, repeat-failure guard), compaction ideas, `outputGuard` ideas
- Brain pure compiler + Brain types (`services/brainCompiler.ts`, `brainTypes.ts`) — now fed by files
- Markdown/frontmatter — keep `lib/editor`, add `gray-matter`-style frontmatter parser/writer (small custom or `yaml` package)
- Tests (Vitest), docs conventions (`docs/superpowers/{specs,plans}`), CLAUDE.md style rules
- Project structure/stack: Next 16 App Router, React 19, TS strict, Tailwind 4, Zustand, better-sqlite3

---

## 9. What we remove completely

| Removed | What it was |
|---|---|
| Supabase (auth, Postgres, storage, realtime, RLS, RPC) | `src/lib/supabase.ts`, `src/utils/supabase/*`, `lib/sync.ts`, `src/app/api/sync/*`, all `.from('…')` server calls, SQL in `supabase/` |
| Accounts / login / signup / auth callbacks / middleware gates | `src/app/login`, `/auth/callback`, `src/middleware.ts` auth & admin logic, `AuthProvider` Supabase session, `SignOutDialog`, account deletion |
| Beta gating + get-the-app / tier gates | `lib/tier.ts`, `platformGate.ts`, `/get-the-app`, upsell popups |
| Credits / billing / usage limits | `reserve_credit`/`reconcile_credit`, `lib/bot/usageGuard.ts`, `docs/superpowers/specs/2026-07-28*` credit work, `api/usage` |
| Router chains / classifier / pipeline / advisor / thinking-chain | `lib/bot/classifier.ts`, `routerV2.ts`, `chainRouter.ts`, `pipeline.ts`, `advisor.ts`, `thinkChain.ts`, `router-config.ts` DB config, `Final prompts(active)/modes`, `FLOWR AI BOT/@ROUTER VERSIONS`, `router-chains.json`, `pipeline-settings.json` |
| Admin panel | `src/app/admin/*`, `api/admin/*`, `api/ai/config`, `api/ai/user-brain`, user management, model vault |
| Old Telegram stack | `lib/bot/telegram*.ts`, `api/telegram/*`, webhook, parity code (Supabase-account-bound) — not ported; rebuilt as a connector (`lib/connectors/telegram.ts`, Task 6.6) |
| Landing / marketing inside repo app | `/` landing, pricing, roadmap, about pages, `Landing Website/`, `docs/superpowers/specs/2026-05…` website handoffs, design handoff for auth |
| Cloud image generation + generated-image upload | Pollinations/Puter image providers, Supabase Storage upload in chat route, `/api/images` proxy (replaced, if image gen returns: local `assets/` + plugin) |
| Email (Resend), magic links | `api/email`, templates |
| Prompt-cache / tracing / analytics / transcripts-to-fs logging | `analytics.ts`, `tracing.ts`, `promptCache.ts`, `transcript.ts` (transcripts are files now), `api/ai/feedback`, `api/ai/log-duration` |
| Desktop→hosted proxy | The `isDesktopAppProxy` block in `api/ai/chat/route.ts` |
| Router/prompt archives (root clutter) | `FLOWR AI BOT/`, `Final prompts(active)*/`, `bot configs…/`, `PLANS/` (move history to the old repo; don't carry into the public repo) |

---

## 10. New features (MVP)

### 10.1 P0 — the MVP is not the MVP without these

| Feature | Spec (short) |
|---|---|
| **Vault store** | Create/open vault folder; canonical file layout; create/rename/move/delete → files; debounced write queue; id ↔ path map |
| **Watcher + index** | `chokidar` watch (ignore `.flowr/`, `.git/`); parse markdown + frontmatter; upsert into `.flowr/index.sqlite` (FTS5 across notes, tasks, chats, brain); external-edit detection → refresh store; conflicts (dirty file in editor) → last save wins with a toast |
| **Notes as `.md`** | Editor ↔ markdown round-trip; title = frontmatter `title` (+ matcher to filename); folders = sidebar tree; tags; workspace = top-level folder |
| **Tasks as `.md`** | One file per task; board = status grouping; drag = rewrite frontmatter `status`; due/overdue computed; inspector writes frontmatter |
| **Canvas as `.flowr.json` (forked Excalidraw)** | Excalidraw engine vendored at `vendor/excalidraw/` (MIT, pinned upstream commit), their app chrome stripped, toolbar/panels replaced with Flowr UI, palette/type mapped to Flowr tokens; scene saved as `{formatVersion:1, id, title, background, scene:{elements, appState, files}}` in `.flowr.json` inside the notes tree; image files → `assets/canvas/<sha1>.<ext>`; thumbnails not stored; agent read tool `canvas_read` (element summary) |
| **Brain as `.md` + graph** | Nodes = files (`brain/<brain>/<slug>.md`), links = frontmatter; existing compiler → prompt; agent tools `brain_context`, `brain_add_node`, `brain_link` |
| **Chats as `.md`** | Conversation transcript file; resume chat = load file; temp chat = no file |
| **Agent loop** | `AgentEngine` interface; built-in loop; tool registry; OpenAI-compatible streaming client (tool calls); system prompt builder (identity + AGENTS.md + Brain + skills index); hop caps + repeat guard |
| **Web search & extract (free)** | `web_search` + `web_extract` tools in the loop — Hermes's architecture, free defaults: search `ddgs` (DuckDuckGo, no key), extract `local` (built-in fetch → Readability → Markdown, no key, no API); provider chain with failover (optional keys: Brave free 2k/mo, SearXNG self-hosted URL, Exa, Tavily, Firecrawl); deterministic char budget 15,000 — head 75% / tail 25% on line boundaries, full text cached to `.flowr/cache/web/<hash>.md` with the path in the footer; 120 s timeout; 20-min TTL cache, identical in-flight calls coalesced, failures never cached, private/local URLs refused by default; bundled `skills/deep-research/SKILL.md` (plan searches → extract top sources → cite → write a note) |
| **Settings → Providers** | One Settings page for every key/endpoint: AI (Ollama URL, LM Studio URL, OpenRouter key, Gemini API key) + Web (Brave, Exa, Tavily, Firecrawl keys, SearXNG URL) — masked inputs, Save/Replace/Clear, status dot, Test button; keys → `.flowr/.env` only, selection → `flowr.yaml`; GET never returns a key (only `configured` + `last4`). Local providers (Ollama, LM Studio) need no key. See §7.4 |
| **Local model config** | First-run wizard + Settings → Model for the four launch providers: **Ollama** (auto-detect `/api/tags`), **LM Studio** (OpenAI-compatible `http://127.0.0.1:1234/v1`, auto-detect `/v1/models`), **OpenRouter** (`OPENROUTER_API_KEY`), **Gemini API** (`GEMINI_API_KEY`); change model mid-session; "Test" button; honest errors |
| **`AGENTS.md` + `flowr.yaml` + `.gitignore`** | Generated on vault create; `flowr.yaml` is the single settings source |
| **MCP server** | `/api/mcp` (Streamable HTTP, bearer token from `.flowr/.env`); tools = content/brain ops; snippet for Claude Code (`claude mcp add --transport http flowr …`) and Hermes in Settings → Connections |
| **MCP client** | Servers in `flowr.yaml`; tools merged into registry as `server__tool`; stdio + http; failures skipped |
| **Connectors + Telegram (connector #1)** | `src/lib/connectors/`: `Connector { id, label, start(ctx), stop(), status() }`; Telegram runs inside the server process via Bot API **long polling** (no webhook, works behind NAT); token `TELEGRAM_BOT_TOKEN` in `.flowr/.env`; config in `flowr.yaml` `connectors.telegram { enabled, allowed_chat_ids[] }`; inbound message → the same agent loop with vault/brain tools → reply; one transcript per chat in `chats/`; only allow-listed chat IDs can drive tools (empty list → reply with the chat id and refuse); reply longer than 4096 chars split; Settings → Connectors page with Test message; transcript saved like web chat |
| **Skills** | Load `skills/*/SKILL.md` (Agent Skills standard); name+description index in system prompt; full body loaded when the agent invokes it or user types `/name`; skills listed in sidebar Vault tree; "Open skills folder" button |
| **Vault migration** | Import existing `flowr.db` (entities, tasks, brain) → vault files on first run of Local Flowr on his machines |
| **Git sync (connector #1)** | Settings → Sync: init repo, add remote, branch; auto-commit on change (debounce) + interval; pull on start; push/pull buttons; state chip (synced/pending/failed); engine modeled on `hermes_sync.py`: whitelist, never `.flowr/`, deletions propagate, 3-way per-file merge, lock, run log; uses the `git` binary (Electron detects `git`; no bundled libgit2) |
| **No-account boot** | The local repo has no auth/Supabase code at all — deleted in the fork, not flagged |
| **Installers + README + MIT** | Win + macOS; README with hero screenshot; public repo `flowr` |

### 10.2 P1 — ship in v0.1 if cheap; otherwise v0.2

| Feature | Spec (short) |
|---|---|
| **Vault file tree section in sidebar** | The "Vault" section listing notes/canvases/tasks/chats/brain/skills/plugins as folders with "reveal in file manager" |
| **Skill commands** | `/skill-name` autocomplete in chat |
| **Plugin folder spec + example** | `plugins/example-tool/` with `plugin.yaml` + `plugin.mjs`; runtime loads `tools` only (no hooks/connectors yet) |

### 10.3 v0.2+ (explicitly later)

- Plugin runtime: hooks, plugin-provided connectors, UI widgets
- More connectors on the same interface: Discord, Slack, email, Google Drive, WebDAV, Notion export/import, RSS/Readwise clippers
- Browser extension / web clipper
- Embedding/vector semantic search (FTS5 only in v0.1)
- Agent parity leftovers (Hermes-style): scheduled routines/cron, sub-agents/delegation, hooks, browser automation, session_search tool, history compaction, Brain auto-capture (memory growth), approval modes
- Image generation tool, voice input, multi-vault, chat search UI, plugin/skill marketplace
- Hermes/Claude engine adapters (use Hermes/Claude Code as the engine behind Flowr's UI)

---

## 11. Architecture at a glance (after)

```
                    ┌──────────────────────────── VAULT (folder, git repo) ───────────────────────────┐
                    │ AGENTS.md · flowr.yaml · notes/ · canvases/ · tasks/ · chats/ · brain/ · skills/ · plugins/ │
                    │ .flowr/ = .env · index.sqlite (FTS5) · workspace.json · logs/                      │
                    └───────────────▲───────────────────────────────────────────▲──────────────────────┘
                                    │ writes (debounced)                        │ reads/writes by ANY agent
        ┌───────────────────────────┴─────────────┐              ┌──────────────┴──────────────┐
        │ Flowr app (Electron + Next UI)          │              │ Claude Code · Hermes · Codex│
        │ Zustand store (view) ← watcher ← files  │              │ (AGENTS.md + plain files;   │
        │ Settings · Sidebar · Editor · Canvas    │              │  optional MCP endpoint)     │
        │ Kanban · Brain graph · Chat panel       │              └──────────────▲──────────────┘
        └───────────────┬─────────────────────────┘                             │
                        │ POST /api/ai/chat (SSE)                             │ MCP server /api/mcp
                        ▼                                                      │ (bearer token)
        ┌────────────────────────────────────────────┐              ┌───────────┴────────────┐
        │ AgentEngine (interface)                    │◀── MCP ──────▶│ MCP servers (client)   │
        │ └ built-in loop  (lib/agent/loop.ts)       │              └────────────────────────┘
        │    ├ system prompt: identity + AGENTS.md   │
        │    │   + Brain compile + skills index      │
        │    ├ tool registry: vault tools + mcp tools│
        │    └ ModelClient → Ollama / OpenAI-compat  │
        └────────────────────────────────────────────┘
```

---

## 12. Migration of existing data (his machines)

1. Run **Flowr Local**, pick a fresh vault folder.
2. Importer reads the old desktop `flowr.db` (entities/tasks/spaces) + **exported brain**: will need a one-time export script from Supabase (brains, brain_nodes, brain_edges) → `brain/` markdown, since the cloud DB isn't reachable from the local app (plan a `scripts/export-cloud-to-vault.mjs` using Supabase service key once, offline).
3. Mapping: entities (note) → `notes/<path>.md` (markdown from body), canvas → `canvases/<title>.flowr.json`, tasks → `tasks/<slug>.md`, workspaces → top-level folders, brain rows → `brain/<brain>/<slug>.md` (edges → `links:`), setup_notes → dropped.
4. Verify counts (notes/tasks/nodes/edges) and re-run on the MacBook; then the vault goes into git and both machines sync.

---

## 13. Decisions — resolved 2026-12-19

| # | Decision | Answer |
|---|---|---|
| 1 | Git sync | **v0.1** (moved to P0 — it replaces the old sync) |
| 2 | Dashboard | **Keep in v0.1** — the Home bento page (Recent cards, task preview, shortcuts, clock widgets): it already renders from the same store, so it becomes a view over vault data with no new widget work; cloud-only widgets dropped. *(Explained to owner; kept unless vetoed.)* |
| 3 | Web search | **Yes in v0.1** — Hermes technique (`web_search` + `web_extract`), free defaults: DDGS search + local Readability→Markdown extract, optional Brave / SearXNG / Exa / Tavily / Firecrawl keys, Hermes-style budget + cache (see §10.1) |
| 4 | Plugin runtime | v0.1 = spec + folder + example, `tools` only; hooks/connectors v0.2 |
| 5 | Task columns | **3 stored** statuses (`todo`, `in-progress`, `done`) + `completed` bool derived from `done`; **Today** (`due == today`) and **Overdue** (`due < today && status != done`) are computed — this matches the existing `buildColumns()` in `TrackerPage.tsx:24-110` |
| 6 | Brain node format | **Markdown node files** (frontmatter + body; links in frontmatter) |
| 7 | Note↔markdown fidelity | Investigated against the current code — see §17 |
| 8 | `flowr.yaml` editing | Settings UI writes it; hand edits allowed; watcher hot-reloads |
| 9 | Vault default location | **`~/Flowr`** — home folder, avoids the macOS Documents/Desktop permission prompt, Reveal in Finder works |
| 10 | New repo | **`mishattsoy-netizen/flowr`**; old `flowr-app` stays private with tag `restore-point-pre-local` |
| 11 | Codebase strategy | Fork-clean (public repo = local code only, no dual-mode flags) |
| 12 | Backend shape | One writer process (Next server owns vault; renderer via `/api/*`; Electron main = window/updater/PDF) |
| 13 | Schema source | zod in `lib/vault/schemas.ts`; TS types derived |
| 14 | Launch model providers | **Ollama, LM Studio, OpenRouter, Gemini API** |
| 15 | Settings → Providers page | One page for all AI + web keys/endpoints: masked inputs, Test buttons, status dots; keys only in `.flowr/.env`, selection in `flowr.yaml` (spec in §7.4) |
| 16 | Connectors | **Telegram connector ships in v0.1** — in-process, long polling, allow-listed chat IDs, same agent loop; a generic `Connector` interface from day one; plugin-provided connectors later |
| 17 | Note editor | **Keep the custom block editor, feature-freeze for v0.1** — fix only what §17.3 round-trip needs; swapping to TipTap/BlockNote rejected (would rewrite the note format) |
| 18 | Agent parity target | Hermes-like agent: v0.1 = loop, tools, web, Brain, skills, MCP, connector; v0.2+ = cron, sub-agents, hooks, browser, session_search, compaction, auto-capture |
| 19 | Canvas engine | **Fork Excalidraw (choice B, decided 2026-12-19)** — vendor the MIT monorepo packages (`element`, `math`, `common`, `utils`, `excalidraw`) into `vendor/excalidraw/` at a pinned commit; delete their app; replace toolbar/menus/panels with Flowr UI and Flowr theme tokens; scene in our `.flowr.json` envelope; old custom canvas deleted (kept in the old private repo) |

---

## 14. References (checked 2026-12-19)

- Hermes Agent: https://github.com/NousResearch/hermes-agent · docs index https://hermesagent.com/docs/llms.txt · skills https://hermesagent.com/docs/user-guide/features/skills · plugins https://hermesagent.com/docs/user-guide/features/plugins · context files https://hermesagent.com/docs/user-guide/features/context-files · web search & extract https://hermesagent.com/docs/user-guide/features/web-search
- Claude Code skills: https://code.claude.com/docs/en/skills.md
- Claude Code plugin manifest: https://code.claude.com/docs/en/plugins/manifest-reference.md
- Agent Skills standard: https://agentskills.io
- AGENTS.md: https://agents.md
- Obsidian sample plugin manifest: https://github.com/obsidianmd/obsidian-sample-plugin
- Obsidian Bases syntax: https://help.obsidian.md/bases/syntax
- Obsidian Kanban (archived, md-board format): https://github.com/mgmeyers/obsidian-kanban
- Obsidian Git: https://github.com/Vinzent03/obsidian-git
- Own sync reference: `mishattsoy-netizen/hermes-vault` → `sync/hermes_sync.py` (Hermes skill `hermes-agent/references/config-sync-vault.md`)

---

## 15. Quality bar — stability, design, code, repo

These four goals are the acceptance criteria for every slice, not a later cleanup pass.

### 15.1 Reliable and stable

- **One writer process.** The Next server (forked by Electron) owns the vault: files, index, watcher, agent, MCP, git. The renderer only calls `/api/*`. Electron main keeps window, updater and PDF export. No two processes writing SQLite.
- **One write path.** All vault writes go through `lib/vault/writer.ts`: debounced queue, per-path serialization, atomic write (`tmp` file + rename), the watcher ignores the app's own writes, queue flushed on quit.
- **Files are truth, the index is disposable.** Any schema mismatch or corruption → rebuild `.flowr/index.sqlite` from the files automatically; a "Rebuild index" button always exists. Nothing lives only in the index.
- **Versioned formats + safe migrations.** `flowr.yaml` carries `version: 1`; every migration is idempotent and copies the vault config/data it touches to `.flowr/backups/<timestamp>/` first.
- **Honest errors.** Every failure (model unreachable, tool error, write error, sync conflict, MCP server down) surfaces in the UI as a visible state — never a silent no-op and never a fabricated answer. Logs in `.flowr/logs/` (rotated); "Copy diagnostics" button for bug reports.
- **Gates before every release:**
  - `tsc --noEmit` clean, unit + integration tests green (fix the 2 pre-existing failing tests first; delete stale ones instead of keeping them red)
  - a scripted smoke run: create vault → new note/task/brain node → chat with fake model → restart app → everything still there → external file edit picked up; run on Windows **and** macOS
  - manual checklist: offline start, external edit toast, sync push/pull between two machines, MCP connect from Claude Code
- **Performance basics.** Incremental parse (mtime + size), no full re-index on a single save, indexing async, UI never blocks on disk or the agent.

### 15.2 One consistent app feel

- **Design tokens only.** New UI uses the existing tokens and primitives (page header, small icon button, mono pill, switcher, options popup, slider, skeleton loading). No ad-hoc hex values, no new fonts or sizes; if a pattern is missing, it is added to the design docs first.
- **No redesign in v0.1.** Brand, dark editorial style, spacing and typography stay exactly as they are. New surfaces (Vault tree, Connections, Sync, Skills) are built from existing primitives and read like the rest of the sidebar/settings.
- **Every new screen ships in light + dark** with empty, loading and error states picked from existing components.
- **Copy rules.** Short, sentence-case labels (existing wording reused); no marketing tone in-app.
- **PR checklist** (`design/CHECKLIST.md`): tokens, spacing scale, states, both themes, keyboard focus, screenshot attached.

### 15.3 Clean, boring, futureproof code

- **Delete first.** In the fork, remove cloud modules instead of guarding them — no `isLocalMode()` branches in business code. Dead code and unused deps go in a cleanup pass (`knip` once) before new features.
- **Layers, dependency direction only downward:**
  `app (routes/pages)` → `components` → `data (store + selectors)` → `lib/{vault,agent,mcp,sync,geometry,editor}`.
  `lib/*` never imports React or Electron; Electron never imports UI.
- **Target layout:**
  ```
  src/
    app/            thin Next routes + pages
    components/     UI by feature: layout, editor, canvas, tasks, brain, chat, settings, dashboard
    data/           Zustand view store + selectors (no disk access)
    lib/
      vault/        schemas (zod), formats parse/serialize, repo (CRUD), writer, index (sqlite fts5), watch
      agent/        engine.ts, loop.ts, registry.ts, prompt.ts, models/ (openai-compat, ollama)
      mcp/          server.ts, client.ts
      sync/         git.ts (engine modeled on hermes_sync.py)
      geometry/     canvas geometry (existing)
      editor/       markdown converters (existing)
  electron/         main.js, preload.js (window, updater, pdf)
  scripts/          export/import, smoke
  design/           DESIGN.md, components/, CHECKLIST.md
  docs/             ARCHITECTURE.md, vault-format.md, sync.md, mcp.md
  ```
- **One schema source.** `lib/vault/schemas.ts` (zod) defines note/task/brain-node/chat/skill/plugin/`flowr.yaml`; TS types are derived; every read parses (bad frontmatter → surfaced, not crash), every write goes through the serializer.
- **Module rules.** New file ≤ 400 lines, split by concern (the 1,451-line `chainRouter.ts` is the anti-example). Formats and logic are pure functions; side effects live only in `vault/writer.ts`, `vault/watch.ts`, `sync/`, `mcp/`.
- **Dependency policy.** Approved list lives in `docs/ARCHITECTURE.md` (existing UI libs + `yaml`, `zod`, `chokidar`, `better-sqlite3`, `@modelcontextprotocol/sdk`). A new dependency needs a one-line justification; no hosted/paid services.
- **Docs updated in the same commit:** `docs/ARCHITECTURE.md` (map, data flow, "where does new code go"), `docs/vault-format.md` (public contract — other agents depend on it), `AGENTS.md` (contributor rules), `design/`, `CHANGELOG.md`.

### 15.4 Tidy repo (new public repo `flowr`)

Root carries only:

```
README.md  AGENTS.md  CLAUDE.md  LICENSE  CONTRIBUTING.md  CHANGELOG.md
package.json  tsconfig.json  next.config.ts  postcss.config.mjs  vitest.config.ts  build.js
src/  electron/  scripts/  design/  docs/  assets/  .github/  .gitignore  .env.example
```

**Not carried over** (stays in the private `flowr-app` history): agent tooling dirs (`.agents/`, `.claude/`, `.gemini/`, `.opencode/`, `.superpowers/`), prompt/router/archive folders (`FLOWR AI BOT/`, `Final prompts*/`, `bot configs…/`, `PLANS/`, `artifacts/`, `saved-worktree-file/`), old handoff/notes docs (`MAC_HANDOFF*`, `PROJECT_HANDOFF.md`, `UNFINISHED-WORK.md`, archive notes), dev `skills/`, `.vsix` binaries, landing/design handoff folders, `supabase/`.

- **Design docs rehomed:** `supabase/*.md` component notes + `DESIGN.md` + `TYPOGRAPHY.md` → `design/`.
- **CI** (`.github/workflows/`): `ci.yml` — typecheck + vitest on push/PR; `release.yml` — on tag, electron-builder Windows + macOS → GitHub release with installers.
- **Conventions:** conventional commits; every task updates tests + docs; `CHANGELOG.md` in keep-a-changelog format; tagged milestones `v0.1.0-alpha.N` → `v0.1.0`.
- No binaries or build output in git, no secrets, `.env.example` only.

---

## 16. Portfolio framing (GitHub + LinkedIn)

This repo is a portfolio piece. Every release is judged by a visitor who gives it 60 seconds.

### 16.1 README is the landing page

Order: hero line (the one-sentence positioning) → 30–60s demo GIF (agent creates a task + brain node, then Claude Code reads the same vault) → 3–5 screenshots (Brain graph, chat + tool activity, canvas, kanban, vault folder in Explorer/Finder) → "What makes it different" (visible memory graph; files any agent can read; git sync) → Install (Win/macOS) → Build from source → Bring your model (Ollama / OpenAI-compatible) → MCP snippet (`claude mcp add …`) → Vault format in one table → Architecture diagram + link to `docs/ARCHITECTURE.md` → Roadmap → Design (`design/` — shows the design system work) → License.

- Demo assets recorded from a **demo vault with sample content** — never personal notes, emails, real paths, or keys in screenshots.
- README is rewritten once more right before v0.1.0 launch (not left to drift from the plan doc).

### 16.2 Repo metadata and hygiene

- Description + topics: `local-first`, `ai-agent`, `second-brain`, `knowledge-management`, `mcp`, `electron`, `nextjs`, `notes-app`, `obsidian-alternative`, `privacy`
- Social preview image (1280×640, brand dark editorial style, Brain graph)
- Pinned repo on the profile; Releases page carries installers + short notes per tag
- Commit history is part of the showcase: conventional commits from the first commit of `flowr`, small coherent commits, no "wip"/"fix" noise
- `LICENSE` (MIT), `CONTRIBUTING.md`, `CHANGELOG.md` present from day one — visible maturity signals
- The story is visible in `docs/DECISIONS.md` (short decision log): out-competed generic AI-workspace pitch → pivot to local-first + visible memory graph → files-as-truth + MCP. Shows product judgment, not just code.

### 16.3 LinkedIn (only with real shipped artifacts)

- Post at v0.1.0 release: problem ("I built an AI workspace; then Claude shipped the same thing. So I rebuilt it around what Claude can't do") → what it is now (local-first, files any agent reads, memory graph you can edit) → demo GIF + 2–3 screenshots → repo link → 2–3 honest lessons (pivot decision, files-as-truth, MCP as distribution).
- No invented metrics. Only mention users/stars if the number is real at post time.
- Optional follow-up: the "how it's built" post (TS agent loop + MCP both directions, git sync modeled on hermes-vault).

### 16.4 Release slices gain three small tasks

- Screenshots + demo GIF captured from the demo vault (part of the release checklist)
- Repo description, topics, social image, pinned, README launch pass
- `docs/DECISIONS.md` written (5–8 short entries)

---

## 17. Current data model → vault mapping (code investigation, 2026-12-19)

Two read-only investigations of HEAD `a5ba7935`. This section is the contract for the vault serializer and importer — the earlier samples in §5.4 were corrected to match what the code actually does.

### 17.1 Surprises that correct earlier assumptions

| Assumed | What the code actually does |
|---|---|
| TipTap editor | **No TipTap.** `@tiptap/*` dependencies are dead. The note editor is a custom block editor: `src/components/editor/NoteEditor.tsx` + `BlockRenderer.tsx` (one shared contentEditable host per block) |
| Note content is markdown | `Entity.content: EditorBlock[]` — an array of blocks; each block's `content` is **inline HTML** (`<strong>`, `<em>`, `<code>`, `<a>`, mention pills, colors). Tables are `string[][]` of inline HTML cells. Images from uploads are **base64 data URLs** |
| A local file vault exists | **It does not.** Commit `c44ac3c0` "remove legacy vault/file-watcher system — SQLite is the sole local store". `lib/vault.ts` is the Supabase secrets table, unrelated. There is no chokidar, no `.md` writer, no `.flowr` reader in production — the whole vault layer is new |
| Kanban stores 5 statuses | Stored `status` is only `'todo' \| 'in-progress' \| 'done'` (+ `completed` boolean). `today` and `overdue` are already **computed** in `buildColumns()` (`components/tracker/TrackerPage.tsx:24-110`); board drag writes `dueDate`/`status`/`completed` accordingly. Our vault keeps that split |
| Two trees are one | There are two hierarchies: `Space` (sync container, `store.types.ts:24-36`, switched by `SpaceSwitcher`) and the entity tree (`workspace` entity → `folder` → `note`/`canvas`, linked by `parentId`). **Vault collapses them**: one vault = one space (multi-space → multi-vault later); workspaces = top-level folders under `notes/`; canvases live in the same tree as `.flowr.json` files |
| Chats stored locally | Chats live only in Supabase tables (`lib/chat.ts`). Desktop without Supabase keeps only temp chats in memory. Chats-as-md is new |
| `sortOrder` per folder | `Entity.sortOrder` is a global counter; sidebar children sort by `sortOrder ?? 9999`. Vault keeps manual order via a float `position`/`order` frontmatter field, fallback: title A→Z |
| `.flowr` format to design | A serializer already exists but is **dead code**: `lib/canvas/flowrFile.ts` (Excalidraw envelope + `flowr.{formatVersion,entityId,title}`). We adopt its *idea* (versioned JSON) with a simpler shape and keep all block fields (the old one loses arrowhead sizes and `canvasBg*`) |

### 17.2 Object → file mapping

| Vault file | Today's type (source of truth) | Field mapping |
|---|---|---|
| `notes/**/<Title>.md` | `Entity` (`store.types.ts:177-208`) + `Entity.content: EditorBlock[]` (`:107-159`) | frontmatter: `id` (= existing Entity id — brain `ref_id` and `[@Title](flowr:type:id)` mentions depend on it), `title`, `icon`, `tags`, `created`/`updated` (from `lastModified`; add real `created` at first write), `font_family`, `brain_only`; body = blocks → markdown. `spaceId`/`parentId`/`sortOrder`/`syncMode` become folder location + `order` + (dropped: syncMode) |
| `notes/**/<Title>.flowr.json` | canvas `Entity` (background fields on entity) + `AppState.blocks` filtered by `canvasId`, sorted by `zIndex` (`CanvasPage.tsx:199`) | JSON `{formatVersion:1, id, title, background:{color,opacity,pattern,patternOpacity,patternColor}, blocks:[EditorBlock minus canvasId]}` — lossless |
| `tasks/<slug>.md` | `AppTask` (`store.types.ts:224-249`) | frontmatter: `id, title, status, priority, due` (= `dueDate`), `end_date` (`endDate`), `include_time`, `reminder`, `workspace` (name of top folder from `entityId`), `position` (`position`), `tags`→`tag` (single string), `color`, `difficulty`, `created` (`createdAt`), `completed_at`, `updated`. Body: `note` + `description` + subtasks as `- [ ]` checklist + attachments as `[name](assets/…)` links. `completed` bool ⇄ `status: done`. Columns `today`/`overdue` computed |
| `chats/YYYY-MM-DD-<slug>.md` | `ChatConversation` + `ChatMessage` (`lib/chat.ts:3-28`), runtime `AIMessage` (`store.types.ts:296-334`) | frontmatter: `id, title, model, created, updated, workspace` (optional), `favorite`, `archived`. Body: `## User` / `## Flowr` sections; attachments → `[name](assets/…)`; `toolResults`/`citations`/`pipelineSteps` as HTML comments after the turn (`<!-- tool: … -->`, `<!-- citations: … -->`); the old `<!-- ATTACHMENTS_JSON -->` smuggling is dropped (real links now) |
| `brain/<brain>/<slug>.md` | `BrainNodeRow` (`brainTypes.ts:11-37`), client mirror `BrainCanvasNode` (`useBrainData.ts:19-71`), UI writable fields whitelist (`brainStore.ts:458-461`) | frontmatter: `id, type, label, priority, pinned, enabled, position{x,y}, ref` (= `ref_id`), `section_id`, `tag_name`, `tag_color`, `active_from`, `active_until`, `created_by`, `created`, `updated`, `links[]`. Body = `content`. Edge label + `from_side`/`to_side` live on the link entry; edge id derived `<from>__<to>` |
| `skills/<name>/SKILL.md` | new (Agent Skills standard) | unchanged from §5.4 |
| `plugins/<name>/plugin.yaml` | new | unchanged from §5.4 |
| `assets/…` | base64 `mediaUrl` data URLs (notes), `TaskAttachment` (tasks, Supabase Storage URLs), `mediaItems` grids | importer writes each binary to `assets/media/<sha1>.<ext>` and rewrites refs to relative links. New uploads never produce data URLs again |
| `flowr.yaml` | settings today: Supabase `settings` + AI settings tab + localStorage prefs | `model`, `web`, `agent`, `skills`, `mcp`, `sync` (see §5.3); UI prefs stay in `.flowr/workspace.json` |

### 17.3 Note markdown contract (one serializer, one parser)

The old code has **3 markdown→blocks parsers** (`lib/editor/markdownBlocks.ts:177`, `lib/utils/markdownToBlocks.ts:61`, `data/store.helpers.ts:113`), **2 blocks→markdown serializers** (`markdownBlocks.ts:492`, `store.helpers.ts:388`), and a dead frontmatter scaffold (`lib/editor/frontmatter.ts`). Fork-clean replaces all of them with **one pair** in `lib/vault/noteFormat.ts` (`blocksToMarkdown` / `markdownToBlocks`), using `linkedom` DOM parsing for inline HTML instead of the regex `htmlToText`. Fixtures start from the existing tests (`markdownBlocks.test.ts`, `ListBlock.roundtrip.test.ts`, `frontmatter.test.ts`).

| Block | Markdown | Notes |
|---|---|---|
| `text` + `style: title/heading/subheading/body` | `#` / `##` / `###` / plain | `####`–`######` clamp to heading/subheading (existing behaviour). `align`, colors, fontSize: dropped |
| `text` + `style: mono` | fenced code block | language tag optional (`mono:js` not stored today) |
| `quote` | `> ` lines | nested children as indented blocks |
| `divider` | `---` | parser splits frontmatter first, so `---` in the body is always a divider |
| `bulletList` / `numberedList` / `checklist` | `- ` / `1. ` / `- [ ]` / `- [x]` | nesting = 2-space indent via `children`; counters recomputed from depth on render (existing behaviour) |
| `dashedList` | `- ` | type degrades to `bulletList` on re-read (accepted loss) |
| `table` | GFM pipe table (row 0 = header) | cells through inline converter; cell-internal `<br>` → `<br>` kept as raw HTML |
| `image` (single) | `![caption](assets/…)` | `mediaWidth` dropped; grid `mediaItems` → sequential images (grid grouping dropped) |
| `video` | raw HTML `<video src="assets/…" controls></video>` line | stays readable in other editors |
| inline link | `[label](url)` | — |
| link block (`type:'link'`, `linkUrl`) | `[Label](url)` paragraph | block type degrades to inline link (accepted) |
| link pill | `[pill:Label](url)` | existing convention, kept |
| entity mention | `[@Title](flowr:<type>:<id>)` | existing convention, kept — ids are stable (Entity id in frontmatter) |
| inline `<u>`, `<s>`, color spans | dropped | cosmetic only; documented in AGENTS.md |
| block `id` | not written | internal only for notes; canvas JSON keeps ids (arrows bind to them) |

**Stable-ids rule:** note block ids are regenerated on load (`generateId`), entity ids persist in frontmatter, canvas block ids persist in the JSON. Only `Entity.id` is a cross-reference target.

### 17.4 Mapping gaps to handle in the importer

- `Entity.type: 'divider'` (sidebar spacer) and `'tag'` (declared, never produced) do not become files — dividers dropped, `'tag'` removed from the union.
- Empty-string tags exist (`addEmptyTag`) → filter `''`.
- `Entity` has no `createdAt` → importer sets `created = updated = lastModified`; the model gains a `created` field.
- Task `tag` is a single string (not a list) → keep as `tag:` string; filters stay single-tag.
- Attachments currently point at Supabase Storage URLs — importer downloads them into `assets/media/` (one-time, needs network) or keeps the remote URL as a fallback link.
- Chats' rich metadata (`pipelineSteps`, `classification_trace`, `routing_trace`, `model_chain`) belongs to the deleted router pipeline — dropped on export; `citations` and `toolResults` kept as comments.
- `Entity.syncMode` (`cloud-only|local-only|full-sync`), `pairedEntityId`, `spaceId` disappear from the model.
- Brain `section_id` nodes are plain files (`type: section`) — no separate order field beyond `position`.
