# Vault format

Public contract for every file Flowr reads and writes. A vault folder must stay usable without the app — any editor or agent can read and edit it.

> Extracted from `docs/mvp.md` §5 (the vault) and §17 (current data model → vault mapping). Keep both in sync when the format changes.

---

### 5. The vault

#### 5.1 Layout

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
│   ├─ Flowr/                     ← top-level folder (root row / project)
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

#### 5.2 `AGENTS.md` (vault root, generated on vault creation, user-editable)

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
- brain/<brain>/*.md     Memory nodes. Frontmatter: id, type (memory|entity|folder|section), label,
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

#### 5.3 `flowr.yaml` (settings — Hermes `config.yaml` style)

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

#### 5.4 File formats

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
type: memory               # memory | entity | folder | section (legacy: workspace → folder)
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

#### 5.5 What lives where inside the app

| Layer | Location | Synced? | Rebuildable? |
|---|---|---|---|
| Content | `notes/ tasks/ chats/ brain/ skills/ plugins/ assets/` | yes (git) | — |
| Settings | `flowr.yaml` | yes | — |
| Keys | `.flowr/.env` | **never** | no (user re-enters) |
| Search index / parse cache | `.flowr/index.sqlite` (FTS5) | no | yes (watcher full scan) |
| UI prefs (tabs, layout, theme) | renderer storage (IndexedDB) | no | yes (defaults) |

---


---

### 17. Current data model → vault mapping (code investigation, 2026-12-19)

Two read-only investigations of HEAD `a5ba7935`. This section is the contract for the vault serializer and importer — the earlier samples in §5.4 were corrected to match what the code actually does.

#### 17.1 Surprises that correct earlier assumptions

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

#### 17.2 Object → file mapping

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

#### 17.3 Note markdown contract (one serializer, one parser)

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

#### 17.4 Mapping gaps to handle in the importer

- `Entity.type: 'divider'` (sidebar spacer) and `'tag'` (declared, never produced) do not become files — dividers dropped, `'tag'` removed from the union.
- Empty-string tags exist (`addEmptyTag`) → filter `''`.
- `Entity` has no `createdAt` → importer sets `created = updated = lastModified`; the model gains a `created` field.
- Task `tag` is a single string (not a list) → keep as `tag:` string; filters stay single-tag.
- Attachments currently point at Supabase Storage URLs — importer downloads them into `assets/media/` (one-time, needs network) or keeps the remote URL as a fallback link.
- Chats' rich metadata (`pipelineSteps`, `classification_trace`, `routing_trace`, `model_chain`) belongs to the deleted router pipeline — dropped on export; `citations` and `toolResults` kept as comments.
- `Entity.syncMode` (`cloud-only|local-only|full-sync`), `pairedEntityId`, `spaceId` disappear from the model.
- Brain `section_id` nodes are plain files (`type: section`) — no separate order field beyond `position`.
