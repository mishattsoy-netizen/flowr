# Changelog

All notable changes to Flowr are documented in this file.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), [SemVer](https://semver.org/).

## [0.1.14-alpha] — 2027-01-01

### Added

- Dev: `scripts/agent-trace.mjs` — reads chat `.md` transcripts and reports replies, wall time, tool calls by name and failures, writes, fresh vs cached tokens, context window, plan progress, leaked tool markup and guard notes (`--json`, `--last N`).

### Changed

- Chat vs Code chrome: Chat replies use the quiet process block with no token counters; Code keeps its step log, fresh-token chips and changed-files strip. Code docks and the Code-only context bar follow `surface === 'code'`; the Settings "Process style" row is gone.

### Fixed

- PDF export / `design_check`: calmer Chromium flags, try every installed browser (override first), 30 s per attempt when several are installed, include the stderr tail on timeout.
- Task ids: `generateTaskId` now takes 32 random bits (Web Crypto when available) instead of a 16-bit time/counter mix, which could collide for ids generated in one burst.
- Tests: vault tree folder assertions match fields (folder entries carry `updated` for recency sorting) and task-id uniqueness is no longer flaky.

## [0.1.0-alpha.1] — 2026-12-27

First pre-beta build. **Flowr is not finished** — expect missing features, bugs and changes between builds.

### Added

- Vault: plain-folder storage (notes, tasks, chats, brain, skills, design, assets, `flowr.yaml`), SQLite search index rebuilt from disk, file watcher, atomic writer, multiple vaults, first-run wizard.
- Notes: solid-page Tiptap editor with toolbar, slash menu, mentions, tables, math, colours, media and reading mode; exports to Markdown, text, HTML, JSON and PDF.
- Whiteboard: own canvas engine — shapes, sticky notes, text, connectors with elbow routing, frames, groups, pages, undo/redo, find, shortcuts, view-only mode.
- Tasks: one Markdown file per task, Kanban board and task views.
- Dashboard, sidebar tree, command palette, split view with a tabbed right pane, interactive pages.
- Agent: tool-calling loop with retries and model failover, context pruning and compression, vault/brain/web/shell tools with approvals, memory reviews, skills runtime with a bundled library, design systems, attachments (PDF, Office, archives), audio/video transcription.
- Providers: Ollama, LM Studio, OpenRouter, Gemini — per-chat model, effort and thinking pickers, capability detection and overrides.
- Settings: General, Appearance, Notifications, Shortcuts, Models, Providers, Personalization, Usage, System, Machines, About.

### Changed

- Project licence back to MIT (it was CC BY-NC-SA 4.0 from 2026-12-23 to 2026-12-27).

### Fixed

- Production build: externalised `@napi-rs/canvas` for Turbopack; removed the stale seed copy in `build.js`.
- CI: updated stale platform-specific tests; the suite is green again.
- macOS packaging: .pkg post-install path is `/Applications/Flowr.app`; the macOS updater uses the `flowr` releases repo and understands pre-release tags.
- Release workflow uploads `latest.yml`, `latest-mac.yml` and blockmaps and flags hyphen tags as pre-releases.

## [0.1.0-alpha.0] — unreleased

### Added

- (in progress) Flowr Local: file-first vault, agent loop over Ollama / LM Studio / OpenRouter / Gemini, free-first web tools, Brain graph on markdown, MCP server + client, skills, plugins, git sync
