# Flowr

**Your second brain as a folder of files** — notes, canvas, tasks and a visible memory graph, open to any AI agent.

> 🚧 **Status: active development — pre-release (v0.1 alpha).**  
> Flowr is not installable yet; there are no public releases. The UI, vault format, APIs and roadmap can still change. Do not store important data in Flowr without a backup yet.

Flowr Local is a local-first desktop workspace: **Electron + Next.js** on the desktop, and **plain Markdown / JSON files** in one folder for everything else. Your notes, canvases, tasks, chats and AI memory live in a normal folder you can open, back up, sync with Git, or hand to another agent such as Claude Code or Hermes. SQLite is only a rebuildable search index; there is no Flowr cloud account.

- What it is and why: [`docs/mvp.md`](docs/mvp.md)
- Vault format contract: [`docs/vault-format.md`](docs/vault-format.md)
- Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Full implementation plan: [`docs/plan-v0.1.md`](docs/plan-v0.1.md)
- Decisions log: [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Note editor plan: [`docs/note-editor-scope.md`](docs/note-editor-scope.md)
- Whiteboard plan: [`docs/whiteboard-scope.md`](docs/whiteboard-scope.md)

---

## Development status

**Current stage:** core foundation is built and usable in development builds; we are polishing the note editor, finishing the remaining v0.1 slices and preparing the first beta. Nothing below is a shipped release yet.

| Area | Status | Notes |
| --- | --- | --- |
| Vault & local storage | ✅ Built | Markdown + YAML frontmatter notes, tasks, chats, brain files; `.flowr.json` canvases; atomic one-writer file layer; watcher; SQLite FTS5 index that rebuilds from disk. |
| Notes | ✅ Phase 1 built, Phase 2 next | Solid-page editor (Tiptap) with Flowr-owned toolbar, slash commands, mentions, tables, math, colors, media, hover-collapsible headings, autosave to raw Markdown and reading mode. AI note tools and further polish are next. |
| Canvas | 🔶 In progress | Excalidraw-based infinite canvas stored in the vault; a fresh whiteboard pass is planned (see `docs/whiteboard-scope.md`). |
| Tasks | ✅ Built | One Markdown file per task, Kanban board and task views, dates/priority/status. |
| Dashboard & navigation | ✅ Built | Bento dashboard, sidebar tree, command palette, search, split view, spaces/workspaces. |
| Brain / memory | ✅ Core built | Visible, editable memory graph stored as vault files, with file indexing and agent context. |
| Chat & agent loop | ✅ Core built | Tool-calling agent loop, model fallbacks/retries, status streaming, run approvals, memory, compaction, web tools, shell tool, attachments/media transcription. |
| Models & media | ✅ Built | Ollama, LM Studio, OpenRouter and Gemini API; per-chat model picker; local Whisper and cloud speech-to-text selection; capability overrides. |
| Extensibility (MCP, skills, plugins) | 🔶 Foundation only | MCP client/server pieces exist (see `docs/mcp.md`); the full MCP + skills + plugins slice is planned for v0.1. |
| Git sync | 📋 Planned | The vault is designed as a Git repo; the sync engine (commit/pull/push, conflict handling) is Slice 7. |
| Packaging & release | 📋 Planned | Beta installers, migration and final polish are Slice 8. |

### Roadmap / plan

The detailed, slice-by-slice plan lives in [`docs/plan-v0.1.md`](docs/plan-v0.1.md). High-level order:

1. **Finish v0.1 core** — note editor Phase 2 polish (edge cases, conflict/error QA, table/file details), remaining reliability checks.
2. **MCP, skills and plugins (Slice 6)** — external tools, portable `SKILL.md` knowledge, vault plugins.
3. **Git sync (Slice 7)** — sync the vault through Git remotes, offline-safe, with conflict handling.
4. **Migration, polish, release (Slice 8)** — beta installers and release checks.
5. **After v0.1** — AI note tools (read/update/batch/create/query/export with node-targeted edits), whiteboard tools on the canvas, interactive blocks, comments/history.
6. **Explicitly not planned for v0.1** — cloud accounts, hosted sync servers, realtime multi-user collaboration or permission roles. Flowr is local-first; sync is via Git.

---

## What makes Flowr different

- **Files are the truth.** Delete the app and the vault is still readable Markdown/JSON. Every feature reads and writes the same plain-file vault.
- **Agent-readable by design.** A vault contains `AGENTS.md`, `SKILL.md` skills, readable task/chat files and an MCP surface, so other agents can work with the same folder.
- **Visible, editable memory.** The Brain is not a hidden prompt — it is a graph of files you can inspect and edit.
- **Bring your own model.** Run local models with Ollama/LM Studio or use your own hosted API keys. No Flowr account, no Flowr server.
- **Git is the sync engine.** No custom cloud backend, no lock-in. The vault is just a folder you can version and back up.

---

## Feature overview

### Notes
- One solid-page rich document per note, stored as `notes/**/*.md`.
- Headings/title/subheading/body/mono, bold, italic, underline, strikethrough, inline code, lists (bullet, numbered, dashed, checklist), quotes, dividers, tables, code blocks, links, images, video, media grids, colors/highlights, alignment, math (`$…$` / `$$…$$`) and `[[` mentions.
- Flowr-owned floating selection toolbar, slash menu, link/mention popovers, table controls, hover-collapsible heading sections, markdown autosave and reading mode.
- Tags, title rename, pin/favorite, duplicate, Markdown/Text/HTML/JSON/PDF export.
- More note-editor details and known Phase 2 gaps: [`docs/note-editor-scope.md`](docs/note-editor-scope.md).
- **Supported note Markdown:** H1–H3 (`#`, `##`, `###`; H4–H6 render as subheadings), paragraphs, **bold**, *italic*, **bold and *italic* together**, ~~strikethrough~~, `inline code`, `<u>underline</u>` / `<s>strike</s>`, Flowr color spans, bullet/numbered/dashed/checklists, blockquotes, dividers, pipe tables (resized column widths persist via a Flowr marker), fenced code blocks (language label kept; editor shows plain monospace — no syntax highlighting), links, images, video, `$…$` / `$$…$$` math, and Flowr links. Not supported: `==highlight==`, subscript/superscript, footnotes, callout markers like `[!NOTE]`, raw HTML / `<details>`, separate H4–H6 styles.

### Chat & agent
- Chat with streaming responses and tool-call steps, per-chat model choice, fallback models and retries.
- Workspace tools for files, search, notes/tasks/chats, canvas and web; safe shell command approvals.
- Attachments: documents (PDF/DOCX/Markdown/etc.), images (with structured image descriptions), audio/video transcription.
- Long-term memory, context compaction and a visible Brain graph.
- Multi-provider settings: Ollama, LM Studio, OpenRouter, Gemini API; local or cloud transcription model selection.

### Workspace
- Kanban/task tracker backed by one Markdown file per task.
- Canvas stored as `.flowr.json` with an Excalidraw-based engine (in active development; whiteboard rewrite planned separately).
- Dashboard, sidebar tree, command palette, global search and split-view tab layout.
- Local settings in `flowr.yaml`; secrets stay in `<vault>/.flowr/.env` and are never synced.

---

## The vault

A vault is a folder — by default `~/Flowr` — that you can open in any editor or with any agent:

```text
~/Flowr/
├─ AGENTS.md                 # instructions for any agent reading the vault
├─ flowr.yaml                # settings (never secrets)
├─ .gitignore                # ignores .flowr/ and OS junk
├─ .flowr/                   # hidden, never synced: .env, index.sqlite, cache, logs
├─ notes/                    # notes, canvases and folders = sidebar tree
├─ tasks/                    # one Markdown file per task
├─ chats/                    # saved chat history
├─ brain/                    # memory / Brain files
├─ memories/                 # long-term memory files
├─ assets/                   # images and media used by notes/canvas
├─ skills/                   # portable SKILL.md skills
└─ plugins/                  # vault plugins
```

The full contract is in [`docs/vault-format.md`](docs/vault-format.md).

---

## Architecture in one minute

```text
Electron main (window, updater, PDF export)
        └─ forks → Next.js server (the ONE writer process)
                       ├─ src/lib/vault   files, parse, index, watcher
                       ├─ src/lib/agent   model loop, tools, web, skills, MCP
                       ├─ src/lib/mcp     MCP server/client
                       └─ src/lib/sync    git sync (planned)
        renderer (React 19 + Zustand) ── HTTP + SSE ──↗
```

- The renderer never touches the filesystem or API keys; it talks to the local Next.js API.
- The vault server is the single writer: atomic writes, file watcher, rebuildable FTS5 index.
- Files are the source of truth; the app is a view over them.
- Full details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Getting started (development only)

Until the beta release, Flowr runs from source.

### Requirements
- Node.js **20+** (tested on Node 24) and npm
- Git
- Optional: Ollama or LM Studio for local models; API keys for OpenRouter/Gemini; Whisper binary for local transcription

### Run the desktop app

```bash
git clone https://github.com/mishattsoy-netizen/flowr.git
cd flowr
npm install

# terminal 1 — local Next.js server (defaults to http://127.0.0.1:3000)
npm run dev

# terminal 2 — Electron desktop window
npm run electron:dev
```

Set `FLOWR_VAULT` if you want a vault other than `~/Flowr` (for example `FLOWR_VAULT=C:\Users\you\Flowr-Test npm run dev` on Windows PowerShell: `$env:FLOWR_VAULT="C:\Users\you\Flowr-Test"; npm run dev`).

### Checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest (1,339 tests at this snapshot)
npm run build       # production build
npm run electron:build   # local installer build (release pipeline not published yet)
```

> ⚠️ **Early-development warning:** `main` is an active work-in-progress branch. Expect rough edges, unfinished features and breaking changes. Keep backups of any vault you test with.

---

## Project layout

```text
electron/               Electron main process, preload, packaging entry
src/app/                Next.js app routes and API routes
src/components/         UI: editor, chat, canvas, brain, dashboard, settings...
src/data/               Zustand store, vault client, vault ↔ store sync
src/lib/vault/          vault files, frontmatter, schemas, repo, watcher, index
src/lib/agent/          model clients, agent loop, tools, memory, prompts
src/lib/note-editor/    Markdown ↔ Tiptap codec, schema, legacy adapter
src/lib/media/          whisper/media transcription and tools
src/lib/mcp/            MCP server/client
src/lib/sync/           git sync (planned/building)
vendor/excalidraw/      vendored Excalidraw packages (MIT, pinned upstream)
docs/                   product specs, architecture, plans, decisions
```

Rules for where code belongs are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Contributing & feedback

Flowr is being built in the open while in early development. Issues, bug reports and design feedback are welcome — open a GitHub issue with what you tried, what happened and what you expected. If you want to contribute code, open an issue first so the approach can be agreed with the project direction and decision log; keep pull requests focused, run the checks above, and follow `docs/DECISIONS.md` and the vault format contract. By submitting a contribution you agree it can be distributed under the project license.

---

## Credits

Designed and built by **Mikhail Tsoy** ([@mishattsoy-netizen](https://github.com/mishattsoy-netizen)).

Built with open-source software including Next.js, React, Electron, Tiptap/ProseMirror, Zustand, better-sqlite3, KaTeX, Shiki, Lucide and others listed in `package.json`. The canvas builds on a vendored fork of **Excalidraw** (MIT) under `vendor/excalidraw/`; its license and upstream commit are recorded in `vendor/excalidraw/`. MCP and skill/plugin conventions are inspired by the Agent Skills / `AGENTS.md` ecosystem and Hermes Agent.

---

## License

**Flowr original code is source-available under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International license (CC BY-NC-SA 4.0).** It is **not** an OSI-approved open-source license.

In plain terms:
- **Credit required** — give appropriate credit to **Mikhail Tsoy / Flowr**, link to the repository and license, and indicate if you changed the code.
- **Non-commercial** — you may view, copy and adapt the code for personal, educational, research or other non-commercial projects; you may not sell it, use it commercially, or offer it as a paid/commercial product or service.
- **Share-alike** — if you distribute or publish an adapted version, it must stay under CC BY-NC-SA 4.0 with the same credit.
- **No endorsement / no warranty** — the software is provided as-is, without warranty.

Want to use Flowr code commercially or under different terms? Contact Mikhail via GitHub to discuss permission or a separate license.

The full controlling terms are in [`LICENSE`](LICENSE); the project attribution notice is in [`NOTICE`](NOTICE). Third-party components (for example Excalidraw under `vendor/excalidraw/`, and npm dependencies) remain under their own licenses; this project license applies to Flowr's original code only.

> License history: Flowr started as an MIT-licensed project; on 2026-12-23 the project license was changed to CC BY-NC-SA 4.0. Some older planning documents under `docs/` still mention MIT as an earlier goal.
