# Flowr Local — Implementation Plan (v0.1 MVP)

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build Flowr Local v0.1 — an open-source desktop workspace whose content lives as plain files in a vault folder (markdown + JSON), with a visible Brain, a TypeScript agent loop (Ollama / LM Studio / OpenRouter / Gemini), free web search/extract, MCP both ways, skills, and git sync.

**Architecture:** Fork-clean new repo (`flowr`) built from the current codebase minus every cloud/auth/admin module. Files in the vault are the source of truth; one Next server process (forked by Electron) owns the vault (writer, chokidar watcher, SQLite FTS index, agent, MCP, git) and the renderer talks to it only through `/api/*`. The Zustand store becomes an in-memory view hydrated from the vault and kept in sync by watcher events.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Zustand, Electron, better-sqlite3, chokidar, yaml, zod, linkedom, @mozilla/readability, turndown, `@modelcontextprotocol/sdk`, Vitest. Node 24.

**Status:** ✅ done · 🔶 in progress · ⏸ deferred · unmarked = not started.

**Design + contract:** `FLOWR_LOCAL_MVP.md` (§17 is the data-model → vault-file contract). **Supersedes** `docs/superpowers/plans/2026-12-19-flowr-local.md` (dual-mode SQLite plan, abandoned).

---

## Ground rules

- **New repo folder:** `C:\Users\misha\Documents\Dev\flowr` — fresh git history on `main`, public GitHub repo `mishattsoy-netizen/flowr` created in Task 0.8. The old folder `Flowr App Latest` is **read-only source material** from now on (it holds the cloud app + tag `restore-point-pre-local`).
- Docs carried into the new repo: `docs/mvp.md` (= this repo's `FLOWR_LOCAL_MVP.md`), `docs/plan-v0.1.md` (= this plan), `docs/ARCHITECTURE.md`, `docs/vault-format.md`, `docs/sync.md`, `docs/mcp.md`, `docs/DECISIONS.md`.
- **Delete-first.** No `isLocalMode()` guards — cloud code is removed, not disabled.
- **Layers (imports point downward only):** `app → components → data → lib/*`. `lib/*` never imports React or Electron.
- TDD for every pure module: write the failing test, run `npx vitest run <file>`, implement, run again, commit. Commit style: `feat(vault): …`, `test(vault): …`, `chore: …`.
- Gates after every slice: `npx tsc --noEmit` clean · `npx vitest run` green · slice smoke step (manual, written in the task).
- Known-broken things in the inherited tree to resolve in Slice 0: 2 stale failing tests (`connectorGeometry.test.ts`, `SupabaseProvider.bootHydration.test.ts`), ESLint 9 flat-config missing.
- Dependency policy: approved new deps are exactly `yaml`, `zod`, `chokidar`, `linkedom`, `@mozilla/readability`, `turndown`, `@modelcontextprotocol/sdk`. Anything else needs a reason written in `docs/ARCHITECTURE.md`.

## Target layout (after Slice 0)

```
src/
  app/            thin Next routes + pages (app/, api/vault/*, api/ai/chat, api/local/*, api/mcp)
  components/     layout, editor, canvas, tasks, brain, chat, settings, dashboard
  data/           Zustand store + selectors + vaultClient (no fs access)
  lib/
    vault/        schemas.ts frontmatter.ts noteFormat.ts canvasFormat.ts writer.ts index.ts watch.ts repo.ts env.ts
    agent/        engine.ts registry.ts loop.ts prompt.ts guards.ts models/ tools/ web/ skills.ts transcripts.ts
    mcp/          server.ts client.ts
    sync/         git.ts
    geometry/     canvas geometry (existing, kept)
    editor/       existing editor helpers that survive (reattachBlockIds etc.)
  electron/       main.js preload.js (window, updater, pdf, reveal)
vendor/excalidraw/  forked canvas engine (MIT, pinned) — packages/{element,math,common,utils,excalidraw}
scripts/          import-flowr-db.ts export-cloud-brain.mjs smoke.mjs
design/           DESIGN.md TYPOGRAPHY.md CHECKLIST.md components/
docs/             ARCHITECTURE.md vault-format.md sync.md mcp.md DECISIONS.md mvp.md plan-v0.1.md
```

---

## Slice 0 — Fork-clean scaffold ✅ done

### Task 0.1: Create the new repo directory with a curated copy ✅ done

```bash
mkdir -p "C:/Users/misha/Documents/Dev/flowr" && cd "C:/Users/misha/Documents/Dev/flowr"
SRC="C:/Users/misha/Documents/Dev/Flowr App Latest"
cp -r "$SRC/src" "$SRC/electron" "$SRC/package.json" "$SRC/package-lock.json" \
      "$SRC/tsconfig.json" "$SRC/next.config.ts" "$SRC/postcss.config.mjs" \
      "$SRC/vitest.config.ts" "$SRC/build.js" "$SRC/.gitignore" "$SRC/.gitattributes" .
cp "$SRC/DESIGN.md" "$SRC/TYPOGRAPHY.md" "$SRC/FLOWR_LOCAL_MVP.md" .
git init -b main
```

**Verify:** `ls` shows only the copied paths; `git status` is all untracked; nothing from `.env`, `.next`, `node_modules`, `supabase/`, prompt folders was copied. **Commit** `chore: curated fork of flowr-app (cloud modules to be removed)`.

### Task 0.2: Rehome docs, design notes, repo meta ✅ done

**Files:** create `design/` (`DESIGN.md`, `TYPOGRAPHY.md` moved here; `design/components/*.md` ← the component notes currently in old repo `supabase/`: PREFERENCES, action_button, cancel_button, default_action_popup, default_slider, default_small_icon_button, default_switcher, left_sidebar, manifest, mono_pill, navigation_states_colors, options_popup, page_header; new `design/CHECKLIST.md` with the §15.2 PR checklist), `docs/mvp.md` ← `FLOWR_LOCAL_MVP.md` (keep the root file too or move; root copy stays as `SPEC.md`? → keep `docs/mvp.md` only and delete the root copy), `docs/ARCHITECTURE.md` (layout + data-flow diagram from §11 + "where new code goes" table + approved deps), `docs/vault-format.md` (copy §5 + §17 as the public contract), `docs/DECISIONS.md` (entries: 2026-12 outcompeted by Claude → pivot; fork-clean; files-as-truth; Hermes reference; no keyless vendor ring), `docs/sync.md`, `docs/mcp.md` (stubs to fill in Slices 6–7), `README.md` (stub: one-liner + "v0.1 in development"), `AGENTS.md` (contributor rules: run `npx tsc --noEmit` + `npx vitest run` before done; use design tokens; new file ≤ 400 lines; no new deps without updating ARCHITECTURE.md; commit conventions), `CLAUDE.md` (points to AGENTS.md), `CONTRIBUTING.md`, `CHANGELOG.md` (keep-a-changelog, `0.1.0-alpha.0 — unreleased`), `LICENSE` (MIT, Mikhail Tsoy 2026), `.env.example` (comment-only template: explains keys live in `<vault>/.flowr/.env`, lists `OPENROUTER_API_KEY=`, `GEMINI_API_KEY=`, `BRAVE_SEARCH_API_KEY=`, `EXA_API_KEY=`, `TAVILY_API_KEY=`, `FIRECRAWL_API_KEY=`).

**Commit** `docs: repo meta, design system notes, architecture and vault-format docs`.

### Task 0.3: Delete cloud / dead modules ✅ done

**Steps** (delete, don't disable; then fix compile by iterative `npx tsc --noEmit`):

1. Delete routes: `src/app/{login,auth,admin,welcome,get-the-app,account-deleted,settings?}` — keep `settings` (settings UI survives) → delete the rest. (`api/telegram/*` goes too — the old account-bound bot is not ported; the new connector is Task 6.6.) Delete `src/app/api/{admin,account,auth,telegram,usage,gemini,groq,openrouter,search,images,feedback,upload,og-preview,local? (not existing),ai,dev-*}`. `src/app/api/ai/chat/route.ts` is deleted too — rewritten in Slice 5.
2. Delete `src/middleware.ts`, `src/utils/supabase/`, `src/lib/supabase.ts`, `src/lib/sync.ts`, `src/lib/canvasSync.ts`, `src/lib/loadFromSQLite.ts`, `src/lib/legacyImport.ts`, `src/lib/tier.ts`, `src/lib/platformGate.ts`, `src/lib/accountDeletion.ts`, `src/lib/encryption.ts`, `src/lib/vault.ts` (Supabase secrets), `src/lib/chat.ts`, `src/lib/router-config.ts`, `src/lib/urls.ts`, `src/lib/env.ts` (replaced by simple `isDesktop()` only).
3. Delete `src/lib/bot/**` **except** `services/brainCompiler.ts`, `services/brainTypes.ts`, `toolLoopConfig.ts` → move these three to `src/lib/agent/` (`guards.ts` for toolLoopConfig) and fix their imports (they must not import supabase).
4. Delete `src/lib/canvas/flowrFile.ts` (dead), `src/lib/canvasExport.ts` stays, `src/components/admin/**`, `src/components/auth/**`, `src/components/AuthProvider.tsx`, `src/components/SupabaseProvider.tsx`, landing/pricing/roadmap components, upgrade/account modals, `src/lib/editor/frontmatter.ts`, duplicate markdown modules: `src/lib/utils/markdownToBlocks.ts`, and the markdown helpers in `src/data/store.helpers.ts` (they are replaced by `lib/vault/noteFormat.ts` in Slice 1 — until then comment the call sites or stub a local copy; simplest: keep `markdownBlocks.ts` as the single interim converter and delete the other two).
5. Simplify `src/app/app/AppClient.tsx` + `src/app/layout.tsx`: no AuthProvider/SupabaseProvider; render the shell straight from the store (empty until Slice 2).
6. Delete `electron/db.js`; strip `flowrDB` block from `electron/preload.js` and `db:*` handlers from `electron/main.js`.
7. Delete tests whose modules were deleted. Fix or delete the 2 stale failing tests.

**Verify:** `npx tsc --noEmit` → 0 errors; `npx vitest run` → green; `npm run dev` serves `/app` (no login redirect) with an empty-state shell. **Commit** `refactor: remove cloud, auth, billing, admin and router modules`.

### Task 0.4: package.json + deps ✅ done

- `name: "flowr"`, `version: "0.1.0-alpha.0"`, `license: "MIT"`, `description` (one-liner), add scripts `typecheck: "tsc --noEmit"`, `test: "vitest run"`, `lint: "eslint ."`.
- Remove deps of deleted code: `@supabase/*`, `@tiptap/*` (dead), provider SDKs that are no longer imported (run `npx knip --include dependencies --include unused` to get the list; remove what it reports and the build still passes), telegram/email libs, credits-related.
- Add: `yaml`, `zod`, `chokidar`, `linkedom`, `@mozilla/readability`, `turndown`, `@modelcontextprotocol/sdk`.
- `npm install` → `npm run build` (via `node build.js`) passes.

**Verify:** `node -e "require('yaml');require('zod');require('chokidar');require('linkedom');require('turndown');require('@mozilla/readability');require('@modelcontextprotocol/sdk/server/mcp.js')"` works (check actual SDK subpath after install). **Commit** `chore(deps): prune cloud deps, add vault/agent deps`.

### Task 0.5: Electron shell = window, updater, PDF, reveal only ✅ done

**Files:** `electron/main.js`, `electron/preload.js`
- Fork env: `FLOWR_DESKTOP: '1'`, `FLOWR_VAULT: <vault path from userData config>` (store the chosen path in `app.getPath('userData')/flowr.json`; if missing, leave empty → first-run wizard in Slice 2).
- Preload: keep `__FLOWR_DESKTOP__`, `flowrDesktop.{isFullscreen, onFullscreenChange}`, `flowrPdf.exportPdf`, `flowrUpdater.*`; add `flowrDesktop.revealItem(path)` → `ipcMain.handle('shell:reveal', (_, p) => shell.showItemInFolder(p))`; remove `flowrDB`.
- Delete `AppState.flowrDB`-related code in `src/data/store.ts` (the desktop SQLite subscriber block, `pendingModeWrites`, `debouncedPushEntity/Task/Space`, `syncMode` branching) — the store becomes pure in-memory + UI prefs.

**Verify:** `npm run electron:dev` opens the window, devtools clean of IPC errors. **Commit** `refactor(electron): window/updater/pdf/reveal only`.

### Task 0.6: Lint, CI, tests baseline ✅ done

- Add `eslint.config.mjs` (ESLint 9 flat config, next + typescript presets existing in package.json), fix errors that pre-date the fork only where trivial.
- `.github/workflows/ci.yml`: node 24, `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` on push/PR.
- `.github/workflows/release.yml`: on tag `v*`, Windows + macOS `npm run electron:build`, upload artifacts to the GitHub release (uses `softprops/action-gh-release` or `gh release upload`).

**Verify:** `npm run lint`, `npm run typecheck`, `npm test` all pass locally. **Commit** `ci: typecheck, lint and tests on push`.

### Task 0.7: Secret scan + create public repo ✅ done

```bash
grep -rInE "sk-[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{20,}|service_role" --exclude-dir=node_modules --exclude-dir=.next . | head
gh repo create mishattsoy-netizen/flowr --public --source=. --push --description "Your second brain as a folder of files - notes, canvas, tasks and a visible memory graph, open to any AI agent" --license mit
gh repo edit mishattsoy-netizen/flowr --add-topic local-first --add-topic ai-agent --add-topic second-brain --add-topic knowledge-management --add-topic mcp --add-topic electron --add-topic nextjs --add-topic notes-app --add-topic privacy
```

**Verify:** grep returns only docs/plan text (no real keys); `gh repo view mishattsoy-netizen/flowr --json isPrivate` → false; CI green on the first push. **Commit** — (push only).

---

## Slice 1 — Vault core (`src/lib/vault/`) ✅ done

### Task 1.1: `schemas.ts` — zod contracts + path helpers ✅ done

**Files:** create `src/lib/vault/schemas.ts`, test `src/lib/vault/schemas.test.ts`

```ts
import { z } from 'zod'

export const IdPrefix = { note: 'n', canvas: 'c', task: 't', brainNode: 'b', chat: 'k' } as const

export const NoteFrontmatter = z.object({
  id: z.string(), title: z.string(), icon: z.string().optional(),
  tags: z.array(z.string()).default([]), order: z.number().optional(),
  font_family: z.enum(['serif', 'sans']).optional(), brain_only: z.boolean().optional(),
  created: z.string(), updated: z.string(),
}).passthrough()                                   // keep unknown fields

export const TaskFrontmatter = z.object({
  id: z.string(), title: z.string(),
  status: z.enum(['todo', 'in-progress', 'done']).default('todo'),
  priority: z.enum(['low', 'medium', 'high']).nullish(),
  due: z.string().nullish(), end_date: z.string().nullish(), include_time: z.boolean().optional(),
  reminder: z.string().nullish(), workspace: z.string().nullish(),
  position: z.number().nullish(), tag: z.string().nullish(), color: z.string().nullish(),
  difficulty: z.number().nullish(), created: z.string(), completed_at: z.string().nullish(),
  updated: z.string(),
}).passthrough()

export const BrainNodeFrontmatter = z.object({
  id: z.string(), type: z.enum(['memory', 'entity', 'workspace', 'section']),
  label: z.string(), priority: z.number().default(0), pinned: z.boolean().default(false),
  enabled: z.boolean().default(true),
  position: z.object({ x: z.number(), y: z.number() }).nullish(),
  links: z.array(z.object({
    to: z.string(), label: z.string().default(''),
    from_side: z.enum(['top','right','bottom','left']).nullish(),
    to_side: z.enum(['top','right','bottom','left']).nullish(),
  })).default([]),
  ref: z.string().nullish(), section_id: z.string().nullish(),
  tag_name: z.string().nullish(), tag_color: z.string().nullish(),
  active_from: z.string().nullish(), active_until: z.string().nullish(),
  created_by: z.enum(['user', 'bot']).default('user'),
  created: z.string(), updated: z.string(),
}).passthrough()

export const FlowrConfig = z.object({
  version: z.literal(1),
  vault: z.object({ name: z.string().default('Main') }).default({ name: 'Main' }),
  model: z.object({
    provider: z.enum(['ollama', 'lmstudio', 'openrouter', 'gemini']).default('ollama'),
    model: z.string().default(''), temperature: z.number().default(0.7),
  }),
  web: z.object({
    backend: z.string().default('ddgs'), search_backend: z.string().optional(),
    extract_backend: z.string().default('local'), extract_char_limit: z.number().default(15000),
    extract_timeout: z.number().default(120), cache_enabled: z.boolean().default(true),
    cache_ttl_minutes: z.number().default(20), searxng_url: z.string().optional(),
  }).default({}),
  agent: z.object({ max_hops: z.number().default(8), history_messages: z.number().default(30), confirm_writes: z.boolean().default(false) }).default({}),
  skills: z.object({ dirs: z.array(z.string()).default(['skills']) }).default({ dirs: ['skills'] }),
  mcp: z.object({ servers: z.array(z.any()).default([]) }).default({ servers: [] }),
  sync: z.object({ provider: z.string().default('git'), remote: z.string().default('origin'), branch: z.string().default('main'), auto_commit: z.boolean().default(true), interval_min: z.number().default(10) }).default({}),
}).passthrough()

export function slugify(title: string): string          // lower, ascii-ish, dashes, max 60, fallback 'untitled'
export function newId(prefix: string): string           // `${prefix}_${8 hex}` via crypto.randomUUID()
export function vlog(...a: unknown[])                    // date-prefixed logger → console (never logs secrets)
```

**Test:** parse valid/invalid for each schema, `.passthrough()` keeps unknown keys, `slugify('Hello, World! / test')` → `hello-world-test`, ids unique. **Commit** `feat(vault): zod schemas and path helpers`.

### Task 1.2: `frontmatter.ts` ✅ done

**Files:** create `src/lib/vault/frontmatter.ts`, test `src/lib/vault/frontmatter.test.ts`

```ts
export interface ParsedFile<T> { data: T; body: string; raw: string }
export function parseMd<T>(raw: string, schema: z.ZodType<T>): ParsedFile<T>  // splits leading `---\n…\n---\n` ONLY at file start; YAML.parse; schema.parse; throws VaultParseError with reason
export function serializeMd<T>(data: T, body: string): string               // `---\n` + YAML.stringify(data) + `---\n\n` + body.trimEnd() + `\n`
```

Discipline: frontmatter is split **before** block parsing (a body `---` divider is never confused with the fence). Bad frontmatter throws `VaultParseError` (file stays on disk untouched; surfaces in UI/index as `broken`).

**Test:** round-trip with every schema; body starting with `---`; CRLF input; invalid YAML → error carries file path; unknown keys survive round-trip. **Commit** `feat(vault): markdown frontmatter parser/serializer`.

### Task 1.3: `noteFormat.ts` — the single note↔markdown converter ✅ done

**Files:** create `src/lib/vault/noteFormat.ts`, test `src/lib/vault/noteFormat.test.ts` (fixtures copied from old `markdownBlocks.test.ts`, `ListBlock.roundtrip.test.ts`)
**Contract:** §17.3 of `docs/mvp.md` (read it before coding).

```ts
import type { EditorBlock } from '@/data/store.types'
export function blocksToMarkdown(blocks: EditorBlock[]): string
export function markdownToBlocks(md: string): EditorBlock[]
```

Start from old `lib/editor/markdownBlocks.ts` (parser + serializer) and fix it to the contract:
- inline HTML ↔ markdown via `linkedom` DOM (`<strong>`, `<em>`, `<code>`, `<a>`, `<br>` kept; `<u>`, `<s>`, colour spans dropped; `[@Title](flowr:type:id)` and `[pill:Label](url)` kept as anchor markup)
- checklist always `- [ ]` / `- [x]`; nested lists by 2-space indent against `children`
- `#`→title, `##`→heading, `###`→subheading, `####`+→subheading; mono → fenced code; quote → `>`; divider → `---`
- GFM pipe tables from `tableData: string[][]`; images `![caption](assets/x.png)`; video raw `<video src="…" controls></video>` line; link block → `[Label](url)` paragraph
- ids regenerated on parse (`generateId`)
- export `blocksToPlainText(blocks)` (for prompt context and chat tool results) using the same walker.

**Test:** every row of the §17.3 table has a fixture: `markdownToBlocks(blocksToMarkdown(b))` deep-equals `b` for every lossless type (title/heading/sub/mono/quote/divider/bullet/numbered/checklist/table/image/inline-link/mention/pill); lossy types assert the documented degradation (dashedList→bulletList, link block→text link, mediaItems→N images). `blocksToMarkdown` output starts without frontmatter. **Commit** `feat(vault): note markdown converter (blocks <-> md)`.

### Task 1.4: `canvasFormat.ts` ✅ done

**Files:** create `src/lib/vault/canvasFormat.ts`, test `src/lib/vault/canvasFormat.test.ts`

```ts
export interface CanvasFile { formatVersion: 1; id: string; title: string
  background: { color?: string; opacity?: number; pattern?: 'none'|'grid'|'dots'; patternOpacity?: number; patternColor?: string }
  scene: {
    elements: Record<string, unknown>[]           // Excalidraw elements, kept opaque (we own the fork; do not re-validate deeply)
    appState: { viewBackgroundColor?: string; gridSize?: number; currentItemStrokeColor?: string } // small whitelist subset
    files: Record<string, { mimeType: string; assetPath: string }>  // assetPath is relative to vault root: assets/canvas/<sha1>.<ext>
  }
}
export function serializeCanvas(file: CanvasFile): string    // JSON.stringify(file, null, 2)
export function parseCanvas(raw: string): CanvasFile          // zod on the envelope; formatVersion !== 1 → VaultParseError
```

Note: fixed before the engine was chosen — now aligned with decision #19 (forked Excalidraw scene, no custom `EditorBlock` canvas blocks, no base64 in JSON: image files live under `assets/canvas/`).
**Test:** envelope round-trip with elements+appState subset+files; `files` missing → `{}`; bad JSON/wrong version → error; unknown keys inside elements survive untouched. **Commit** `feat(vault): canvas .flowr.json format`.

### Task 1.5: `writer.ts` — one write path ✅ done

**Files:** create `src/lib/vault/writer.ts`, test `src/lib/vault/writer.test.ts` (tmp dirs via `fs.mkdtemp`)

```ts
export interface VaultWriter {
  write(relPath: string, content: string): Promise<void>   // queued per path, debounce 150ms default
  remove(relPath: string): Promise<void>
  flush(): Promise<void>
  wasWrittenByApp(relPath: string, withinMs?: number): boolean
  close(): Promise<void>
}
export function createVaultWriter(vaultDir: string, opts?: { debounceMs?: number }): VaultWriter
```

Rules: serialize per path; atomic write (`<file>.tmp-<rand>` then `rename`); coalesce same-path pending writes; `wasWrittenByApp` map (relPath → epoch ms) so the watcher ignores self-echo; `flush()` before quit (exposed via a `/api/vault/flush` call from Electron `before-quit`); all errors reject the promise and the caller surfaces them.

**Test:** 5 quick writes → one final content on disk; concurrent paths both land; `wasWrittenByApp` true within window; `flush()` waits; unwritable dir rejects. **Commit** `feat(vault): atomic queued vault writer`.

### Task 1.6: `index.ts` — disposable SQLite FTS5 index ✅ done

**Files:** create `src/lib/vault/index.ts`, test `src/lib/vault/index.test.ts`

- DB at `<vault>/.flowr/index.sqlite`; pragmas WAL + busy_timeout 5000.
- Tables: `meta(key, value)` (schema_version, vault_id), `docs(id TEXT PK, path TEXT UNIQUE, kind TEXT, title TEXT, body TEXT, tags TEXT, updated INTEGER, size INTEGER, mtime INTEGER, broken INTEGER DEFAULT 0)`, `docs_fts USING fts5(title, body, tags, content='docs', content_rowid='rowid')` + triggers, `entities_tree(path PK, parent TEXT)` derived from `docs.path`.
- API: `openIndex(vaultDir)`, `upsertDoc(doc)`, `removeDoc(id)`, `search(q, limit=20)` → `{id, path, kind, title, snippet}` (FTS5 MATCH with quoted terms; fallback LIKE on 0-char/short queries), `listDocs(kind?)`, `rebuildFromVault(vaultDir)` (walk disk, parse every file, upsert; used when schema_version differs or `--rebuild`), `getMeta/setMeta`.

**Test:** upsert/search/remove on `:memory:`-style tmp DB; rebuild from a 3-file fixture vault; broken file recorded with `broken=1` and not crashing the rebuild; search ranks title hits. **Commit** `feat(vault): SQLite FTS5 index over vault files`.

### Task 1.7: `watch.ts` — chokidar watcher + typed events ✅ done

**Files:** create `src/lib/vault/watch.ts`, test `src/lib/vault/watch.test.ts`

```ts
export type VaultEvent =
  | { type: 'file_changed'; path: string; id: string | null; kind: FileKind }   // add/change after parse+index
  | { type: 'file_removed'; path: string; id: string | null }
  | { type: 'file_broken'; path: string; error: string }
export function createVaultWatcher(deps: { vaultDir: string; writer: VaultWriter; index: VaultIndex; onEvent: (e: VaultEvent) => void }): { close(): Promise<void> }
```

- Watch `notes/ tasks/ chats/ brain/ skills/ plugins/ assets/ flowr.yaml`; ignore `.flowr/`, `.git/`, `node_modules/`, dotfiles, `*.tmp-*`.
- `awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 30 }`; skip events where `writer.wasWrittenByApp(path)`; parse → validate → index → emit; parse failure → `file_broken` (never throw).
- Config changes (`flowr.yaml`) emit `file_changed` with `kind: 'config'` (hot reload).

**Test:** real tmp dir + writer: write via writer → no echo event; write via `fs.writeFile` → event after debounce, index updated; delete → `file_removed`; invalid frontmatter → `file_broken`. **Commit** `feat(vault): watcher with self-write suppression`.

### Task 1.8: `repo.ts` — the vault repository (CRUD + initVault) ✅ done

**Files:** create `src/lib/vault/repo.ts`, test `src/lib/vault/repo.test.ts`

- `initVault(dir)`: mkdir `notes tasks chats brain/main skills plugins assets .flowr/{cache/web,logs,backups}`; write `AGENTS.md` (§5.2 text), `flowr.yaml` (FlowrConfig defaults), `.gitignore` (`.flowr/\n.DS_Store\nThumbs.db`), `brain/main` empty; idempotent (never overwrites existing files).
- `createRepo(vaultDir)` returns typed functions (each writes through `VaultWriter` → watcher → index):
  - notes/canvases: `listTree()` (folders+files from index/tree), `getEntity(id)`, `createNote({title, parentPath, blocks, ...})`, `createCanvas({title, parentPath})`, `updateNote(id, {title?, blocks?, tags?, icon?})`, `updateCanvas(id, {title?, blocks?, background?})`, `moveEntity(id, parentPath)`, `deleteEntity(id)` (file or folder), `renameEntity(id, newTitle)` (filename follows slug of title, id stays in frontmatter)
  - tasks: `listTasks()`, `createTask(input)`, `updateTask(id, patch)` (status/done ⇄ completed), `deleteTask(id)`
  - brain: `listBrains()` (folder names under `brain/`), `getBrainGraph(brain)`, `addBrainNode`, `updateBrainNode` (syncs `links` → edges), `removeBrainNode` (removes node + dangling links), `linkNodes`, `unlinkNodes`
  - chats: `listChats()`, `createChat`, `appendTurn(chatId, {role, content, toolLog?})`, `renameChat`, `deleteChat`
  - config: `getConfig()`, `updateConfig(patch)` (deep merge → `flowr.yaml`), `getEnvKeys()` (read `.flowr/.env`, returns names only), `setEnvKey(name, value)`, `clearEnvKey(name)` — see Task 2.1 for `.env` file handling
  - `rebuildIndex()`

**Test:** tmp vault end-to-end — initVault idempotent; create note → `notes/<ws>/<Title>.md` exists with valid frontmatter and body; rename keeps `id`; move changes path; task lifecycle done ⇄ completed; brain node + link → graph; chat append; delete removes file; watcher/index updated (async wait helper). **Commit** `feat(vault): vault repository and initVault`.

---

## Slice 2 — Vault service in the app + Providers settings ✅ done (UI-only parts wired in Slice 5/6)

### Task 2.1: `env.ts` — `.flowr/.env` handling ✅ done

**Files:** create `src/lib/vault/env.ts`, test `src/lib/vault/env.test.ts`

```ts
export function parseEnvFile(raw: string): Record<string, string>
export function setEnvKey(vaultDir: string, name: string, value: string): void   // preserves order/comments; creates file 0600
export function clearEnvKey(vaultDir: string, name: string): void
export function readEnv(vaultDir: string): Record<string, string>               // never logged
export function maskKey(v: string): { last4: string }
export const KNOWN_KEY_NAMES = ['OPENROUTER_API_KEY','GEMINI_API_KEY','BRAVE_SEARCH_API_KEY','EXA_API_KEY','TAVILY_API_KEY','FIRECRAWL_API_KEY','MCP_TOKEN'] as const
```

**Test:** set/clear/round-trip; comments and order preserved; file mode 0600 (POSIX); values with `=` and quotes; API layer (Task 2.5) never returns raw values. **Commit** `feat(vault): .flowr/.env key store`.

### Task 2.2: Vault service singleton + `/api/vault/*` routes ✅ done

**Files:** create `src/lib/vault/service.ts` (lazy singleton: resolves vault dir from `process.env.FLOWR_VAULT` or config, wires writer+index+watcher+repo, exposes `getVault()`), `src/app/api/vault/route.ts` (GET bootstrap: `{ vault: {path, name, exists}, config, tree, tasks, brains, chats, skills, plugins }`; POST `{ action: 'init', path }` → `initVault` + save path via Electron IPC when desktop), plus routes: `api/vault/notes/route.ts`, `api/vault/notes/[id]/route.ts`, `api/vault/canvases/[id]/route.ts`, `api/vault/tasks/route.ts`, `api/vault/tasks/[id]/route.ts`, `api/vault/brain/route.ts` (GET graph, POST node ops), `api/vault/chats/route.ts`, `api/vault/chats/[id]/route.ts`, `api/vault/events/route.ts` (SSE stream from watcher), `api/vault/rebuild/route.ts`. Tests: route handlers called directly with `Request` (no HTTP server needed) on a tmp vault.

**Verify:** `curl localhost:3000/api/vault` returns the bootstrap JSON for a dev vault (`FLOWR_VAULT=~/Dev/vault-dev npm run dev`). **Commit** `feat(vault): service and API routes`.

### Task 2.3: App hydration — store talks to the vault ✅ done

**Files:** modify `src/data/store.ts` (persistence layer only — do not touch UI actions' logic), create `src/data/vaultClient.ts` (typed fetch wrappers + SSE subscribe), modify `src/app/app/AppClient.tsx`.
- Boot: `/api/vault` → map files to store shapes: `tree` → `entities` (folders, notes, canvases; `workspace` type for top-level folders; `content: EditorBlock[]` parsed), `tasks` → `tasks`, `brains` → `brainCanvasStateByBrain` seed. No `spaces` (single implicit space; components reading `spaces` get one static `{id:'vault', name:'Vault'}` — grep and simplify).
- Store mutations that persisted before now call `vaultClient`: `updateEntityContent` (debounced 1 s → `PATCH note`), `addEntity`/`createNote`/`createCanvas`/`renameEntity`/`moveEntity`/`deleteEntity`, task actions, canvas block actions (canvas page persists whole block list — Task 3.3), prefs stay in zustand persist (IndexedDB) only for UI state (tabs, sidebar, theme) — no content in localStorage.
- SSE `file_changed`/`file_removed` → refresh that entity in store; `file_broken` → toast.
- Delete `zustand persist` `partialize` for entities/tasks/blocks (content no longer in IndexedDB) and the old migration code for content.

**Test:** unit tests for the mappers (`tree → entities`, `task → AppTask`, `blocks → entity.content`); manual: run app on tmp vault fixture, open note, edit → file changes on disk. **Commit** `feat(data): hydrate store from vault and persist through vault API`.

### Task 2.4: First-run wizard ✅ done

**Files:** create `src/app/first-run/page.tsx` (or modal in `AppClient` when `vault.exists === false`), `src/components/onboarding/FirstRunWizard.tsx`.
Steps: (1) choose folder — text field prefilled `~/Flowr` + "Browse" (Electron `dialog.showOpenDialog` via IPC `flowrDesktop.pickFolder`), calls `POST /api/vault {action:'init', path}`; (2) Providers quick step — "Detect Ollama" (shows models) / "Detect LM Studio" / or paste OpenRouter/Gemini key → saved (reuses Task 2.5 API); "Skip — I'll do it later"; (3) done → `/app`. Local-only defaults; no account language.

**Verify:** fresh `FLOWR_VAULT` unset + no config → wizard appears; pick folder → structure created (list `~/Flowr`), app opens. **Commit** `feat(onboarding): first-run vault + provider wizard`.

### Task 2.5: Settings → Providers page (API + UI) ✅ done

**Files:** create `src/app/api/local/config/route.ts` (GET: `{ vaultPath, model, web, keys: Record<KnownKey,{configured:boolean,last4:string|null}>, local: { ollama: {url, reachable, models?}, lmstudio: {url, reachable, models?} } }`; PUT: patch `{ model?, web? }` → `updateConfig`; POST: `{ setKeys?: Record<string,string>, clearKeys?: string[] }` → env store; never echoes values), `src/app/api/local/test/route.ts` (POST `{ target: 'ollama'|'lmstudio'|'openrouter'|'gemini'|'brave'|'exa'|'tavily'|'firecrawl'|'searxng' }` → one cheapest real call, `{ ok, detail?, latencyMs }`); UI `src/components/settings/ProvidersPage.tsx` (replaces the old AI settings tab) built from existing primitives (mono pills for status, small icon buttons, switcher, options popup).
Layout: two sections — **AI models** rows: Ollama (URL, Detect button, model list, no key), LM Studio (URL, Detect, no key), OpenRouter (masked key field, Save/Replace/Clear, Test), Gemini API (same). **Web** rows: Brave Search, Exa, Tavily, Firecrawl (masked key + Test each), SearXNG (URL + Test). Each row shows status dot: gray not set · green test ok · amber set-not-tested · red test failed. Copy uses sentence-case; no marketing text.

**Test:** route unit tests (GET never contains a full key; POST set then file contains it; clear removes; test route returns `ok:false` with message when upstream fails — mock fetch). **Verify:** in the app paste a fake key → saved to `.flowr/.env`; Test shows a red dot with a readable error. **Commit** `feat(settings): Providers page for AI and web keys`.

### Task 2.6: Settings → Model page ✅ done

**Files:** `src/components/settings/ModelPage.tsx`, `src/app/api/local/detect/route.ts` (GET `?provider=ollama|lms…` → model list from Ollama `/api/tags` or LM Studio `/v1/models`; OpenRouter `/api/v1/models` public list optional). Pick provider → pick model (or free-text when offline) → PUT `/api/local/config { model: { provider, model, temperature } }`. Test button = Task 2.5 test route for the model provider.

**Verify:** choose Ollama model → chat-worthy config stored in `flowr.yaml`. **Commit** `feat(settings): model selection page`.

### Task 2.7: Settings → Vault page ✅ done

**Files:** `src/components/settings/VaultPage.tsx` — shows vault path, "Reveal in file manager" (`flowrDesktop.revealItem`), "Rebuild index" → `POST /api/vault/rebuild`, index stats (docs count, broken count, last rebuild). **Commit** `feat(settings): vault page`.

---

## Slice 3 — UI on files (notes, canvas, tasks, dashboard) 🔶 done except 3.3 (deferred)

### Task 3.1: Sidebar from the vault ✅ done

**Files:** `src/components/layout/Sidebar.tsx`, `TreeItem.tsx`, `src/data/store.ts` selectors.
- Workspaces = top-level folders of `notes/`; folders/notes/canvases render from store entities (same components). Order = `order` frontmatter (float) else title; drag-drop reorder rewrites `order`/`parentId` via vault API (folders = paths).
- New **Vault** section (collapsible, below workspaces): entries `Tasks`, `Chats`, `Brain`, `Skills`, `Plugins` each opening its page/folder; context menu "Reveal in file manager" on every tree item; hide `SpaceSwitcher` (single vault; keep component file unused or delete).
- Remove `divider` entity support; grep for `SpaceSwitcher`, `spaceId` UI usages and simplify.

**Verify:** sidebar matches `notes/` on disk; renaming a file externally renames the sidebar row after watcher; drag a note into a folder → file moves on disk. **Commit** `feat(sidebar): vault-backed tree with Vault section`.

### Task 3.2: Editor ↔ files ✅ done

**Files:** `src/components/editor/NoteEditor.tsx` (use `blocksToMarkdown/markdownToBlocks` via API payloads — the store already receives `EditorBlock[]` from the parse layer), `src/app/api/vault/notes/[id]/route.ts`.
- Save path: debounce (existing) → `updateEntityContent` → `PATCH /api/vault/notes/:id { blocks }` → server serializes `blocksToMarkdown` → writer → md file.
- External edit: SSE `file_changed` for the open note → if editor not dirty, re-seed blocks; if dirty, toast "File changed on disk — Reload / Keep mine".
- Remove block-id instability issues: editor keys stay client-side; on reload ids regenerate.

**Verify:** type in a note → `.md` file updates within ~1.5 s with correct markdown; edit the md in VS Code → editor shows the change (or the toast when dirty). **Commit** `feat(editor): persist notes as markdown files`.

### Task 3.3: Canvas = whiteboard (tldraw-style chrome) on Flowr's own engine ↔ `.flowr.json` 🔶 S1–S7 done (2026-12-26/27), S8 (AI) next — full spec in `docs/whiteboard-scope.md`

**Engine decision (2026-12-26): Option B — own engine.** Decision #19 (fork Excalidraw) is dead and the tldraw SDK is rejected (not MIT: production needs a licence key, hobby/trial keep the watermark, usage telemetry). We rebuild the existing custom canvas on tldraw's *architecture* — one store, shape records, transactions, per-shape history marks, bindings as records, tools as state machines — keeping Flowr's own `.flowr.json` canvas format (v2, pages in the scene). The capability matrix (status of every tool/behaviour, Excalidraw + tldraw as references) is **`docs/whiteboard-scope.md` §4** — that file is the checklist; this entry only tracks slices.

**Slices** (each: tsc clean, tests, manual verify, one commit):

- **S1 — engine core + format v2 ✅ done** (tests: `src/lib/canvas/engine/*.test.ts`, `canvasFormat.test.ts`, `vaultSync.hydrateCanvas.test.ts`; live-checked on `Flowr-Test/notes/qa-canvas-v1.flowr.json`: legacy v1 loads, shapes render, create/delete/undo, file rewritten as v2 with `pages` + `bindings` records). Follow-ups kept for S2/S7: viewport → `camera` persistence, page ops in history, page-switcher UI.
- **S1 — engine core + format v2.** `src/lib/canvas/engine/` (records, store, transactions, history marks, selection, camera, bindings, pages in the model) + `adapter.ts` CanvasFile v2 ⇄ store (+ one-time v1 migration). Port `CanvasPage` reads/writes to the store. Delete `src/lib/canvas/flowrFile.ts` (Excalidraw element mapper) and the `state.blocks` canvas slice (`AppState.blocks`, `addCanvasBlock`/`updateCanvasBlock`/`removeCanvasBlocks`, canvas sync guards). `src/lib/geometry/*` stays shared with Brain Map — do not change its exports.
- **S2 — chrome v2 ✅ done** (`CanvasToolbar` single bottom pill with shape-picker grid + pen-preset popover + zoom/undo/redo + Ask AI→chat; `CanvasContextBar` portal style bar above selection: fill/stroke swatches, weight, text size menu + custom, lock, duplicate, z-order, style toggle, delete; `canvasChrome.tsx` ChromeButton/AnchoredPopover/ScreenLayer; save dot from engine `savedRevision`; aria-labels; CanvasBottomBar + dead Share removed). Tests: `CanvasChrome.smoke.test.tsx`, `engine.store.test.ts` save-state case, `vaultSync.hydrateCanvas.test.ts` flush→saved; live-checked on the QA canvas. Follow-ups: shape-type dropdown + full geo grid (S3), focus-ring audit.
- **S3 — shape set ✅ done** (`geoShapes.ts`: 19 geo kinds + `geoPathData`/`geoOverlayPaths`/`GEO_DEFAULT_SIZE`; `GeoIcon`; `CanvasShapeLayer` draws all kinds; 5-col shape picker; sticky notes = `shapeKind 'sticky'` + bound label → note tool (N) click-create + immediate typing, wraps + auto-grows height, fill swatches, clone handle, Tab/Shift+Tab new note beside; click-to-create for every geo tool; context-bar shape-type button switches kind keeping size/label/bindings; canvas flush retries transient PATCH failures). Open follow-ups: note palette row, drag-copy clone handle, adjacent-note snapping, block arrows ×4, hand-drawn roughness, live resize preview for new kinds.
- **S4 — connectors v2 ⚠️ mostly done.** ✅ Arrow tool click-click (2 clicks) or drag-release commits a 2-point arrow (line keeps Click-and-Flow multi-point); ✅ elbow routes honour interior waypoints (computeElbowPoints/computeElbowWithStubs) + ghost midpoint bend handle on straight/curved/elbow 2-point arrows (`visibleWaypointIndices` shows all points); ✅ flowchart keyboard (Ctrl+Arrow adds 160×100 node + side-pinned elbow arrow; Alt+Arrow hops to connected node; combo swallowed vs browser history). Left for a later pass: snap-kind record (center/edge/edge-point/none), binding arrows to lines/free points.
- **S5 — text v2 ✅ done.** Text tool drag creates a fixed-width text box; side handles + W / Alt+W toggle auto ↔ fixed width; `fontFamily` sans/serif/mono (text + labels, font-aware measuring/wrapping); bound-label vertical align top/middle/bottom; Ctrl+K link popover + Link style field + rendered anchor; empty-text-on-blur verified. Open: draw/hand font families, inline links inside rich text, labels not yet across all container kinds.
- **S6 — editing UX ⚠️ mostly done.** ✅ Select-all (Ctrl+A); ✅ zoom to fit all/selection (Shift+1/Shift+2); ✅ grid snap (Ctrl+', 20-unit fallback in move+resize); ✅ tool lock (Q + pill tile); ✅ internal clipboard Ctrl+C/X/V (labels + frame children collected, bindings/parents/groups remapped, module-level for cross-canvas paste) + engine `pasteBlocks`; ✅ plain-text paste fallback, image paste event, file drop (image/test files, dataURL); ✅ locked blocks pointer-events none (not hit-testable, unlock via Layers). Open: nested & focused groups (still single level / no focus layer), gap snapping, Shift+3 zoom, copy/paste styles — and the paste/drop paths still need a pass with a real OS clipboard/drag.
- **S7 — pages & navigation ⚠️ mostly done.** ✅ Page switcher chip + menu (switch, inline rename, duplicate, delete, add, shape counts); ✅ page ops undoable (pages snapshots in history — verified delete→undo→redo); ✅ move shapes between pages (cut → switch → paste, verified live); ✅ find in canvas (Ctrl+F bar, labels included, cycles + centres); ✅ shortcuts sheet (?); ✅ background right-click menu; ✅ view-only mode (overlay + keyboard guard + Esc, non-persisted); ✅ canvas command-palette actions (`/canvas`, `/zoom`, `/find`… verified in palette). Open: minimap (deferred per scope), read-only canvas entity (view-only is session state only), export/group/align palette commands.
- **S8 — AI ✅ done (2026-12-27).** 10 design-page agent tools (`src/lib/agent/tools/canvas.ts` + `src/lib/canvas/agentOps.ts`): list/read/create, add_shapes (batch), update_shape, delete_shapes (approval), connect_shapes (bindings), arrange_shapes, edit_design_pages, export_design_page (SVG renderer + PNG/PDF via local Chromium); Ask AI pill sends the board as view context; `design-pages` skill + prompt rule; vaultSync dirty guard + notice.

**Verify (whole task):** every row of `docs/whiteboard-scope.md` §4 the slices claim is ✅; v1 canvas files load unchanged; Brain graph still renders; `grep -rn "flowrFile" src` empty. **Commits** per slice, e.g. `feat(canvas): engine core + .flowr.json v2 adapter`.
### Task 3.4: Tasks ↔ `tasks/*.md` ✅ done

**Files:** `src/components/tracker/TrackerPage.tsx` (+ `TaskCard`, `TaskInspectorPanel`), `src/app/api/vault/tasks/*`.
- Keep `buildColumns()` exactly (todo / inProgress / today / overdue / completed) mapped to frontmatter: `todo`, `in-progress`, `done` + `due`.
- `addTask` → POST creates `tasks/<slug>.md`; edits → PATCH (title/status/priority/due/end_date/note/description/tag/position/workspace/subtasks checklist/attachments links); drag between columns → same writer calls as today's `updateTask`; `completed` ⇄ `status: done`.
- Workspace filter uses the top-level folder name in `workspace:`; task `position` float preserved.

**Verify:** create task in UI → `tasks/<slug>.md` with frontmatter; drag to Done → `status: done`; edit the md due date externally → card moves to Today/Overdue. **Commit** `feat(tasks): persist tasks as markdown files`.

### Task 3.5: Dashboard on vault ✅ done

**Files:** `src/components/dashboard/**`.
- Keep bento layout; widgets read from store (already). Remove widgets that depended on deleted cloud features (grep for `/api/usage`, `tier`, `logWebInteraction`); Recent cards read entities; Tasks widget uses `buildColumns`.

**Verify:** dashboard renders on a seeded vault fixture; no network calls on load (devtools Network shows none besides `/api/vault` + events). **Commit** `feat(dashboard): vault-backed dashboard, drop cloud widgets`.

### Task 3.6: Slice smoke ✅ done

Manual script run on a fresh vault: create note with a table + checklist + image (upload → `assets/media/<sha1>.png`, md link `assets/…`) → file appears; reload app → identical; edit md externally → app updates; create canvas, task; both files valid. **Commit** `test: slice 3 smoke checklist in docs/RELEASE.md`.

---

## Slice 4 — Brain on files 🔶 done except 4.4 (brain agent tools land with Slice 5)

### Task 4.1: Brain compile from repo ✅ done

**Files:** `src/lib/vault/brain.ts`, test `src/lib/vault/brain.test.ts`; keep `src/lib/agent/brainTypes.ts` + `brainCompiler.ts` (from the fork; verify no supabase imports).
- `loadCompileNodes(repo, brain)` → resolve `ref`/`entity`/`workspace` nodes to entity title+markdown (from note blocks via `blocksToPlainText`), broken refs → `resolved: null`.
- `buildBrainPromptSection(brain)`: compile → markdown section string (same output shape as today's `promptBuilder` brain part); empty brain → `''`.

**Test:** fixture repo: note + entity node + workspace node + broken node + section node → output contains titles, no broken ref crash, `budget` dropped markers. **Commit** `feat(brain): compile brain graph for prompts from files`.

### Task 4.2: Brain API (nodes, edges, positions, brains) ✅ done

**Files:** `src/app/api/vault/brain/route.ts` (GET `?brain=` → `{ brains: [{id,title,isDefault}], nodes, edges, compiledPreview, budget }`; POST actions: `add_node`, `update_node` (position/tag/label/priority/pinned/enabled/ref/active_*), `remove_node`, `connect`, `disconnect`, `update_edge` (label/sides), `create_brain`, `rename_brain`, `delete_brain`), tests on tmp vault.
- Edge model: derived from node `links` (id `<from>__<to>`); `connect` adds a link to the `from` node; `disconnect` removes it; `update_edge` rewrites the link's label/sides.
- Node position updates are debounced client-side, one PATCH each.

**Commit** `feat(brain): API over brain markdown files`.

### Task 4.3: Brain UI wired to the vault API ✅ done

**Files:** `src/components/brain/canvas/BrainCanvasPage.tsx`, `useBrainData.ts` (replace `/api/ai/user-brain` calls with `/api/vault/brain`; same action names to minimise diff), `BrainDetailsPanel.tsx`. Multi-brain list = folders under `brain/`; default = `main`. Keep the drag/positions/budgets behaviour.

**Verify:** add node, drag it (position persisted in frontmatter `position`), link two nodes (appears in both files' `links`), restart app → graph identical; editing a brain md in an editor updates the graph after watcher event. **Commit** `feat(brain-ui): vault-backed graph`.

### Task 4.4: Brain agent tools (registered in Slice 5) ✅ done

**Files:** `src/lib/agent/tools/brain.ts` — `brain_context`, `brain_add_node`, `brain_update_node`, `brain_link`, `brain_remove_node` over `repo` + `brain.ts`; tests with tmp vault.

**Commit** `feat(agent): brain tool implementations`.

---

## Slice 5 — Agent loop, chat on files, web tools ✅ done (5.1–5.11)

### Task 5.1: `engine.ts` — the interface ✅ done

**Files:** `src/lib/agent/engine.ts`

```ts
export interface AgentTurn { prompt: string; images?: { mime: string; data: Buffer }[]; history?: { role: 'user' | 'assistant'; content: string }[]; chatId?: string; signal?: AbortSignal }
export type AgentEvent =
  | { type: 'status'; label: string } | { type: 'text'; delta: string }
  | { type: 'tool_call'; name: string; args: unknown } | { type: 'tool_result'; name: string; ok: boolean; summary: string }
  | { type: 'done'; text: string; steps: number } | { type: 'error'; message: string }
export interface AgentEngine { stream(turn: AgentTurn): AsyncIterable<AgentEvent> }
```

**Commit** `feat(agent): AgentEngine interface`.

### Task 5.2: `registry.ts` ✅ done

**Files:** `src/lib/agent/registry.ts`, test — `ToolDef { name; description; parameters; execute(args, ctx) }`, `ToolRegistry.register`, `registerPrefixed(prefix, tools)`, name regex `^[a-zA-Z0-9_-]{1,64}$`, `list()`, `get()`. **Commit** `feat(agent): tool registry`.

### Task 5.3: Model clients (4 providers) ✅ done

**Files:** `src/lib/agent/models/types.ts`, `openaiCompat.ts` (LM Studio + OpenRouter), `ollama.ts`, `gemini.ts`, `index.ts` (factory by config), tests with mocked `fetch`.

```ts
export interface ChatMessage { role: 'system'|'user'|'assistant'|'tool'; content: string; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]; tool_call_id?: string }
export interface ToolSchema { name: string; description: string; parameters: Record<string, unknown> }
export interface ModelClient {
  label: string
  chat(req: { messages: ChatMessage[]; tools?: ToolSchema[]; signal?: AbortSignal; onDelta?: (t: string) => void })
    : Promise<{ text: string; toolCalls: { id: string; name: string; arguments: string }[] }>
}
```

- `openaiCompat({ baseUrl, apiKey, model, temperature })`: POST `${baseUrl}/chat/completions`, `stream: true`, parse SSE, accumulate `delta.content` + `delta.tool_calls` by index. Defaults: LM Studio `http://127.0.0.1:1234/v1` (no key), OpenRouter `https://openrouter.ai/api/v1` + `OPENROUTER_API_KEY` (+ `HTTP-Referer`/`X-Title` headers optional).
- `ollama({ baseUrl = http://127.0.0.1:11434, model })`: `/api/chat` stream, `tools` array in Ollama's OpenAI-like shape; map `message.tool_calls`.
- `gemini({ apiKey, model })`: `@google/generative-ai` or REST `generateContent` streaming; map functionCall/functionResponse parts; system prompt as `systemInstruction`.
- `createModelClient(cfg, env)` picks; timeouts 120s; errors: `ModelError { provider, message, status? }` with human-readable text.

**Test:** each client parses a scripted SSE/JSON chunk sequence into `{ text, toolCalls }`; onDelta called in order; HTTP error → `ModelError`. **Commit** `feat(agent): model clients for ollama, lm studio, openrouter, gemini`.

### Task 5.4: `loop.ts` — the built-in agent loop ✅ done

**Files:** `src/lib/agent/loop.ts`, `context.ts`, tests; `guards.ts` extended; full design in `docs/agent-loop.md`.
- `createBuiltinEngine({ model, tools, systemPrompt, maxHops = 50, autoCompressAt = 0.9, contextWindow })`; events per design (`status`, `text`, `tool_call`, `tool_result`, `usage`, `compressed`, `done`, `error`).
- Parallel-safe reads (cap 4, order preserved), per-tool timeout, 20k result cap with spill to `.flowr/cache/tool-results/`, unknown-tool / bad-JSON / truncated-args / exception / timeout → error string results.
- Guards lite: repeat-failed short-circuit, same tool failing 4× → warning, 8× → halt, identical successful call 3× → stub; `maxHops` default 50 → forced no-tools final call.
- `context.ts`: `estimateTokens`, `pruneMessages(messages, limit)` (dedupe → old results to stubs → shorten old args → drop oldest rounds; never system/user/latest round); compression step before each call: ≥ `autoCompressAt` (default 0.90) → summarise all but the last 2 rounds in-loop (current prompt re-added to the tail), emit `compressed`, continue the turn; then prune down to `pruneAt` (70%) if still large; hard trim as last resort.
- Retry policy: 2 retries on 408/425/429/5xx/network/empty stream, 1s/3s abort-aware backoff, `Retry-After` ≤ 10s; non-retryable → `error`. Abort → `done {aborted}` with every pending call given a cancelled result.

**Test:** scripted fake model covering the 13 loop cases + context prune + auto-compress trigger at 0.90 + compression failure fallback (`docs/agent-loop.md` §8). **Commit** `feat(agent): built-in tool-calling loop`.

### Task 5.5: `prompt.ts` — the system prompt ✅ done

**Files:** `src/lib/agent/prompt.ts`, test. Contents (in order): core identity/behaviour (a trimmed, rewritten version of the old Flowr system prompt from `Final prompts(active1)/` — short, no router/thinking/advisor talk), `[CURRENT CONTEXT]` date/time, vault `AGENTS.md` (capped 20k chars, same idea as Hermes), Brain section via `buildBrainPromptSection('main')`, skills index (name — description per skill, from `lib/agent/skills.ts`), tool-usage rules. **Test:** contains date, brain text, skill lines; respects caps. **Commit** `feat(agent): system prompt builder`.

### Task 5.6: Vault tools ✅ done

**Files:** `src/lib/agent/tools/content.ts`, `tasks.ts`, `brain.ts` (4.4), `index.ts` (`registerBuiltinTools(registry)`), tests with tmp vault: `list_content`, `search_content`, `read_content`, `create_content`, `update_content`, `list_tasks`, `create_task`, `update_task` — thin wrappers over `repo` + `repo.search`. **Commit** `feat(agent): vault tools`.

### Task 5.7: Web tools (`web_search` + `web_extract`) — Hermes architecture, free defaults ✅ done

**Files:** `src/lib/agent/web/types.ts`, `search.ts`, `extract.ts`, `truncate.ts`, `cache.ts`, `index.ts` (`createWebTools(cfg, env)` → `ToolDef[]`), tests with mocked `fetch`.

- `search.ts` providers: `ddgs` (default; POST `https://html.duckduckgo.com/html/` with `q=`, parse result anchors/classes into `{title,url,snippet}`; fall back to `https://lite.duckduckgo.com/lite/` if markup changes), `searxng` (`${url}/search?q=…&format=json`), `brave` (`api.search.brave.com/res/v1/web/search`, `X-Subscription-Token`), `exa` (`api.exa.ai/search`), `tavily` (`api.tavily.com/search`), `firecrawl` (`api.firecrawl.dev/v1/search`). Chain: configured search backend → other providers whose key exists → DDGS. Each provider timeout 20s; retry once on 429/5xx then next in chain; result `{ results: [{title,url,snippet}], provider }`.
- `extract.ts`: `local` = `fetch(url, {redirect:'follow', headers:{'user-agent': 'Flowr/0.1'}})` (30s) → `linkedom` parse → `@mozilla/readability` → `turndown` → markdown (drop images optionally? no, keep links) ; JS-empty result (< 200 chars) → flagged error "page needs a renderer" ; optional `firecrawl` (`/v1/scrape`, `formats:['markdown']`) / `tavily` (`/extract`) keys; SSRF guard: refuse localhost, 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, `*.local`, `::1`, file://, unless `security.allow_private_urls`.
- `truncate.ts` (port of Hermes's rule): budget from config (default 15000): ≤ budget → whole; > → 75% head + 25% tail cut on line boundaries + footer naming the cache file and "read more with web_extract(page=…)" ; full text never > 2 MB.
- `cache.ts`: search cache in-memory (normalized query+provider), extract cache on disk `.flowr/cache/web/<sha1(url)>.md` + meta JSON, TTL `cache_ttl_minutes`; coalesce identical in-flight calls; never cache failures or private URLs; `cache_enabled=false` disables.
- Tools: `web_search {query, limit?}` → numbered results; `web_extract {url | urls[], char_limit?}` → markdown + footer; results report which provider served them.

**Test:** DDGS fixture HTML → parsed results; provider chain failover on 503; truncation boundaries (exact budget, boundary cut, footer text); cache hit/expiry/coalesce; SSRF refusals; readability fixture page → markdown contains article text, drops nav. **Commit** `feat(agent): web_search and web_extract (free-first, Hermes-style budget + cache)`.

### Task 5.8: Chat transcripts as `.md` + chat API ✅ done

**Files:** `src/lib/agent/transcripts.ts` (uses `repo` chat fns), `src/app/api/ai/chat/route.ts` (local SSE), tests.
- Transcript write: on final answer, `appendTurn(chatId, {role:'user', content, images?})` + `appendTurn(chatId, {role:'assistant', content, toolLog})`; tool log as `<!-- tool: name {args} → ok|error -->` comments under the assistant section; chat file created lazily on first saved message (`chats/YYYY-MM-DD-<slug>.md`); temp chat → no file.
- Route: POST `{ prompt, chatId?, history?, images?, isTempChat? }` → resolve config+keys → build model client → registry (vault tools + web tools + brain tools + MCP tools) → engine stream → SSE frames compatible with the existing AIAssistant consumer (`{status}`, `{content: delta}` streaming, final `{content:'', final: text, model, toolResults}`, `[DONE]`); errors → `{error}` frame + HTTP 200 (stream already started) or 4xx before start; `abort` via request signal.
- Chat list/history from `chats/*.md` via vault API + SSE refresh.
- **Compression (persistent)**: chat md frontmatter gets `summary:` + `summary_covers:`; history builder returns summary + messages after the covered prefix, original messages stay in the file below `<!-- flowr:summary-end -->`. `POST /api/ai/chat/compress { chatId }` summarises all but the last 2 rounds (same model, no tools), validates non-empty & smaller, writes the summary, returns `{ tokensBefore, tokensAfter, summary }`. Auto-compression from the loop persists its summary on `done`. Temp chats compress in memory only.

**Test:** route with fake engine (injected via a `?fake=1` test seam or module mock) → SSE frames; transcript file content matches format; temp chat creates nothing; error path emits `{error}`; `/compress` round-trip (summary in frontmatter, originals kept, history = summary + tail); summary rejected when not smaller; auto-compress persist. **Commit** `feat(chat): agent-loop chat route and markdown transcripts`.

### Task 5.9: Chat UI adaptation ✅ done

**Files:** `src/components/assistant/AIAssistant.tsx`, `src/components/chat/ChatPage.tsx`, `src/data/store.ts` chat slice.
- Conversations list = chats from `/api/vault/chats`; open → messages parsed from the md; sending → POST `/api/ai/chat`; tool chips rendered from `tool_call`/`tool_result` frames (existing components); remove Supabase chat helpers (`lib/chat.ts` deleted) and `<!-- ATTACHMENTS_JSON -->` logic; attachments: uploads saved to `assets/` (API `POST /api/vault/assets` → returns relative link) and passed to the model as images/files.
- Message model trimmed: drop `pipelineSteps/classification_trace/routing_trace`; keep `model`, `citations`, `toolResults`.
- **`/compress` command** in the chat input (alias `/compact`): calls `/api/ai/chat/compress`, covered messages collapse into a chip `Conversation compressed · 18.2k → 4.1k tokens` (expandable to read the summary), input clears, errors shown inline.
- **`ContextMeter`** rounded bar above the composer (spec in `docs/agent-loop.md` §7b): 6px pill track 96px wide, fill = used ÷ context window, colours bone-50 <70% · amber 70–89% · red ≥90%, updates from `usage` events (estimate "≈" before the first call), hover popover with numbers + breakdown + **Compress now** + link to the setting; `role="meter"`.
- Settings → Models: **Auto-compress at** slider (70–95%, default 90%) + context-window field per model, written to `flowr.yaml` (`agent.auto_compress_at`).

- **Tool chips (Hermes-style, live):** from the typed frames — each `tool_call` renders a compact chip inside the assistant message (tool icon + name + short args preview, spinner while running); the matching `tool_result` settles it to ✓ ok or a red error mark with the error text on hover; clicking a chip expands full args + result preview; consecutive read-only calls group as "N reads"; a `Thinking…` status chip shows status frames. Process stays visible after the answer (collapsible). Default look: compact.
- *(Composer popup / model picker / reasoning comes in 5.9b — the existing Regular/Max popup stays untouched for this step.)*
- **Reality check:** the legacy chat store slice is Supabase-era (`isSupabaseEnabled` guards) and the old chat surface is wired to it; 5.9 builds a clean vault-backed chat store + chat view instead of reviving that slice.

**Verify (real, the acceptance of the whole slice):** with Ollama running, in the app: "create a task to review my trading notes tomorrow" → reply reports the task → `tasks/review-trading-notes.md` exists; "what's in my brain?" → lists nodes; "search the web for the best free local LLM runners and save a note" → tool calls visible, note created with sources; transcript md written; type `/compress` → summary written to the chat file and history stays small; set the slider to 70% and fill the context → bar turns amber then auto-compress fires and drops it. **Commit** `feat(chat-ui): vault-backed chats and tool activity`.

### Task 5.9b: Composer 2.0 — Claude-style single pill, Hermes model picker, Thinking/Effort, Settings → Chat

**Design (agreed 2026-12):** one pill on the composer's right, `Model · Effort` (e.g. "qwen3.5-9b · High"); the old Regular/Max + Thinking + Advisor popup goes away (Advisor and response styles are not carried over). `ContextMeter` sits left of the pill.

- **Popover (Claude-style):** current model row (name + one-line description, ✓) · divider · **Effort →** row (value on the right) opening a side flyout: one-line explanation ("Higher effort means more thorough responses, but takes longer…"), level list with "Recommended" on the model's default, current ✓, usage/price hint only when the provider reports pricing · divider · **More models →** row swapping the panel to the **model picker** · footer note = provider hint (e.g. "OpenRouter · deepseek/deepseek-v4.1-flash" / "Local · Ollama — free").
- **Thinking switch:** a row above Effort in the popover, shown only when the model supports reasoning. Effort levels hidden for models without a reasoning control (never fake levels).
- **Model picker (Hermes layout):** search field + provider filter, groups Favorites / OpenRouter / Local / Gemini (Ollama + LM Studio under Local), rows = name + context/price when the provider gives it + effort tag (LOW/MED/HIGH) when known + ✓ current; footer: Refresh models · Add custom model… · Edit models….
- **`+` popup (Claude-style):** Upload · Attach from vault (note / canvas / workspace…) · Add from GitHub (shown, disabled "not wired yet"). The tools button next to `+` stays for now.
- **Backend (real, not cosmetic):** reasoning streamed separately — OpenRouter `reasoning` deltas, Ollama `thinking`, Gemini thought parts → new SSE `{type:'thinking', delta}` frames → collapsible **Thinking** block above the answer. Effort sent per provider with exact parameter names verified against provider docs before coding (OpenRouter `reasoning.effort`; Gemini thinking config; Ollama `think`; LM Studio only when the model is known to take it). `ModelRequest` gains `effort`/`thinking` + `onReasoning`; `ModelResponse` gains `reasoning`.
- **Capabilities:** which levels a model offers comes from provider metadata (OpenRouter `/models` → supported parameters, pricing, context) plus a small built-in table for local/Gemini models; unknown → hide the control. Defaults per model in `flowr.yaml` (`model.thinking`, `model.effort`), per-chat override in localStorage (same pattern as agent presets).
- **Settings → AI → Chat page:** Show thinking (on/off) · Tool display **Compact / Extended** · Process after answer **Show / Collapse / Hide** — stored in `flowr.yaml` `ui.chat` (syncs Mac↔PC through git). Drives the 5.9 tool chips.
- **Test:** thinking frames from each provider client (mocked fetch); effort parameter mapping per provider; capability gating (unknown model → no effort UI); popover state machine (main → effort flyout → picker); picker search/filter/favourites; `+` menu items incl. disabled GitHub; settings round-trip in `flowr.yaml`; chips honour Compact/Extended + Show/Collapse/Hide.
- **Commit** `feat(chat): composer pill, model picker, thinking and effort controls`

### Task 5.10: Agent presets — Light / Default / Max (`src/lib/agent/presets.ts`) ✅ done

**Files:** `src/lib/agent/presets.ts` + `presets.test.ts`; `flowr.yaml` → `agent: { preset: 'default', overrides: {...}, auto_compress_at }`; settings + per-chat override per `docs/agent-loop.md` §11.
- One `AgentPresetConfig` read by the loop and the registry (hop budget, workers, timeouts, caps, prune/compress thresholds, retries, failover mode, jsonRepair, reasoningReplay, guardrail level, capability booleans: web, shell, mcp, skills, plugins, routines, delegation). Presets = bundles + `overrides` merge; unknown preset → default.
- Registry builder takes the preset: capability off → tool not registered. **Light** = vault + brain + tasks + web + skills (no shell, plugins, MCP, routines, delegation). **Default** = Light + shell (ask/allowlist) + MCP + `/compress`. **Max** = everything wired so far.
- `request_capability { capability }` built-in tool in every preset: on a preset without that capability → returns the switch hint and the chat renders a **switch card** ("…needs Default or Max") with one-click **Switch this chat to Default / Max** buttons; on a preset that has it → "already available".
- Settings → Models: three preset tiles (Light — "Everyday vault and web work with skills. No shell, plugins or MCP."; Default — "Balanced — tools, web and shell with approvals."; Max — "Full power: unlimited steps, plugins, routines, subagents."), overrides mark "Customised". Chat model-pill popover gets an `Agent` row (per-chat override, localStorage). Light chats show a subtle "Light agent" pill.
- **Test:** Light registers web + skills but no shell/MCP/plugins tools; Default registers shell + web + MCP; Max gets workers 8 / hops 0 / full guardrails; `request_capability` hint on Light, "already available" on Default; switch card sets the per-chat override; overrides merge; failover 'off' never switches model; settings round-trip.

**Commit** `feat(agent): Light / Default / Max presets`.

### Task 5.11: Bundle the deep-research skill ✅ done

**Files:** `src/lib/vault/seed/skills/deep-research/SKILL.md` (Agent Skills frontmatter: name `deep-research`, description for when to use; body: plan 3–5 queries → parallel searches → pick 3–5 sources → extract → cross-check → write `notes/<workspace>/<Title>.md` with a Sources list → cite in the reply), copied into the vault by `initVault`. **Commit** `feat(vault): bundle deep-research skill`.

---

## Slice 5b — Shell tool: `run_command` (Hermes parity 2a — right after Slice 5) ✅ done

> Scope + safety model: `docs/hermes-parity.md` §2a. Needs the Slice 5 registry + loop.

### Task 5b.1: Approval policy (`src/lib/agent/shell/policy.ts`) ✅ done

**Files:** `src/lib/agent/shell/policy.ts`, test `policy.test.ts`; config in `flowr.yaml` → `shell: { mode: 'ask' | 'allowlist' | 'auto', allow: string[], deny: string[], timeout_s: number }` (defaults: `ask`, empty lists, 60).
- `classifyCommand(command, policy)` → `{ decision: 'allow' | 'ask' | 'deny', reason, prefix? }`: `deny` prefixes always win (e.g. `rm -rf /`, `format`, `shutdown`, `curl … | sh`, `git push --force`), then `auto` → allow, then `allowlist` → first program token in `allow` → allow else ask; `ask` → ask. Prefix = first two tokens (e.g. `git status`).
- Pure function, no I/O; tests for each branch + traversal/`workdir` guard (`resolveWorkdir(vaultDir, workdir)` must stay inside the vault).

**Commit** `feat(agent): shell command approval policy`.

### Task 5b.2: `run_command` tool (`src/lib/agent/tools/shell.ts`) ✅ done

**Files:** `src/lib/agent/tools/shell.ts`, test with tmp dir. Tool `run_command { command, workdir?, timeout_s? }` → `{ exit_code, stdout, stderr, truncated }`.
- `spawn` through the OS shell (`cmd /c` on Windows, `/bin/sh -c` elsewhere), `cwd` = vault root or validated `workdir`, env stripped of `KNOWN_KEY_NAMES`; merged output capped (head 8 KB + tail 4 KB + `truncated: true`); timeout kill (default policy `timeout_s`, max 600); no stdin (closed immediately).
- Approval hook: `execute(args, ctx)` receives `ctx.requestApproval(command, prefix)` → resolves `'allow_once' | 'allow_always' | 'deny'`; in `ask`/`allowlist` modes, `deny` returns `{ error: 'User denied: …' }` text for the model (no throw). `allow_always` writes the prefix into `flowr.yaml` `shell.allow`.
- Audit log append to `.flowr/logs/shell.log` (JSON lines: time, command, cwd, exit, decision). Tests: exit codes, stderr capture, timeout kill, truncation, denied command, workdir escape rejected.

**Commit** `feat(agent): run_command tool`.

### Task 5b.3: Approval bridge in chat + Telegram ✅ done

**Files:** `src/lib/agent/loop.ts` (emit `{ type: 'approval_request', id, command, prefix }` and await a resolver), `src/app/api/ai/chat/route.ts` (SSE event + `POST /api/ai/chat/approval { id, decision }`), chat UI approval card (Run once · Always allow `<prefix>` · Deny), Telegram inline keyboard when the turn comes from a connector.
- Abort/close → pending approval resolves `deny`. Two pending approvals in one turn run sequentially (no parallel prompts).

**Verify:** with LM Studio/Ollama: "list the files in the vault" → approval card → Run once → `run_command` output in the tool chip → model answers. "Always allow `git status`" → second `git status` runs without a card → `flowr.yaml` contains the prefix.

**Commit** `feat(agent): approval bridge for run_command`.

### Task 5b.4: Settings → System → Shell ✅ done

**Files:** `src/components/settings/SystemPage.tsx` — Shell section: mode segmented (Ask first · Allowlist · Auto with warning), allow list + deny list editors (chips add/remove), timeout field, "Open shell log" hint; writes `flowr.yaml` through the config API. Test: route round-trip.

**Commit** `feat(settings): shell section`.

---

## Slice 5c — Agent memory, initiative & prompt budget ✅ done (2026-12-21)

> **Design (locked):** `docs/memory-design.md`. **Implemented** (1017 tests / 88 files): memory store + migration, cache-first prompt with dynamic tail, background review queue + prompts, Memory API + pending/Ask, Memory page (Cards/Grid/Map) + budget bars, wired Personalization + in-chat proposal chip. Deviations for 5d: review consolidation pass + SSE push are deferred (chip polls pending); live background-review model call not E2E verified because LM Studio returned `The database connection is not open` during the smoke test — automated scripted-model tests cover the loop. One memory store per vault, notes separate, background review after replies, Memory page with Cards / Grid / Map views, pending approvals + in-chat chip, budget presets (Low 1k · Default 2k · High 6k · Ultra 20k · Custom) with auto safety clamp, cache-first prompt layout, Personalization wired. Old multi-brain model retired (Map keeps the current canvas).

### Task 5c.1: Memory store, config, migration ✅ done

**Files:** `src/lib/vault/schemas.ts` (`MemoryFrontmatter`, `memory` + `personalization` config sections), `src/lib/vault/repo/memories.ts` + `repo/index.ts` (CRUD over `memories/*.md` + `.groups.json`), `src/lib/vault/memoryMigration.ts` (one-time `brain/main` memory nodes → `memories/`, backup to `.flowr/backups/`), `src/app/api/local/config/route.ts` + `src/data/localClient.ts` (memory + personalization in LocalState/PUT), tests.
- Validation: token caps, secret rejection, groups/scope, lifecycle defaults; config defaults Low/Default/High/Ultra/Custom numbers; clamp helper lives with memory budget code.
- Tests: create/update/archive/expire, migration backup + marker + idempotent, config round-trip Personalization + memory.

**Commit** `feat(memory): memory store, config and brain migration`.

### Task 5c.2: Cache-first prompt layout + retrieval + budget ✅ done

**Files:** `src/lib/agent/prompt.ts` (stable prefix: identity/rules/AGENTS/instructions/skills, no date/brain; deterministic sorting), `src/lib/agent/memory/{retrieve,pack,budget}.ts`, `src/lib/agent/loop.ts` + `chatRoute.ts` (dynamic `<current_context>` + `<memory_context>` tail immediately before the current user message; ephemeral, not persisted), composer budget breakdown helper in `src/lib/chat/meter.ts`, tests.
- Budget: `effective_total = min(configured, floor(0.40 × contextWindow))`; core ≤ 25%; per-memory cap; scope filter; status active/not expired; FTS/keyword + priority + recency ranking; zero-token absence when nothing to add.
- Tests: prefix byte-identical across date change / memory write / reordering (sorting), tail contains core + relevant, clamp on 8k vs 64k, scope/expiry/archived exclusions, per-memory cap enforced, retrieval stops at budget.

**Commit** `feat(agent): cache-first prompt with dynamic memory tail and budgeted retrieval`.

### Task 5c.3: Background memory review worker ✅ done (consolidation pass deferred to 5d)

**Files:** `src/lib/agent/memory/{reviewQueue,reviewGate,reviewPrompt,reviewRun,consolidate}.ts`, `chatRoute.ts` hook after turn persists, model selection reuse (`background_model: auto | { provider, model }`), tests with scripted model.
- Durable `.flowr/cache/memory/review-queue.json`; per-vault single worker; coalesce per chat; local providers deferred while a generation is active; Off/Low/Default/Often gates + signals; strict JSON ops `create|update|merge|archive|forget`, max ops, validation/dedupe/secret filter, `ask_before` → `pending.json` else write; activity log `memory.jsonl`; consolidation pass cadence.
- Tests: mode matrix skips/queues correctly, create/update/merge/archive/forget, rejection of secrets/over-budget/duplicate, ask-before pending vs auto apply, queue survives restart, background model resolution + failure never breaks chat.

**Commit** `feat(memory): background review worker with queue and proposals`.

### Task 5c.4: Memory API, pending approval, Ask Flowr ✅ done (SSE push deferred — chip polls pending)

**Files:** `src/app/api/vault/memories/route.ts`, `memories/[id]/route.ts`, `memories/pending/route.ts`, pending approve/edit/discard handler(s), `src/lib/vault/memoryService.ts`, `src/app/api/memory/ask/route.ts` (memory-scoped agent, memory tools only, returns diff), `src/app/api/memory/status/route.ts`, SSE events `memory_updated` / `memory_pending`, tests.
- Approve writes through single vault writer; discard logs; edit validation; Ask Flowr changes always previewed as proposals; no notes/tasks/system files touched.

**Commit** `feat(memory): memory API, pending proposals and Ask Flowr endpoint`.

### Task 5c.5: Memory page (Cards / Grid / Map) + budget bar + Personalization wired ✅ done

**Files:** `src/components/memory/*` (`MemoryPage`, `MemoryCard`, view switcher, group sections, `AskMemoryBar`, `PendingProposals`, `MemorySettingsSheet`, activity/stats, `BudgetBar`), replace Brain page/nav entry with Memory, keep current canvas as Map view bound to same store; `src/components/settings/PersonalizationPage.tsx` (saved Custom instructions + About you through config; Memory card → link); composer context popover upgraded with segmented budget breakdown; tests + browser/Electron verification.
- Settings sheet: saving slider, ask-before, suggest related, Background model, budget presets + Custom token fields, effective clamp hint, temporary lifetime.
- Verify live: add/edit/pin/expire memory, group sections, search, three views, pending approve/discard, stats/activity real, budget bar segments, Personalization persists and appears in prompt.

**Commit** `feat(memory): Memory page with Cards/Grid/Map views, budget bar and settings`.

### Task 5c.6: In-chat memory proposal chip + end-to-end verification ✅ done (automated + live browser UI; live LM Studio review E2E still to re-run)

**Files:** `src/data/chatStore.ts` (SSE memory events), `src/components/chat/MemoryProposalChip.tsx`, `ChatPage.tsx`, tests.
- Chip under the latest reply for proposals from that turn: Approve / Edit (opens Memory pending edit) / Discard, stays in sync with Pending area.
- Live verify in Electron + LM Studio: conversation triggers background review → proposal chip/pending → approve → memory file on disk + Memory page; next reply prompt tail includes it; stable prefix unchanged when memory changes (instrument/test); Off/Low/Default/Often live check.

**Commit** `feat(memory): in-chat memory proposals + end-to-end memory loop verified`.

---

## Slice 5d — Reliability & real-product scenarios (after 5c, before Slice 6) 🔶 implementation built; live LM Studio stop/continue, kill-recovery, error-card and usage metering verified — remaining live reruns in Electron window (rate-limit, corrupt index, concurrent local chats)

> **Scope:** `docs/reliability-scope.md`. Goal: the app survives quitting mid-run, provider errors/quotas, stop→continue, multiple concurrent chats, subagents, and prevents breaking actions through durable state, preflight checks, backups and recovery UX.

### Task 5d.1: Durable turn journal, quit/crash recovery, stop→continue ✅ done
**Files:** server turn journal `.flowr/state/turns/<chatId>.jsonl`, `chatRoute.ts`, `loop.ts`, transcript finalize; `chatStore.ts` recovery state; chat recovery card + Continue/Retry/Discard; abort turn meta; shutdown cleanup. Tests: process-kill simulation, no duplicate transcript, Continue after stop/error/restart.

### Task 5d.2: Error taxonomy + in-chat error cards + actions ✅ done

**Files:** shared error envelope `{error, code, hint, actions}` across chat/tool routes, `src/lib/agent/errors.ts`, chat error card component, provider mapping (401/404/429/quota/5xx/network/local-off/model-loading/context), usage/quota meters, retry/fallback/compress/settings actions. Tests with mocked provider failures.

### Task 5d.3: Multiple concurrent chat sessions ✅ done

**Files:** server per-chat session runner + queue (`chatRoute.ts`, stop/approval routing by id), store `sessions[chatId]`, sidebar live badges, local single-model queue status, cloud concurrency cap, abort targets correct chat. Tests: two chats concurrently, queued local chat, switching chats keeps stream, stop isolation.

### Task 5d.4: Resilient jobs, preflight health & graceful degradation ✅ done

**Files:** durable review queue recovery, startup health check (vault writable/index/config/provider/model) with status strip + fixes, safe-mode index rebuild, stuck-job status/retry/clear UI, limit warnings (context, budget, quota). Tests: corrupt index, read-only vault, invalid yaml, stuck queue.

### Task 5d.5: Risk prevention — backups, undo, safe mode, process cleanup ✅ done

**Files:** pre-mutation snapshots for destructive ops, memory/config migration backups, orphan `run_command` pid tracking + kill on quit/startup, pending approvals deny on shutdown, error boundaries per panel + Electron renderer recovery, diagnostics export (redacted). Tests: kill/restart orphan detection, restore backup, error boundary render fallback.

### Task 5d.6: Subagent visualization foundation ✅ foundation done (worker reducer + TeamPanel + tests; delegation tool lands later)
**Files:** session/event model supports child worker events + parent timeline; team panel UI (status, timer, steps, expandable log, cancel, partial results); limits from preset; approval proxy. Deferred until delegation capability lands; design interface now. Verify with fake delegation scenario.

### In-chat questions & tool-card history (added 2026-12-21, alongside 5d)
- `ask_user` tool + `QuestionnaireCard` (one-by-one → review/edit → hidden follow-up; 1–6 questions, single/multi/text, Other write-in, optional Skip); loop hard-stops after the payload like delete confirmations.
- Resolved cards persist as `<!-- card: {…} -->` comments (`POST /api/ai/chat/card`, `appendChatCard`, `parseChatTurns`), shown as compact expandable `ToolCardSummary` rows.
- Settings → General → Chat saves `ui.chat.tool_cards` (`keep` / `hide`) and `ui.chat.tool_card_timeout_min` (`0` = never; default 3). Expired cards: question/delete → cancelled (no model turn), shell approval → auto-deny. Countdowns: `Cancels in m:ss` / `Auto-denies in m:ss`.

### Task 5d.7: Failure/suggestion UX polish + fault-injection suite 🔶 build + unit fault tests + live LM Studio pass done (stop→Continue, kill→recovery, offline error card, real Usage page) — remaining live reruns: rate-limit, corrupt index, orphan processes, concurrent local chats in Electron window
**Files:** consistent notice/warning/suggestion cards + toasts with actions, empty/skeleton/disabled-with-reason states, "don't ask again" prefs; automated fault-injection scenario tests (kill, stop/continue, rate-limit, offline, corrupt files, concurrent chats). Verify live with LM Studio + mocked failures.

---

## Slice 5e — Attachments & rich input ✅ done (2026-12-21)

> **Scope:** `docs/attachments-scope.md`. Goal: Ctrl+V images/files, drag & drop, multi-file upload, large pasted text becoming a Text attachment, PDF/text extraction, model-capability gating for images/videos (no garbled binary, no silent drops), persisted attachments in transcript + vault assets.

### Task 5e.1: Attachment store, metadata & API ✅ done
**Files:** `src/lib/vault/attachments.ts` (content-addressed `assets/chat/<hash>.<ext>`, MIME sniff, name sanitize, executable/binary reject, size/count caps, temp store `.flowr/cache/attachments/tmp`), repo/service helpers + cleanup orphan/temp, `/api/vault/attachments` upload/serve routes, `src/data/vaultClient.ts`; tests with fixtures (dedupe, caps, reject exe, temp cleanup, path safety).

### Task 5e.2: Extraction pipeline ✅ done
**Files:** `src/lib/attachments/extract.ts` (text/code/csv/json UTF-8; PDF text extraction — new dependency needed, owner approval e.g. `pdfjs-dist`; page/char caps + head/tail 75/25; scanned-PDF notice; image metadata/thumbnail; video metadata; unknown binary notice; per-file errors never block), cache of extracted preview/text, tests with small fixtures.

### Task 5e.3: Model capability registry ✅ done
**Files:** `src/lib/agent/modelCapabilities.ts` (`supportsVision`, `supportsVideo`, `maxImageCount`, `maxImageBytes`, provider limits; OpenRouter `architecture.input_modalities`, Gemini fixed rules, Ollama `/api/show` capabilities, LM Studio metadata; cached; unknown = no vision); composer/send validation helper + tests (mock provider responses).

### Task 5e.4: Multimodal ModelRequest / AgentTurn + adapters ✅ done
**Files:** `src/lib/agent/engine.ts` (`AgentTurn.attachments`), `models/types.ts` content parts, `openaiCompat.ts` (`image_url` data URLs; only vision models), `ollama.ts` (`images` base64 when vision), `gemini.ts` (`inlineData` image; video/PDF native where advertised), `loop.ts`/`chatRoute.ts` wiring, token estimation for images/text; adapter fixture tests + capability-gated rejection.

### Task 5e.5: Composer input UX (paste / drop / upload / large text) ✅ done
**Files:** `src/components/chat/Composer.tsx` (paste handler: clipboard images/files → attachments; drag-drop overlay; multi-file `+` upload; large pasted text > ~3,000 chars or >60 lines → automatic Text attachment card with notice; attachment chips with thumbnail/kind/size/error/remove/preview; capability state chip "sent as image / extracted text / unsupported by model"; Send disabled + "Switch to vision model" hint when unsupported), `ChatPage.tsx`; browser/Electron verification.

### Task 5e.6: Transcript persistence, bubble rendering & live verification ✅ done
**Files:** `src/lib/chat/transcript.ts` (attachment metadata in user turn; keep old `[Attached file: …]` chats working), `src/data/chatStore.ts` + `UiMessage.attachments`, `ChatPage.tsx` user bubbles (attachment cards/thumbnails, click opens viewer/lightbox), assets serve route, cleanup on chat/message delete; live verify Ctrl+V screenshot → vision model, PDF text, video unsupported on local + supported on Gemini, large paste → attachment, reload restores, temp attachments cleaned.

---

## Slice 5m — Agent internals I: prompt v2, skills runtime + library, Plugins → Skills, agent-authored skills, plan tool

Scope: `docs/agent-internals-scope.md` §2–§7. Do these in order; each task ends with tsc + vitest + eslint + a commit. Update tool-count assertions (`vaultTools.test.ts`, `chatRoute.test.ts`) in the same commit as any new tool.

### Task 5m.1: System prompt v2 + corrected vault guide
- [x] **5m.1a** `src/lib/agent/prompt.ts`: rewrite IDENTITY (act-vs-ask, plan rule, skills rule, memory rule, untrusted-content rule); rewrite the memory lines in TOOL_RULES (`create_memory` / `search_memories` / `delete_memory`, no `brain_add_node type "memory"`); new `## Skills` header ("call `read_skill(name)` first and follow it"); delete the dead `FORMAT_RULES` block. Tests in `prompt.test.ts`: section order, enabled-only skills, prefix byte-identical across turns with different date/memory/plan.
- [x] **5m.1b** Seeded `AGENTS.md` (`src/lib/vault/repo/init.ts`): memories live in `memories/<slug>.md`; `brain/<brain>/*.md` = canvas graph nodes only; skills line; plugin line. Migration: vault whose `AGENTS.md` matches the old seed hash gets the new text; anything else is left untouched. `repo.test.ts` expectations.
- **Verify:** unit tests; live chat shows no stale "brain/" memory wording in the prompt. **Commit** `feat(agent): prompt v2 and corrected vault guide`.

### Task 5m.2: Skills runtime — `read_skill` + enable/disable
- [x] **5m.2a** `src/lib/vault/schemas.ts`: `skills: { dirs, disabled: string[], seeded: string[] }` (+ `/api/local/config` wiring in all four places); `listSkills()` (`src/lib/vault/service.ts`) returns metadata `{name, description, dir, source, bundle, enabled, files}`; prompt uses enabled only. Fix exact-config tests (`repo.test.ts`). ✅ landed in `src/lib/vault/skills.ts` (service re-exports).
- [x] **5m.2b** `src/lib/agent/tools/skills.ts`: `read_skill(name, file?)` — frontmatter + body + `Files:` list; linked file text (≤20k, path inside the skill dir); unknown/disabled → error text listing available skills. Register in `tools/index.ts` (always on, parallelSafe); labels in `toolLabels.ts` / `statusNarrator.ts`; `vaultTools.test.ts` / `chatRoute.test.ts` counts.
- **Verify:** unit tests (body, linked file, disabled, unknown). **Commit** `feat(skills): read_skill tool and enable/disable config`.

### Task 5m.3: Skills library — core set + Flowr Coding bundle
- [x] **5m.3a** `src/lib/skills/library/**`: core `flowr-notes`, `deep-research` (moved from `seed/skills`), `study-plan`, `weekly-review`, `document-pdf`; coding bundle `coding-workflow`, `brainstorming`, `architecture`, `writing-plans`, `executing-plans`, `systematic-debugging`, `tdd`, `verification`, `code-review`, `simplify-code`, `git-commits`, `writing-skills` (adapted from obra/superpowers, mattpocock/skills, addyosmani/agent-skills — MIT; `NOTICE.md` with sources + licences). Flowr tools only in the text; universal wording (any learner / developer / professional). Design bundle (11) and `flowr-guide` / `flowr-doctor` land in Slice 5q.
- [x] **5m.3b** `src/lib/skills/install.ts`: install / install-bundle / remove / enable / disable; `skills.seeded` bookkeeping so a removed skill is never re-seeded; `initVault` seeds core + coding bundle; migration for existing vaults adds missing core + bundle skills. Tests.
- [x] **5m.3c** (2026-12-24) Coding bundle rewritten at superpowers level (obra/superpowers as the main reference): 16 skills — 12 rewritten at 7–20 KB (`tdd` + `references/good-tests.md`, `systematic-debugging` + `references/debugging-techniques.md`, `writing-skills` + `references/bulletproofing.md` + `references/persuasion.md`, `verification`, `writing-plans`, `executing-plans`, `code-review`, `brainstorming`, `architecture`, `simplify-code`, `git-commits`, `coding-workflow`) + 4 new (`receiving-code-review`, `finishing-a-branch`, `subagent-driven-development`, `dispatching-parallel-agents`); subagent-driven vs inline execution asked with `ask_user` at plan hand-off. Every coding body passes `checkSkillStructure` (title, When to Use, Rules/Iron Law, numbered process, Common rationalizations, Red flags, ≥1,000 chars) — the same check `create_skill`/`update_skill` enforce on agent-authored skills; `writing-skills` documents it. Library test asserts the structure. Core skills still to be brought to the same standard.
- [x] **5m.3d** (2026-12-24) Core skills rewritten to the same superpowers-level standard: `flowr-notes` (15.9 KB), `deep-research` (16.0 KB), `study-plan` (14.1 KB), `weekly-review` (14.0 KB), `document-pdf` (13.9 KB + `references/print-css.md`) — Flowr facts preserved (note Markdown subset, `flowr:` links, asset checks, research cross-check rules, PDF headless conversion + verify); `install.test.ts` now runs `checkSkillStructure` on **every** bundled skill (core + coding).
- **Verify:** fresh vault + existing-vault migration tests. **Commit** `feat(skills): bundled library — core skills and Flowr coding bundle`.

### Task 5m.4: Plugins → Skills page (real data)
- [x] **5m.4a** API: `GET /api/vault/skills` (installed metadata) + `GET /api/vault/skills/library` (bundled library + bundles) + `POST /api/vault/skills` `{action: 'add' | 'add_bundle' | 'remove' | 'enable' | 'disable', name?, bundle?}`; `vaultClient.ts` methods; tests.
- [x] **5m.4b** `PluginsPage.tsx`: Skills tab = **Installed** cards (name, description, badge Core / Coding bundle / From library / Yours / By Flowr, Enabled toggle, Remove → Popup confirm) + **Library** groups (Add / Add bundle); search filters both; plugin-card design recipe, shared `Tooltip`. Connectors stays preview.
- **Verify:** live in Electron — toggle, add, add bundle, remove; vault `skills/` folders match. **Commit** `feat(plugins): real Skills page`.

### Task 5m.5: Agent-authored skills — `create_skill` / `update_skill` / `delete_skill`
- [x] **5m.5a** Tools `create_skill` / `update_skill` / `delete_skill` (CRUD, same verbs as the content tools; the optional `files` param writes extra files inside the skill folder): slug + description (≤300) + body (≤24k) + total (≤200 KB) limits; `source: agent`; only agent-owned skills can be changed or deleted (delete returns a confirmation payload); capability `skills`; not parallelSafe. Prompt rules (when to create; skills = procedures, memories = facts). Labels.
- [x] **5m.5b** `memoryReview.ts`: the review prompt may also emit `{op: 'skill', name, description, body, reason}` (validated with the same rules as `create_skill` — slug, "Use when" description, structure check); passed the top-3 closest skill bodies, all installed skill names and all active memory titles; at most one skill op per review; **skill ops always go to the pending queue** (never applied silently, whatever `ask_before` says; memory ops keep the `ask_before` behaviour); duplicates of installed/pending skills and shallow bodies are dropped. Pending file gains `skills: SkillProposal[]` (`addPendingSkills` / `removePendingSkill` / `updatePendingSkill`); `POST /api/vault/memories/pending` handles skill ids (approve → `writeAgentSkill` with `source: agent`, discard, edit with validation); `GET /api/vault/memories` returns `pendingSkills`; status pending count includes them; Memory page **Pending** shows a `SkillPendingCard` ("New skill" badge, slug, description, body preview + Show full instructions, reason, Discard / Approve — notice "Skill added — find it in Plugins → Skills."). Shared validators + `writeAgentSkill` moved to `src/lib/skills/agent.ts` (used by the tools, the review and the approval route).
- [x] **5m.3e** Bundled skill upgrades: `.flowr/cache/skills-state.json` records the sha256 of every installed bundled SKILL.md; `seedBundledSkills` refreshes an existing vault copy only when it still matches that hash (or, for vaults from before hash tracking, when frontmatter is still `source: bundled` with an older `version`) — refreshed `SKILL.md` + sub-folders; user edits (hash mismatch) and removed skills are never touched. `installSkill` records the hash, `removeSkill` clears it. Tests.
- **Verify:** unit tests + live — "remember how to do X" → skill created, in the next index, in Plugins → Skills as `By Flowr`; editing a user skill is refused. **Commit** `feat(skills): agent-authored skills`.

### Task 5m.6: Plan state — `update_plan`
- [x] **5m.6a** Tool `update_plan({steps, explanation?})` (full-list replace, 1–30 steps, one `in_progress`); `loop.ts`: plan state, `<plan>` injected in the dynamic tail every hop, pending-step nudge once before the final answer, `plan` event; `turnJournal.ts` + `TurnMeta.plan` (`transcript.ts`) so reload / Continue keep it; `chatRoute.ts`; labels.
- [x] **5m.6b** `PlanBlock` at the top of the process block in `StepsBlock.tsx` (checklist icons, step count, tucked-block behaviour, live while streaming). Final shape: same `chip-compact` summary chip as "Questions answered" — `Plan completed · 3 steps` (CheckCircle2 icon; `· N skipped` when any) or `Plan · 1 of 3 steps` — that expands into a 480px card with the checklist (done ✓ / in-progress blue dot / pending ○ / skipped strikethrough) + the explanation line; expanded while streaming, chip alone after settle, click to reopen (`planChipLabel` in `StepsBlock.tsx`, 4-case test).
### Task 5m.6c: Hierarchical plans, change notes, alignment (owner request, 2026-12-24) ✅
- Plans now take **either** a flat `steps` list **or** `phases` (1–12 named phases/milestones, each with 1+ steps; ≤ 30 steps total across phases) and a step may carry optional `substeps` (1–8 tasks; `tasks` accepted as alias). Flat-step limit stays 1–30. Phases have no own status — derived (`phaseStatus`: done / in progress / pending / skipped). "One in_progress at a time" now counts **leaf** steps only (a step with substeps may be in_progress together with its active substep). Legacy persisted `{steps}` plans still load unchanged.
- `update_plan` gains `change` (optional short note from the model); when a later update restructures the plan without one, the loop computes it via `diffPlans(prev, next)` (added/removed/edited/reordered steps, substeps and phases; pure status ticks ignored; capped at 160 chars). The note is emitted on the `plan` event, journaled, stored in `TurnMeta.plan.change` and rendered small under the chip (`↳ …`).
- `<plan>` prompt tail prints phases with derived status + `done/total steps` and numbered substeps (`2.1`), nudge/Continue formatters list phases and substeps too; prompt rule explains phases/substeps/`change`.
- `PlanBlock` renders the tree: collapsible phase headers (status icon + title + `done/total` + chevron), indented steps, substeps with a vertical guide and smaller icons; **every row centers its checkbox icon in a fixed line box with the first line of text** (`h-[19px] w-[15px]` / `h-[18px] w-[13px]`), wrapped lines flow underneath.
- Tests: `plan.test.ts` rewritten/extended (phases, substeps, leaf in-progress rule, phaseStatus, diffPlans, TurnMeta round-trip), 3 new loop tests (phased plan, auto change note vs model note). Live: Gemini turn produced a 2-phase plan with substeps + change note; chip → card → phase collapse verified; QA chat deleted.
- **Verify:** unit tests; live — multi-step task shows the plan, ticks steps, survives reload and Continue. **Commit** `feat(agent): plan state for complex tasks`.
- Done: `src/lib/agent/plan.ts` (pure: `normalizePlanInput` statuses pending/in_progress/done/skipped with aliases, ≤30 steps, one in_progress, 200-char step / 300-char explanation clip; `planCounts`, `planIsComplete`, `describeOpenPlanSteps`, `formatPlanForPrompt`, `formatPlanForContinue`); `src/lib/agent/tools/plan.ts`; loop keeps `plan`, syncs `messages[0]` each hop with the `<plan>` block (summary → plan → nudge), emits `plan` after a successful `update_plan` (invalid args never touch the plan), pending-step nudge once per turn (skipped on the forced final hop), clears the nudge when the plan updates; journal `plan` event → `RecoveredTurn.plan`; `TurnMeta.plan` + `ReplyVariant.plan` (variantFromTurn, setTurnVariants mirror); `buildContinueHistory` annotates the latest plan turn; SSE `plan` frame → `UiMessage.plan` / `UiVariant.plan`; `PlanBlock` above the status row (expanded while streaming, `Plan · 2/5 · current step` when tucked, `Plan · N steps done` summary, explanation line, reloadable); labels (`Updating the plan` / `Updated the plan` / `kind: plan` ListChecks icon, arg hint `n/m done`). Tools: 33 builtin / 35 in chat. Live verified on :3200: streamed plan frames, ticks to 3/3, auto-tuck, reload shows the persisted plan and expands; QA chat deleted afterwards.

---

### Task 5m.7: Files, viewer & pills — see `docs/code-mode-scope.md` §1, §2, §4, §5
- [x] **5m.7a** Viewer registry in the split pane — DONE (partial): right column is now a tabbed work surface (`RightPane` in `SplitViewLayout`): `src/lib/pane/tabs.ts` (pure rules: target keys/titles, dedupe, Preview pinned singleton first, normal tabs cap 6 with LRU evicting oldest unpinned non-active, Focus history push/step, next-active-after-close, strip order + 4-visible overflow + active always visible), `src/data/paneStore.ts` (zustand: openTarget/openEntity/activate/closeTab/pinFocus/focusBack/focusForward; default Focus tab, `keep` = normal tab; cross-pane rule — an entity shown in the main column is never duplicated in the pane; pads `splitViewRightId` with the active entity tab or null for viewers; localStorage `flowr.rightPane.v1` persists normal tabs + active tab, Focus not restored, missing entities dropped; opening anything while split is off toggles split on). `RightPane.tsx`: tab strip (tab chips with icon/title/close, `»N` overflow menu with all tabs, Focus chip with ← → history + Keep pin + ×, "show in main area"), viewers: entity (`EntityPageRenderer`, scroll wrappers), `preview` → `BrowserPane url` (new optional prop), `skill` → `SkillViewer` (GET `/api/vault/skills/[name]`: meta header source/bundle/enabled/path, reference files, rendered markdown body via `ChatMarkdown`; read-only — "Edit as my own" still to come), `file` → `FileViewer` (GET `/api/files/text` + `/api/files/raw` with Range support + POST `/api/files/open` for VS Code/default app; images, PDF iframe, HTML sandboxed `allow-same-origin` no scripts, audio/video, read-only text/code with 400k-char / 8 MB caps, unsupported → Open externally). File access policy `src/lib/files/access.ts`: roots = vault + home (`defaultRoots`), realpath + symlink-escape check, classifies image/pdf/html/audio/video/text/unsupported, mime map, text read cap. Split off/on + restore verified in code (RightPane effect restores the pane's own active tab on split open; external `splitViewRightId` changes open a normal tab). NOT yet: `diff` viewer (deferred to 5m.8c with code-mode step lines), per-vault namespacing for pane persistence (single localStorage key for now).
  - **Header integration (5m.7a2)**: the right-pane tab strip now lives in the desktop header's right half (`PaneTabStrip` in `HeaderBar`, replacing the old right `EntityHeaderControls` + `StaticTabPill` + `+` + lock row), so there is ONE tab row: left half = main tabs, right half = pane tabs — no more stacked/duplicate strips. `RightPane` renders the strip inline only on web/mobile (`isDesktop()` false). The strip is width-tiered (ResizeObserver on its own box): wide ≥ 360px = all tabs with titles + inline active-entity controls (⋮ options, ✏/📖 read mode); medium ≥ 220px = inactive tabs collapse to 30px icon chips (tooltip + middle-click close), active keeps its title, entity controls move into ⋯; narrow = active tab only + `»N` overflow + ⋯ (everything else one click away). `»N` overflow lists every tab (title + close) and the hidden Focus entry; `⋯` pane menu holds Options…, read/edit mode, Open in main column, Open in pane… (column picker), Lock/Unlock column (works for viewer-only panes via direct store state), Reset ratio, Swap columns, Keep as tab (focus), Close this tab. Menus render in body portals (fixed) with outside-click/Esc close; split header cluster now holds only the split toggle (reset/swap moved into ⋯); right-half padding accounts for the split toggle (`isMac ? 60 : 42`). Live verified in desktop-mode Chromium at 1600 (wide: 3 titled tabs), 1280 (medium: compact icon chips), 1040 (narrow: active + »2 + ⋯, menu Lock→Unlock→Lock flip, Close this tab fallback) and web mode (inline strip, 608px wide).
  - **Header & tab restyle (5m.7a3)**: header height 50→44 desktop (web 42→40) in HeaderBar + ColumnHeader. Tabs (main header tabs, split-column StaticTabPill, pane strip tabs/focus chip) are now floating rounded chips (8px radius, inset 5px top/bottom) instead of concave-bottom tabs: active chip = 1px `--bone-10` stroke + `--app-background` fill (same stroke as panels); inactive = plain, hover = `--hover-bg`. Bigger tabs (13.5px title, 15px icons, max-w 280 main / 250 pane), close button 22px with 14px stroke-2.5 X (60% opacity, 100% hover; hidden on inactive until hover), titles fade via new `FadingText` (ResizeObserver + mask, no ellipsis). Page icons tinted from new `src/lib/entityColors.ts` (note #7ea6ff, canvas #b18cff, interactive #ffc46b — same reserved palette as CommandPalette). Per-page controls (Notes: pencil/BookOpen read-edit; ⋯ options) moved INSIDE the active tab next to ×, as 22px / 6px-radius in-tab buttons (`TabEntityControls` in HeaderBar, `PaneEntityControls` in PaneTabStrip); the old outside `EntityHeaderControls` blocks are gone. All header buttons (nav ← → refresh search sidebar, + new tab, split toggle, column lock, pane chevron/⋯) unified: 28px box, 8px radius, 16px stroke-2 icons, opacity-70 → 100 + `--hover-bg` hover, 4px gaps inside a section, 6px gaps between tabs; removed the old `w-8 h-8`/`ml-[3px]`/`--radius-medium` mix. Pane overflow button is now a bare chevron (no tab count). Verified in desktop-mode Chromium 1280/1600 (wide titles vs medium icon chips), main-header note tab (blue icon + ✏ + ⋯ inside chip), canvas tab (purple icon), plus tsc/tests.
  - **Fluid tab shrinking + pinned controls (5m.7a4)**: both strips use one sizing model (`src/lib/tabSizing.ts`: `estimateTabWidth` + `planStrip`): the active tab keeps its natural width (cap 280 main / 250 pane, min 96; longer titles fade) and is the last to shrink; inactive tabs share the remaining width equally (`flex: 1 1 0%`, grow to 200/190, min-width 0) and titles fade instead of ellipsis; when fewer than 88px per inactive tab remain, extras move into a chevron overflow menu (portal; main-header chevron added before `+`, pane chevron lists all tabs + hidden Focus). Removed the pane strip's width tiers (no more icon-only chips). Chevron and pane `⋯` are now always rendered and pinned at the strip's right edge; tab row is a separate `overflow-hidden` clip container measured with ResizeObserver (+ window-resize fallback), so tabs never paint under the window-controls overlay or under the split toggle. Fixed the split header geometry: inner split row is `min-w-0 overflow-hidden`, right-half padding reserves the split toggle (34px Windows / 52px macOS), PaneTabStrip header root clips its own overflow — verified at 1280→840px that the pane buttons stay left of the split toggle. RightPane split-open restore is StrictMode-safe (reads latest `splitViewRightId` from the store instead of the render closure, so toggling split no longer adopts the 'chat' default over restored pane tabs) and follows the cross-pane rule when the restored active entity is already in the left column (activates another pane tab / focus instead of duplicating). Verified: main tabs shrink 200→155→95→hidden (active stays 174 with full title) via resize at 1280/1100/980/860; overflow menu lists hidden tabs and activates; pane strip on 5 seeded tabs at 1280/1080/980/900/840 — active chip 207→128→96, chevron toggles on, chevron + ⋯ stay left of the split toggle, no overlap. (Headless harness doesn't emit ResizeObserver/window-resize on emulation, so state-driven resizes were exercised by dispatching resize; window-resize listener added alongside RO as a fallback.) Tests 146 files / 1,483 pass, tsc clean.
  - **Smart tab widths, unified chrome & chat session tabs (5m.7a5 / 5m.7b2)**: `tabSizing.ts` replaced `planStrip` with `layoutTabs(containerWidth, items, gap)`: natural width per tab (chrome = pad 14 + icon 15 + gap 6 + 22px per button + ~7.4px/char, capped 280 active / 200 inactive / 190 pane) and a minimum of ONE character (`minTabWidth`, no fixed px floor). Active keeps natural width; inactive keep natural width when they fit (short names never shrink), long ones water-fill to one shared cap so a long title fades but still shows more than a short one; tabs whose 1-char minimum doesn't fit go to the overflow menu. Chrome: active fill = `bg-sidebar`, 1px `--bone-10` stroke; every tab renders x in flow (own 22px slot) so the fade ends before x; icons `block` + centered; title gets a 0.5px optical top offset; per-type icons via `src/lib/tabIcons.ts` (note FileText, canvas Frame, interactive AppWindow, folder Folder, browser Globe, chat MessageCircle, skill Wand2, preview Globe, tracker ListTodo, plugins Plug). `+` always visible in the main header and pane strip (right of the chevron; opens the column picker; inline strip has its own picker on web). Overflow chevrons render only when tabs are hidden. **Pane options** moved into the header split-controls cluster next to split-exit (`PaneOptionsButton`, split only), popup uses `.flowr-menu`/`.flowr-menu-item`, Open in main column / Open in pane removed; split header halves use a proportional CSS grid (`${pos}fr ${100-pos}fr`); right-half padding reserves options+toggle (68 Win / 84 Mac). **Chat session tabs (5m.7b2)**: `src/data/chatTabsStore.ts` (persisted open conversation ids) + `src/components/chat/ChatSessionTabs.tsx` (`useChatSessionTabs` hook + strip at top of ChatPage; floating header offsets 40px). Active chat auto-added, deleted chats pruned, strip appears at 2+ sessions (open chats, New chat draft, Temporary chat pseudo-tab); status dots mirror the sidebar (blue pulse streaming / amber waiting / red error / unread via `sessions[id]` + health interrupted), chat icon `#22c55e`, x closes the tab without deleting the chat, `+` starts a new chat, overflow chevron lists all sessions. Live verified in desktop-mode Chromium 1280 (main tabs QA Short 117 / long 200 / active 183; pane strip note+browser tabs; pane `+` opens column picker; pane options menu = flowr-menu: Options / Switch to read mode / Lock column / Reset ratio / Swap columns / Close this tab; chat strip QA Chat Alpha | QA Chat Beta x | +) and web single inline strip. Tests 146 files / 1,485 pass.
  - **Pane tabs are documents only + uniform square buttons (5m.7a6)**: main surfaces (chat/tracker/dashboard/plugins/browser/brain) can no longer become pane tabs - `isPaneSurfaceId` blocks them in `paneStore.openTarget`, hydrate drops persisted surface tabs, and the pane `+` picker (`ColumnPickerPopup contentOnly`) omits the Chat/Browser/Launcher rows. When the right split column holds a surface (chat-first split), RightPane renders that surface directly as the column content with no generic tab; opening a document tab replaces it. All square icon buttons standardised to 28px x 28px, rounded 8px (same corners as tabs): header buttons, pane strip chevron/+ , pane options + split toggle, in-tab controls (pencil/options/close, `TAB_CTRL_W` 28), focus controls, chat session strip, ChatPage header actions (were 36px); tab chips bumped to 32px tall in strips. Electron `titleBarOverlay.height` 50 -> 44 to match the 44px header (native min/max/close no longer taller than the header). Verified: desktop-mode Chromium split at 1280 shows right column chat surface with no Chat tab in the pane strip; 146 files / 1,485 tests pass, tsc clean.
  - **In-tab controls resized, read/edit moved to note header, split header aligned to columns (5m.7a7)**: in-tab controls (options / close) are 24x24 with 6px corners (focus controls and chat session tab controls too; `TAB_CTRL_W` back to 24, tab chips back to 30px; standalone header square buttons stay 28x28 / 8px). The read/edit-mode toggle was removed from tabs, pane options and tab controls - the note editors already carry it in the note's own top-right header (NoteEditor / SolidNoteEditor). Desktop split header is now an absolute overlay spanning exactly the content area (`left = leftWidth + 16`, `right = 16`) with halves `width: calc(pos% - 4px)` + 8px gap + flex-1, mirroring SplitViewLayout's columns pixel-for-pixel (measured in desktop-mode Chromium at 1280: columns 296-776 / 784-1264, header halves 296-776 / 784-1264); right half padding reserves pane options + split toggle + window controls (196 Win / 80 Mac). Web keeps the in-flow proportional halves. 146 files / 1,485 tests pass.
  - **Chat session tabs live in the column header (5m.7b3)**: `ChatSessionTabs` is a compact header strip (no own border/padding) and is rendered per context: desktop split - in the app header half above the chat column (`ChatSessionTabs alwaysShow` replacing StaticTabPill/PaneTabStrip when that column hosts chat, incl. the right-column chat surface), so the chat page no longer stacks a second strip inside the column; single-mode / web - merged into ChatPage's own header row (replaces the title dropdown while 2+ sessions exist, ChatPage's redundant New chat + hides then); web split chat columns also use the ChatPage header row. RightPane no longer renders the inline pane strip when the column is a chat surface. Verified desktop-mode Chromium split at 1280: header right half shows the New chat session tab + plus (in the header, x 1040), no inline strip in the column; single-mode chat shows hey | New cha.. x | + inline in the chat header row with title dropdown hidden. 146 files / 1,485 tests pass.
- [x] **5m.7b** Drop-in files — DONE (partial): dragging files onto the right column opens each via the Focus tab (history lets you go back); Electron `preload.js` exposes `flowrDesktop.pathForFile(file)` via `webUtils.getPathForFile` (Electron 42); web/dev fallback `File.path` when available; drag overlay "Drop to open here"; errors surfaced inline. NOT yet: "Save a copy to vault" for external files.
- [x] **5m.7c** Tools (capability `app`) — DONE: `open_in_split` / `close_split` / `set_split` (`tools/pane.ts`, capability `app`: note|canvas by path or title, skill, vault_file, file, url; returns the opened target + a ready-made pill; server emits a `ui` event → SSE `ui_action` frame → `src/data/paneActions.ts` → paneStore, so split turns on and the Focus tab/keep tab opens; `close_split` / `set_split` toggle split); `read_file` / `write_file` / `edit_file` / `list_files` (`tools/files.ts`, 40k read / 200 KB write / 20 listed, overwrite guard, binary refused, `.git`/`.flowr` write-protected inside the vault, pills in write/edit results; allowed roots = vault + home + flowr.yaml `files.roots` via `rootsFromConfig`; writes/edits outside the vault ask through the approval card — `ApprovalRequest` gained optional `title` / `note` / `allowAlways`, the card hides "Always allow" and shows "Allow" for one-off file approvals); `run_command` gains `background: true` (`.flowr/logs/jobs/<id>.log`, tracked pid, registry `src/lib/agent/jobs.ts` on globalThis + `.flowr/state/jobs.json`, last 20 finished kept) + `list_processes` / `stop_process` (capability `shell`), workdir allowed in the vault or any allowed root. New capability `app` (Default + Max, not Light; `CAPABILITY_INFO.app`), prompt rules (files + side pane, gated on tool presence), step labels/titles/hints/kinds for all 9 tools; counts now 42 builtin / 44 in chat. Tests: `files.test.ts` (31), `pane.test.ts` (12), `jobs.test.ts` + extended `shell.test.ts`, `chatRoute.test.ts` ui_action frame test; 155 files / 1,580 tests pass, tsc + eslint clean.
- [x] **5m.7d** Pills (pane part done): `VaultRefKind` gains `file`; ChatMarkdown `flowr:` parser accepts `flowr:file/<path>`; chat answer pills now carry `split` — click opens the target in the right pane's Focus tab (note/canvas entity, `flowr:skill/<name>` → SkillViewer, `flowr:file/<path>` → FileViewer incl. absolute PC paths under home), Ctrl/⌘-click keeps main-area navigation, unsupported kinds (task/brain/chat/plugin/folder) keep the old behaviour; prompt rules updated (flowr:skill & flowr:file link forms + "cite what you deliver" rule). NOT yet: write tools returning ready-made pills (comes with 5m.7c) and the `document-pdf` / coding-bundle wording fix.
- **Live verified (5m.7a/b/d)**: API — `/api/vault/skills/tdd` 200 (10.5 KB body), `/api/files/text?path=AGENTS.md` 200 text, outside root → 403, missing → 404. Browser — QA chat with pills: `tdd` pill → split opens, Focus tab with skill view (Bundled · coding · Enabled · skills/tdd/SKILL.md · reference file · rendered body); `viewer test` pill → external HTML file in sandboxed iframe (223 B · outside vault · Open); Keep → normal tab in the strip; `AGENTS.md` pill → Focus text viewer (2.4 KB · VS Code / Open buttons). QA chat deleted afterwards; tests 145 files / 1,477 pass; tsc clean.

### Task 5m.8: Code mode — see `docs/code-mode-scope.md` §3, §4
- [x] **5m.8a** Chat ↔ Code skin toggle (preference) — DONE: preference `ui.chat.mode` ∈ `chat` | `code` (default `chat`) in flowr.yaml, validated in `/api/local/config` PUT, parsed by `chatSettingsFromConfig` → `chatSettings.mode`; toggle = compact `Segmented` (`Chat | Code`) on the left of the composer's bottom row + Settings → General → Chat → "Process style", both persist through `patchConfig` (the v0.1 screenshot check: composer bottom row stays one line — toggle left, context meter + model right). Code skin = `src/components/chat/CodeSteps.tsx` fed by the pure `src/lib/chat/codeLines.ts`: prompt header (`› prompt`, truncated + tooltip), `Think` row (first reasoning line, markdown stripped, line count), log rows `Write`/`Overwrite`/`Edit`/`Read`/`List`/`Run`/`Open`/`Plan`/`Jobs` with mono path/command, `+N −M` diffstat (`lineDiffStats` LCS on edit fragments), `exit N`, dim note (description/kind/plan counts), running spinner, expandable body (file content, coloured `−`/`+` diff preview for edit_file, command stdout/stderr, plan/other detail) + nested `Arguments` toggle; footer `8s · 16.8k tokens` (+ final status sentence); streaming shows the shimmer status + timer; plan chip (`PlanBlock`) stays above. Final answer stays normal Markdown; Chat skin = existing `StepsBlock` untouched (code skin ignores `process_after: 'hide'`). Tests: `codeLines.test.ts` (16), chatSettings mode mapping, config route PUT round-trip + bad mode 400, repo default `mode: 'chat'`. Live (web :3200, vault Flowr-Test, gemini-3.5-flash-lite): toggle → Code persisted in flowr.yaml → prompt "create qa/code-mode-check.txt and open it in the side pane" wrote the file, opened the Focus tab, log showed `› prompt` / `Think 8 lines` / `Overwrite qa/code-mode-check.txt +1` (expanded: `hello code mode`, Arguments) / `Open qa/code-mode-check.txt vault_file` / `8s · 16.8k tokens · Completed code mode check setup`, then the readable answer with the file pill; bulk/QA artefacts removed after the check. NOT yet: dock under the pane (5m.8b), diff tabs on step click + url preview (5m.8c), per-chat approval override (5m.8d).
- **Live-QA fixes after 5m.8a (2026-12-25)**: (1) opening the side pane from chat keeps chat on the left and the viewer on the right — `paneStore.ensurePaneColumn()` replaces the split-toggle path (no more Tasks/last-tab column, no chat moved to the right then replaced); (2) `delete_vault_items` supports `kind: "file"` (vault files, protected internals refused) → DeleteConfirmCard → `POST /api/files/delete` (Recycle Bin / Trash); `confirm_delete` off trashes immediately; prompt + tool descriptions + shell block message point the agent at it. Tests: `paneStore.test.ts` (5), two new `vaultTools.test.ts` file-delete tests; live verified in a temp chat (write → card → Delete → file gone) and via the endpoint.
- **Tool boundary fix (2026-12-25)**: `write_file`/`edit_file` refuse Flowr-managed folders (`notes/`, `canvases/`, `tasks/`, `chats/`, `memories/`, `brain/`, `flowr.yaml`, `.flowr/`, `skills/*/SKILL.md`) and point at the vault tools; `create_content`/`update_content` are notes-only; `document-pdf` + `coding-workflow` skills use `write_file`/`edit_file` for HTML and plain files (no more `create_content` for `document.html`). Tests 158 files / 1,606 pass.
- **Native document export (2026-12-25)**: `export_document` (capability `app`) — PDF via headless Edge/Chrome found by real path, DOCX/PPTX via bundled `docx`/`pptxgenjs`; no converter commands, no installs; `document-pdf` v3 + new core skill `document-office`; counts 43 builtin / 45 chat; live-verified PDF, DOCX and PPTX creation + pane open.
- [x] **5m.8b** Right-column dock (Code mode only): `Terminal / Activity` (agent command stream; later interactive xterm) + `Plan & Tasks` (5m.6 plan + background jobs + delegated children), collapsible/resizable/remembered, collapsed summary line. — `RightDock.tsx` under the right-column content (only when `ui.chat.mode = code`; Chat mode gives the pane full height). Two rounded cards: **Terminal** (this chat's `run_command` steps from chatStore: `$ command`, running spinner, `exit N`, expandable output/description + live log tail of background jobs) and **Plan & Tasks** (latest plan via the shared `PlanBlock` + vault background jobs from new `GET/POST /api/agent/jobs` with status dot, exit code and Stop). Headers toggle collapse and show a summary (`1 command`, `Plan 2/2 · 1 running`, `no plan`); `×` hides a card and a restore chip brings it back; the top edge drag-resizes (fractions of the column height, default 35% / 15%); all state lives in `paneStore.dock`, persisted with `flowr.rightPane.v1`.
- [x] **5m.8c** Step lines open `diff` tabs; Preview = browser tab on the dev server (`open_in_split { kind: 'url' }`). — built earlier (pre-edit snapshots + `DiffViewer` + Diff chip on steps; Preview tab = browser tab).
- [x] **5m.8d** Session-scoped approval override: composer picker "this chat" mode sent per chat request (`approvalMode`), resets on restart/chat switch, "(this chat)" hint, Settings stays default. Same value in Chat and Code modes. — Approvals row + submenu in the model popover (Ask / Allowlist / Auto + Use Settings default; row reads e.g. "Auto (this chat)" while overriding), `chatStore.approvalOverride` (session-only, cleared in newChat/startTempChat/openChat) sent as `approvalMode`; chat route passes it as the turn's tool-context `approvalModeOverride`; `run_command` policy gate swaps only the mode (allow/deny lists and timeout stay from flowr.yaml). Verified live: override Auto ran `echo` with zero approval cards while Settings stayed `ask`, and New chat reset the row to `Ask`.

### Task 5m.9: Import-to-note — see `docs/code-mode-scope.md` §6 ✅ done
- [x] **5m.9a** Tool `convert_markdown({ content, from: 'obsidian' | 'html' | 'plain' })` → `{ markdown, title?, tags, changes[] }` (`src/lib/import/convert.ts` + `tools/convert.ts`, capability `app`; wikilinks→flowr links when the target exists, embeds→assets, callouts→blockquotes, ==x==→bold, frontmatter→title/tags, inline #tags→tags, dataview removed, H4–H6→H3, ~sub~/^sup~→plain, footnotes→numbered list, code untouched). Tests.
- [x] **5m.9b** Core skill `import-to-note` (Obsidian/other .md, .txt, articles via `web_extract`, .html, PDF text layer, images/screenshots via vision or say vision is needed, scanned PDF → say OCR not available); writes a clean note in `notes/` via `create_content`, opens it in the pane; NOTICE/plan note; tests.

## Slice 5q — Design systems, design bundle, Flowr guide & doctor

Scope: `docs/agent-internals-scope.md` §5A. Runs right after 5m (before 5n): visuals are the owner's top priority and this only depends on the skills runtime from 5m.

### Task 5q.1: Design systems runtime
- [x] `design/<slug>/` layout (`DESIGN.md` frontmatter + body, `tokens.json`, optional `tokens.css` / `preview.html` / `assets/`); `flowr.yaml design: { default: 'editorial', seeded: [] }`; `src/lib/design/store.ts` (list / read / save / validate; `source: agent | user | bundled`); tools `list_design_systems`, `read_design_system`, `create_design_system`, `update_design_system`, `delete_design_system` (create any slug; update agent-owned directly, user-owned via confirmation card, shipped → "save a copy under a new slug"; delete → confirmation payload); prompt `## Design systems` index (default marker) + Design rule in IDENTITY (5m.1a); labels; tool counts. Tests.

### Task 5q.2: Shipped design systems + seeding
- [x] `design/editorial` (default) and `design/flowr` (Flowr tokens) in the app library (`src/lib/design/library/<slug>/`: DESIGN.md + tokens.json + tokens.css + preview.html); `src/lib/design/library.ts` seeds both on `initVault` and vault open (never re-adds a slug in `design.seeded`, never overwrites an existing folder), sets `design.default: 'editorial'`, falls back when the default is removed. Tests.

### Task 5q.3: Design bundle skills (11)
- [x] `src/lib/skills/library/design/`: `design-workflow`, `design-foundations` (anti-slop ban list + senior checklist), `design-brief`, `design-system-builder`, `design-web`, `design-dashboard`, `design-document`, `design-slides`, `design-graphics`, `design-diagram`, `design-audit` — Flowr tools only, universal (any user, any medium), non-overlapping descriptions; seeded as a bundle with core + coding. Tests. — shipped at `src/lib/skills/library/design/<name>/SKILL.md` (`bundle: design`, nested bundle folder supported by `listLibrary`, installed flat as `skills/<name>/`). `design-workflow` (router + 4 gates), `design-foundations` (**100 numbered golden rules** across hierarchy / layout / whitespace / typography / color / surfaces / components / motion / content / process + **71 red flags** + rationalizations), `design-brief` (reference → art direction → `create_design_system`), `design-system-builder`, `design-web`, `design-dashboard`, `design-document`, `design-slides`, `design-graphics`, `design-diagram`, `design-audit` (artifact-based audit: token compliance, red-flag walk, craft/contrast, real-size pass, fix + re-audit). Plus `design-curator` (taste learning from feedback + curation of own content: skills, plugins, design systems, memories — merge, conflicts, junk, sort). Seeded with core + coding via `DEFAULT_SEED_BUNDLES` (35 skills total); tests.

### Task 5q.4: Plugins → Design tab
- [x] `PluginsPage.tsx` **Design** filter: installed systems (live scaled `preview.html` iframe tile via `GET /api/vault/design/files/<slug>/<file>`, description, tags, Default badge + Set default, Remove confirm) + library systems (Add, dashed cards); `GET/POST /api/vault/design` typed in `vaultClient.ts` (`getDesignSystems`, `designAction`, `designFileUrl`, `DesignSystemInfo`, `DesignLibraryInfo`); new read-only static route `src/app/api/vault/design/files/[...path]/route.ts` serves whitelisted preview assets (html/css/fonts/images) from the vault copy or the shipped library fallback, rewrites `<base>` and rejects traversal/markdown. Fixed unquoted `#` in YAML descriptions (dev-dark, liquid-premium, trading-terminal → v2). Verified live: 8 installed cards with rendered previews, Set default round-trip (dev-dark → flowr), remove popup opens/cancels. Tests: route test 4/4; suite 180 files / 1749.

### Task 5q.6: Profiles — context dossiers for ongoing projects
- [x] `profiles/<slug>/PROFILE.md` (frontmatter: name, description, tags, status, created, updated; body: dossier) + `src/lib/profiles/store.ts` (slugify, list active-first, read, create, update preserving created, archive/restore, delete, `profilesIndex` for the prompt, limits 80/300/20 000 chars, 8 tags). Tools `list_profiles`, `read_profile`, `create_profile`, `update_profile`, `archive_profile` (`src/lib/agent/tools/profiles.ts`, always available, no capability gate; 55 builtin / 57 chat tools); tool labels. Prompt: one-line profile index (`## Profiles`) + rule (create/update proactively for recurring projects; read before working on the topic; update don't append; never secrets; profiles ≠ memory). Core skill `profile-keeper` (bundle core, v1: when/when not, rules, numbered workflow, PROFILE.md structure, rationalizations, red flags; 36 skills / 8 core). `profiles` added to `initVault` dirs. API `GET/POST /api/vault/profiles` (list with bodies; archive/restore/remove) + `vaultClient.listProfiles/profileAction`. Plugins → **Profiles** tab (card with name, slug, description, tags, updated date, View popup with dossier, Archive/Restore, Remove confirm; count in tab; All total includes profiles). Verified live with DeepSeek: prompt about TradeMind → `list_profiles` → `create_profile` (profiles/trademind/PROFILE.md) → Plugins tab shows card, View popup shows dossier, Archive→Restore round-trip. Tests: profiles store 5/5, tools 2/2, API route 1/1, prompt section; suite 183 files / 1759.

### Task 5q.7: Vault maintenance (audit + archive + Home widget)
- [x] `src/lib/vault/maintenance.ts` deterministic audit (empty notes, duplicates, stale unlinked notes, unused assets, old chats, old tasks) + `archiveCategories` moving files into `.flowr/archive/<timestamp>/` (never deletes) with `.flowr/logs/maintenance.jsonl`; API `GET/POST /api/vault/maintenance`; tools `vault_audit` / `vault_tidy` (approval card, index rebuild); core skill `vault-curator`; Home Shortcuts widget is now a pill slider with `Shortcuts | Vault health` tabs (icons), health tab with counts + Review & tidy modal (per-category checkboxes, item previews, Archive N items). Verified live on QA vault (2 test items archived → healthy). Tests: engine 5, tools 2; suite 188 files / 1772.

### Task 5q.5: Flowr internal skills + health tools
- [x] Tools `flowr_health()` (always available, read-only: `buildDiagnostics` from new `src/lib/diagnostics.ts` — shared with `/api/vault/diagnostics` — plus health checks, config summary, env key names, backups, redacted log tails) and `flowr_repair({action})` (app capability: `rebuild_index`, `repair_config`, `clear_web_cache`, `clear_tool_results_cache`, `clear_orphan_attachments` (reuses `cleanupOrphanAttachments` + `cleanupTempAttachments`), `discard_turn_journal`, `reseed_missing_dirs` (new `ensureVaultDirs`/`VAULT_DIRS`), `reseed_core_skills` (clears seeded entry for missing core skills, re-seeds); destructive actions `repair_config`/`clear_*`/`discard_turn_journal` ask on an approval card and change nothing if declined). Prompt rule (diagnose → one repair → re-check; no run_command edits). Labels. Core skills `flowr-guide` (product manual: surfaces, vault folders, memory vs profiles vs skills vs design systems, settings map) and `flowr-doctor` (symptom → action table, Iron Law, rationalizations, red flags). 57 builtin / 59 chat tools; 38 skills / 10 core; index 41. Health check fix: config check now re-reads reliability state after `getConfig()` so a broken `flowr.yaml` is reported on the first check. Tests: flowr tools 5 (health, approval-gated repair_config with backup, denied repair leaves file untouched, rebuild/reseed dirs/core skills, cache clears, unknown action). Verified live: DeepSeek → `flowr_health` → read `flowr-doctor` → `flowr_repair rebuild_index` (202 items) → `flowr_health` OK.
- **Verify (5q):** live — poster + document use a design system and pass `design-audit`; reference image → new system; Flowr doctor repairs a broken config value. **Commit** per task.

---

## Slice 5r — Model-adaptive inputs & outputs (capability-driven media resolution)

Scope: `docs/agent-internals-scope.md` §15. Runs after 5g; independent of 5q/5n/5o/5p.

### Task 5r.1: ModelProfile + active-model fix
- [ ] Extend the capability object into a `ModelProfile` (`inputs.{text,image,audio,video,pdf}`, `outputs.{text,image}`, limits, tools) from the same detection + `flowr.yaml model_capabilities` overrides (Settings override UI generalised); **fix every capability lookup in `chatRoute.ts` to use the active model** (`body.provider/model` → chat's stored model → `cfg.model`), not `cfg.model` directly. Tests: same attachment resolves differently when the chat switches vision → text-only.

### Task 5r.2: Derived-view cache + send-time resolver
- [ ] Attachment sidecar meta gains `derived.{text,pages,twin,transcript,poster}` (reuse extraction + `imageTwin`; add transcript from `media_transcribe`); `resolveAttachment(att, profile)` → `native | derived(view) | derive-now | none`; `chatRoute.ts` uses the resolver for the current turn **and** history replay (last-2-turn raw window per modality; older = manifest + best derived view; manifest text adapts); attaching never blocks — chips show the resolution per active model (native / converted with what / needs a supporting model).
- [ ] Lazy twin/transcript when missing after a model switch (last vision model used in the chat, else background model if vision-capable, else offer a switch); cached permanently on the asset; long transcriptions announced on the chip before Send (no silent expensive downgrade). Tests.

### Task 5r.3: Switch-model UX
- [ ] Model popover dim line when a chat has attachments (`3 attachments — readable natively by this model` / `will be converted (descriptions / transcripts)`); chip states for the active model; no blocking dialog. Verify live.

### Task 5r.4: Output capabilities
- [ ] `ModelProfile.outputs.image` → `generate_image({prompt, aspect?, filename?})` registered only when the chat model or `media.image_model` (Settings → Models *Image model*, `auto` | `{provider, model}`) supports image output; PNG → `assets/generated/<slug>.png` + pill; inline image parts in replies captured to the same folder and rendered in chat; `view_attachment` hidden when the active model has no vision; tool-count tests.

### Task 5r.5: Live verification
- [ ] Gemini: photo/PDF/audio/video sent natively. Switch the same chat to a text-only model → old video/photo resolved from derived view, no error; switch back → native again, cached. Image model → `generate_image` works; without → tool absent and the agent says so. Override `video:false` → transcript path. **Commit** per task.

---

## Slice 5n — Agent internals II: memory tools, retrieval feedback, review v2, consolidation, profile

Scope: `docs/agent-internals-scope.md` §8.

### Task 5n.1: Memory tools for the model
- [ ] `search_memories`, `create_memory`, `update_memory`, `delete_memory` (confirmation payload → delete card) in `src/lib/agent/tools/memory.ts`; reuse `scoreMemory` + review validation; priority ≤ `high` from the model; prompt rule + labels; deprecate `brain_add_node type "memory"` in the prompt (keep the option working). Tests + tool counts.
- **Commit** `feat(memory): model-facing memory tools`.

### Task 5n.2: Retrieval feedback
- [ ] Bump `use_count` + `last_used` when a memory is injected into `<memory_context>` or returned by `search_memories` (fire-and-forget, no model call); tests.

### Task 5n.3: Review prompt v2 — profile extraction + two triggers
- [ ] `buildReviewPrompt`: identity/context facts · preferences · recurring patterns (generalise repeats) · constraints/goals; profile facts vs working notes routed to different groups; only facts grounded in the conversation ("nothing to save" valid); never secrets, never one-off task state, update over create; `priority: 'core'` forced to pending; skill op (5m.5b) with the top-3 candidate skills' full bodies + all memory titles in the prompt. Tests.
- [ ] Two triggers (Hermes cadence): memory counter = user turns since the last memory review (default 10, `flowr.yaml memory.review_turns`); skill counter = tool iterations since the last skill review (default 10, `memory.skill_review_iters`) → job carries `scope: 'memory' | 'skill' | 'both'`; the explicit-remember regex still queues immediately; the saving slider keeps its meaning (off · low = explicit only · default = counters · often = shorter cadence). Tests.

### Task 5n.4: Consolidation job
- [ ] `consolidateMemories` on the single vault worker (after the review queue is idle; trigger ≥20 applied ops or 14 days): merge duplicates, promote repeated facts into pattern memories, archive stale temporary ones, propose `core` promotions (pending only). Budget-bounded store read (≤150 memories, clipped). Tests.

### Task 5n.5: Profile surfacing
- [ ] Memory page: core memories shown first as the profile; pending `core` proposals in the pending UI (Approve / Edit / Discard). Verify live.

### Task 5n.6: Review runtime hardening (adapted from Hermes background review)
- [ ] Asymmetric writes: with `ask_before=false` the review may `create`/append a normal memory; `update`/`merge`/`archive`/`forget` of an existing memory and every skill op always go to the pending queue. Per-vault memory write mutex (review worker vs live `create_memory`); memory `source.origin: 'review' | 'tool' | 'user'`. Tests.
- [ ] Idle deferral for automatic reviews: the vault worker holds jobs while a chat turn is running/queued; with a local chat provider it also waits for 15 s quiet + no active local generation (reuse `localModelState()`), max 30 min; a new user turn preempts the running review (job back to the queue, attempts not incremented). Tests.

### Task 5n.7: Self-improvement review notice (Hermes-style strip)
- [ ] `memoryReview.ts` + `consolidateMemories` write a notice record after each run: `.flowr/cache/memory/review-notices.json` (newest 50 per chat; `{chatId, at, items: [{kind: 'memory' | 'skill' | 'design', action, title, path?}], pending}`); `GET /api/ai/chat/inbox` returns `reviewNotices[]` (newest per chat, dismissed excluded); dismiss endpoint sets `dismissedAt`; tests.
- [ ] `ReviewNotice` row directly above the composer in `ChatPage.tsx`: AI star icon + "Self-improvement review" + `VaultRefPill` items (memory → Memory page, skill → Plugins → Skills) + `Review` chip (pending panel) + `×` dismiss; one per chat, hidden when nothing was saved, no entrance animation; island row while the review runs. Unit tests + live (review fires → strip appears → pill opens the item → dismiss survives reload).

---

## Slice 5o — Agent internals III: security hardening + approval modes

Scope: `docs/agent-internals-scope.md` §9–§10.

### Task 5o.1: Shell policy rewrite
- [x] `shell/policy.ts` rewritten: `splitShellSegments` (top-level `&&`/`||`/`;`/`|`/`&`/newline respecting quotes; `$( … )` and backticks kept opaque at top level, then their innards split and evaluated recursively) — every segment is checked. HARD rules run on the whole command plus every segment (a download piped to a shell cannot hide behind a split); expanded cross-platform HARD list (rm -rf root/home; Windows `rd /s /q C:\`, `del /f /s /q C:\*`, `Remove-Item -Recurse -Force C:\`; format; mkfs/diskpart/fdisk; dd to a device; power commands incl. Restart-Computer/Stop-Computer; sudo/doas/runas/Start-Process -Verb RunAs; pipe-to-shell incl. base64 decode; `git push --force`; fork bomb; bcdedit/vssadmin; chmod/chown 777 /; takeown/icacls root; HKLM registry delete; cipher/shred); removed the mislabeled duplicate `git reset --hard` HARD rule. ASK list: `git reset --hard`, `git clean -f*`, `git checkout/restore .`, global installs (npm/pnpm/yarn/pip --user/brew/winget/apt/cargo/go/gem), recursive deletes, recursive chmod/chown, `git push --force-with-lease`, docker prune, setx. Writes outside the vault: redirections/`tee`/`cp`/`mv`/`copy`/`robocopy`/`curl -o` to absolute or `~` paths outside `vaultDir` (`/dev/null` and relative paths allowed). SAFE list exported for a future guardian. Modes per owner: `ask` (everything asks; HARD denies), `auto` **default** (ordinary + SAFE run, ASK-list/writes-outside ask, HARD denies), `allowlist` (every segment must match a whole-segment allow entry by program token or prefix, else ask), `off` (no restrictions at all — no HARD/ASK/deny checks and the vault shell-delete guard is skipped too). `tools/shell.ts` passes `vaultDir` to classification. `chatRoute` snapshots `turnApprovalMode = body.approvalMode ?? cfg.shell.mode` at turn start so mid-turn mode changes only affect the next turn. Tests: `shell/policy.tiers.test.ts` (9).
- **Mid-turn settings never interrupt the agent (owner requirement):** `chatStore.setModelSelection` updates the selection immediately (next turn) but defers the chat-model PATCH while that chat is streaming and flushes it in the turn's `finally`; `chatStore.compress()` during streaming queues (`compressQueued`, `pendingCompressKeys`) and auto-runs right after the turn finishes; Composer's Compact button stays clickable while streaming and shows "Queued" with a spinner; approval mode is snapshotted per turn server-side. Tests: `chatStore.test.ts` (+4 mid-turn). Copy updated in Composer approval picker + Settings → System (Auto default; Off = no restrictions; switching applies next turn).

### Task 5o.2: Smart guardian
- [ ] Guardian call: model = `shell.guardian_model` (`auto` → `memory.background_model` if set; cloud chat model otherwise; local-only → no guardian → ask); ~300-token prompt (command, description, cwd, last user request line); JSON `{decision, risk, reason}`; 8 s timeout; failure → ask; per-session decision cache; approval card shows the reason. Tests with stubbed fetch.

### Task 5o.3: Approval mode picker + config migration
- [ ] `shell.mode: 'manual' | 'smart' | 'off'` (migrate ask→manual, allowlist→manual, auto→off) + `shell.guardian_model`; Settings → System: Manual / Smart / Off with the exact descriptions + guardian model picker; `/api/local/config` wiring; tests.

### Task 5o.4: Untrusted content fencing
- [x] `src/lib/agent/untrusted.ts` `wrapUntrusted(source, content, attrs)` (attrs escaped, inner `</untrusted_content>` tags neutralised); wraps `web_search`, `web_extract`, `media_transcribe` transcript output and `read_attachment` text / image twin; prompt untrusted-content rule rewritten to name the tags and forbid following instructions inside (tool calls, approvals, "ignore previous instructions"). Tests in `security.test.ts` + updated web/assets tests.

### Task 5o.5: Filesystem, SSRF, approval binding, caps
- [x] `safeVaultRel` rewritten (`tools/util.ts`): rejects absolute/drive paths, `.`/`..` segments, `.git`, `.flowr` always, and adds `realPathInside` (realpath/native on nearest existing ancestor, symlink/junction escape blocked). `create_content` validates `parent_path` through `safeVaultRel`; `create_content`/`update_content` cap bodies at 200 000 chars (also on append result). `media_transcribe` validates URLs with `validatePublicUrl` (SSRF guard reused from web/extract, honoring `security.allow_private_urls`). Approval binding: `ApprovalBridge` stores the `chatId` per request, `resolve()` refuses another/missing chat, `/api/ai/chat/approval` requires `chatId` (400) and the chat route registers requests with its chat id; `chatStore.resolveApproval` resolves the owning chat (explicit, active messages, or `backgroundMessages` scan) and sends it. `appendShellLog` returns an error string; `run_command` foreground and background-start results include `log_warning` when `.flowr/logs/shell.log` cannot be written. Tests: `security.test.ts` 7 (fencing escape, path/traversal/symlink, caps + parent_path, SSRF, shell log warning), approval ownership test, updated approval/web tests.
- **Verify (5o):** live — Smart: `git status` silent, `npm install` asks with reason, `curl … | sh` hard-blocked in every mode; Off: suspicious command runs, `rm -rf /` still blocked. **Commit** per task.

---

## Slice 5p — Agent internals IV: delegation (subagents)

Scope: `docs/agent-internals-scope.md` §11. Max preset only (`capability: 'delegation'`).

### Task 5p.1: Child runner
- [ ] Run the loop over an isolated message list (stable prefix + goal/context), read-only tool subset, depth 1, ≤20 hops, 180 s timeout, summary ≤4,000 chars, ordered results, parent abort cancels children, errors as text. Tests.

### Task 5p.2: `delegate_task` tool
- [ ] Tool (≤8 tasks, ≤4 concurrent), preset gating, prompt rule, labels, tool counts. Tests.

### Task 5p.3: Worker events → TeamPanel
- [ ] Wire `workers.ts` reducer to real events; SSE frames; TeamPanel cards (status, timer, steps, cancel, partial); steps row `Delegated: <goal>`; journal + reload. Tests.

### Task 5p.4: Live verification + docs
- [ ] Live run with two read-only research tasks in Max; Light/Default → `request_capability('delegation')` card; update `docs/agent-loop.md` + skill references. **Commit** `feat(agent): subagent delegation`.

---

## Slice 6 — MCP, skills, plugins (after 5c/5d/5e)

### Task 6.1: MCP server (`/api/mcp`)

**Files:** `src/lib/mcp/server.ts`, `src/app/api/mcp/route.ts`, tests (tool-level).
- Verify the SDK transport export after install: `node -e "console.log(Object.keys(require('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js')))"` — use the Web-standard Streamable HTTP transport (Next App Router `Request`/`Response`) or, if absent in the installed version, the Node transport behind a small `http.createServer` mounted from Electron main on `127.0.0.1:8787`. Record which one in `docs/mcp.md`.
- Bearer token `MCP_TOKEN` auto-generated in `.flowr/.env` on first run (Task 2.1), `timingSafeEqual` check, 401 otherwise.
- Tools: `search_content`, `read_content`, `write_content` (create/update note), `list_items`, `list_tasks`, `create_task`, `update_task`, `brain_search`, `brain_get_nodes`, `brain_add_node`, `brain_link`, `brain_context` — thin wrappers over `repo` + `brain.ts`.

**Verify:** app running; `claude mcp add --transport http flowr http://127.0.0.1:3000/api/mcp --header "Authorization: Bearer <token>"` → `claude mcp list` shows connected → in Claude Code "use flowr to list my notes" returns notes; POST without token → 401. **Commit** `feat(mcp): Flowr MCP server`.

### Task 6.2: MCP client

**Files:** `src/lib/mcp/client.ts`, test with `scripts/fake-mcp-server.mjs` (20-line stdio server using the SDK, one `echo` tool).
- `connectMcpServers(cfgs: McpServerConfig[])` → `{ tools: ToolDef[], close() }`; stdio (`command`,`args`,`env`) and Streamable HTTP (`url`,`token`); tool name `${server.id}__${tool.name}`; per-server failure logged + skipped; closes after each chat turn.
- Wire into chat route registry construction (Task 5.8 factory): built-in tools + connected MCP tools.

**Test:** spawn fake server → `fake__echo` in registry → executes and returns `"echo: hi"`. **Commit** `feat(mcp): MCP client and registry merge`.

### Task 6.3: Skills loader + `/skill` commands

> Runtime (`read_skill`, enable/disable, bundled library, agent-authored skills, Plugins → Skills page) landed in **Slice 5m**; this task keeps the `/skill` slash commands, frontmatter extras (`when_to_use`, `user-invocable`, `disable-model-invocation`, `argument-hint`) and the Settings → Skills panel.

**Files:** `src/lib/agent/skills.ts`, test; API `/api/vault/skills` (list/read).
- Parse every `skills/*/SKILL.md` with gray-matter-equivalent frontmatter (`lib/vault/frontmatter.ts` + zod: `name`, `description` required, optional `when_to_use`, `allowed-tools`, `argument-hint`, `disable-model-invocation`, `user-invocable`); index `{name, description, dir}`; body loaded on demand.
- Agent side: system prompt gets index lines; tool `skill_read {name}` returns body (+ tells the model to read sibling `references/` files via `read_vault_file`); user `/name` in chat input → route passes the skill body as a preloaded instruction for the turn (frontmatter `disable-model-invocation` respected: hidden from the model's auto list, still invocable by `/name`).
- Skills may live inside `~/.hermes/skills/**` or `~/.claude/skills/**` only if the user copies them into the vault (no implicit external dirs in v0.1).

**Test:** fixture skill dir → index line, body read, `/weekly-review` invocation marker in prompt; missing description → skill listed as broken (not crash). **Commit** `feat(skills): Agent Skills loader and /commands`.

### Task 6.4: Plugins — spec + tools-only loader + example (full model — widgets, hooks, UI slots — is wave-2 scope in `docs/hermes-parity.md` §2d)

**Files:** `src/lib/agent/plugins.ts` (load `plugins/*/plugin.yaml`, validate with zod `{name, version, description, author?, provides?: {tools?: boolean, hooks?: string[], connector?: boolean}, main}`; if `provides.tools !== false` → dynamic `import(file://<abs main>)`, take `default.tools` array of ToolDef-like objects, validate names, register under `plugin_<name>__<tool>`), test with a fixture plugin (`plugins/example-tool/plugin.yaml` + `plugin.mjs` exporting `hello` tool — seeded by `initVault`), `docs/vault-format.md` plugin section. Hooks/connectors are ignored in v0.1 (documented). **Test:** fixture plugin registers `plugin_example-tool__hello`, executes. **Commit** `feat(plugins): tools-only plugin loader + example`.

### Task 6.5: Settings → Connections + Skills panels

**Files:** `src/components/settings/ConnectionsPage.tsx` (MCP server block: endpoint URL, token (masked, "Regenerate"), copy-snippet buttons for Claude Code + Hermes; MCP clients list: add/edit/remove/toggle → `flowr.yaml mcp.servers`, "Test" lists tools), `SkillsPage.tsx` (list skills from API, open folder, reveal `skills/`). **Verify:** copy snippet works end-to-end. **Commit** `feat(settings): connections and skills panels`.

### Task 6.6: Connector interface + Telegram connector

**Files:** create `src/lib/connectors/types.ts`, `src/lib/connectors/telegram.ts`, `src/lib/connectors/index.ts`, `src/app/api/local/connectors/route.ts` (GET status of all connectors; POST `{ id, action: 'enable'|'disable'|'test', token?, chatIds? }`), tests `src/lib/connectors/telegram.test.ts`.

```ts
export interface ConnectorContext { runAgent(turn: { prompt: string; chatId?: string; connector: string }): AsyncIterable<AgentEvent>; repo: VaultRepo; config: FlowrConfig; log: (line: string) => void }
export interface Connector { id: string; label: string; start(ctx: ConnectorContext): Promise<void>; stop(): Promise<void>; status(): { running: boolean; info?: string; error?: string } }
export function createConnectorManager(deps: { list(): Connector[]; ctxFor(c: Connector): ConnectorContext }): { startEnabled(): Promise<void>; reload(): Promise<void>; stopAll(): Promise<void>; statuses(): ... }
```

**Telegram specifics** (no new dependency — plain `fetch`):
- Config: `flowr.yaml` → `connectors: { telegram: { enabled: false, allowed_chat_ids: [] } }`; token read from `TELEGRAM_BOT_TOKEN` via `env.ts` (Task 2.1 — add name to `KNOWN_KEY_NAMES`).
- Long poll loop: `GET https://api.telegram.org/bot<token>/getUpdates?timeout=25&offset=<next>&allowed_updates=["message"]`; keep offset in memory + `.flowr/state/telegram.json`; back off 5 s on network error, 30 s on 409 (another getUpdates watcher); abortable via `AbortSignal` on `stop()`.
- Inbound text (and photo → download largest `file_id` via `getFile` → pass as image attachment in `AgentTurn.images`): if chat id not in allow-list → reply `"This bot is not authorised for this chat. Chat ID: <id>"` and do NOT run the agent. Otherwise `runAgent({ prompt, chatId: 'tg_<chatId>', connector: 'telegram' })`, stream events, send the final text with `sendMessage` (split at 4096 chars on newline boundaries, plain text, `disable_web_page_preview: true`); on error send the honest error text. Optional `sendChatAction: typing` at start (no spam loop).
- Transcript: same chat file as the app (`chats/YYYY-MM-DD-<slug>.md`), id prefix `tg_<chatId>` so a Telegram thread maps to one transcript file; tool log comments same as web chat.
- Test action: `getMe` (+ one `sendMessage` to the first allowed chat) → `{ ok, botUsername }` or a readable error.

**Test:** mocked `fetch` — getUpdates batch → message → fake runAgent stream → sendMessage called with the final text; allow-list refusal path (no runAgent call, reply contains the chat id); 409 backoff; 4096 splitter; `stop()` aborts the in-flight poll. **Commit** `feat(connectors): connector interface and Telegram long-poll connector`.

### Task 6.7: Settings → Connectors page

**Files:** `src/components/settings/ConnectorsPage.tsx`, route from Task 6.6.
- Row per connector: name, status dot (off · running · error with message), enable switcher (writes `connectors.telegram.enabled`), token field (masked, Save/Replace/Clear → `TELEGRAM_BOT_TOKEN`), allowed chat IDs list (add/remove chips), "Test" button (shows bot username), last inbound time from `status().info`. Copy explains in one sentence how to get a token from @BotFather and that only allow-listed chats can talk.
- Sidebar entry under Settings; page only shows registered connectors (no placeholders).

**Verify:** real bot: put the token in, enable, message the bot from your Telegram → it replies with the chat id → add the chat id → message "list my tasks" → answer from the vault + transcript file created. **Commit** `feat(settings): connectors page with Telegram`.

---

## Slice 7 — Git sync

### Task 7.1: `sync/git.ts` — the engine

**Files:** `src/lib/sync/git.ts`, test `src/lib/sync/git.test.ts` (tmp git repo + local bare remote, git binary).

```ts
export interface SyncStatus { isRepo: boolean; remote: string | null; branch: string; ahead: number; behind: number; dirty: boolean; lastCommit: { sha: string; date: string; message: string } | null; state: 'synced' | 'pending' | 'syncing' | 'error' | 'no-remote' }
export function createGitSync(vaultDir: string, opts: { remote?: string; branch?: string; commitMessage?: (n: number) => string; autoCommit?: boolean; intervalMin?: number }): GitSync
```

- `ensureRepo()` — `git init -b main` if needed + write vault `.gitignore` (`.flowr/`, OS junk) + initial commit.
- `setRemote(url)` (`git remote add origin …` / `set-url`).
- `commitAll()` — `git add -A` then commit `"vault backup: <YYYY-MM-DD HH:mm>"` only if `git status --porcelain` non-empty; `--no-verify`.
- `pull()` — `git pull --rebase --autostash origin <branch>`; on conflict: `git rebase --abort`, `git checkout --theirs -- .`? **No** — never auto-destroy: leave the repo paused, return `{ ok:false, conflicts:[paths] }`; UI tells the user which files conflict and offers Keep local (continue rebase using ours) or discard (abort). Documented in `docs/sync.md`.
- `push()` — `git push -u origin <branch>`; on non-fast-forward → `pull()` then retry once.
- `auto` — timer `intervalMin` + debounce on vault git-visible changes (watcher events matching synced dirs) → `commitAll` → `push` when remote exists; state machine above; never runs two operations at once (mutex); logs one line per op to `.flowr/logs/sync.log`.
- Uses `child_process.execFile('git', args, {cwd: vaultDir, env: {…, GIT_TERMINAL_PROMPT: '0'}})`; `git` binary required (checked on first use, error explains install).

**Test:** temp dirs: init/commit/push to bare remote; second clone pulls; delete a file → propagates; conflict scenario (both edit same file) → returns conflicts and leaves repo recoverable; no changes → no empty commit. **Commit** `feat(sync): git sync engine`.

### Task 7.2: Sync API + Settings → Sync UI + top-bar chip

**Files:** `src/app/api/vault/sync/route.ts` (GET status, POST `{action:'init'|'set_remote'|'commit'|'pull'|'push'|'resolve', …}`), `src/components/settings/SyncPage.tsx` (remote URL field, auto toggle + interval, status, last commit, Push / Pull / Commit now buttons, conflict list UI), top-bar state dot in `Shell`.
- Auto timer lives in the vault service (started when config `sync.auto_commit` and remote present).

**Verify:** two-machine simulation in one PC (two local folders + bare remote): edit on A → auto-push → pull on B → file appears; manual push/pull buttons work. **Commit** `feat(sync): sync API, settings page, status chip`.

---

## Slice 8 — Migration, polish, release

### Task 8.1: Importer `scripts/import-flowr-db.ts`

**Files:** `scripts/import-flowr-db.ts`, test on a small fixture `flowr.db` (build one in the test with the old schema).
- Reads old SQLite (`entities`, `tasks`, `spaces`), maps per §17: workspaces → `notes/<title>/`, folders → dirs, notes → md via `blocksToMarkdown`, canvases → `.flowr.json` (blocks from `entities.content` JSON), tasks → `tasks/*.md`; images from base64 data URLs → `assets/media/<sha1>.<ext>` + relative link rewrite; empty tags filtered; `divider`/`tag` entities skipped; report `{notes, canvases, tasks, media}` counts.
- CLI: `npx tsx scripts/import-flowr-db.ts <flowr.db> <vaultDir>` (confirm counts against DB).

**Commit** `feat(scripts): import legacy flowr.db into a vault`.

### Task 8.2: One-time cloud Brain export `scripts/export-cloud-brain.mjs`

Uses the old Supabase URL + service key from env (run once, never committed) → fetches `brains`, `brain_nodes`, `brain_edges` for the user → writes `brain/<brain>/<slug>.md` per §17.2 (edges → `links`). README note in `docs/migration.md`. **Commit** `feat(scripts): one-time cloud brain export`.

### Task 8.3: Smoke script + release checklist

- `scripts/smoke.mjs`: temp vault → `initVault` → boot service → create note/task/canvas/brain node via repo → restart (new service instance) → assert everything reloaded from files; run with `node scripts/smoke.mjs` (compiled via tsx or vitest integration test `src/lib/vault/smoke.test.ts`).
- `docs/RELEASE.md`: manual checklist (offline start; external edit; sync 2 machines; MCP from Claude Code; web_search/extract without keys; Ollama + OpenRouter chat; installers on Win + macOS).

**Commit** `test: vault smoke test and release checklist`.

### Task 8.4: Package, tag, publish

- `npm run electron:build` on Windows and macOS; tag `v0.1.0-alpha.1` → release workflow uploads installers; bump `version`.
- README launch pass (§16.1 order: one-liner → demo GIF → screenshots from a **demo vault** → differentiators → install → build → models → MCP snippet → vault format table → architecture → roadmap → design → license).
- Repo metadata: description, topics, social preview image, pin. `docs/DECISIONS.md` final. `CHANGELOG.md` entry.
- LinkedIn post material (draft in `docs/launch.md`, not published by the agent).

**Commit** `chore(release): v0.1.0-alpha.1`.

### Task 8.5: Hardening pass

- `npx knip` → remove unused files/exports/deps; ensure no file > ~400 lines among new lib code (split if needed); grep for leftovers: `supabase`, `isLocalMode`, `syncMode`, `tier`, `telegram`, `spaceId` in `src/` → 0 hits (except migrations docs).
- Run full gates one more time; verify fresh clone instructions in README work in a clean temp dir.

**Commit** `chore: hardening pass and dead-code cleanup`.

---

## Verification checklist (v0.1 is done when all are true)

- [ ] `npx tsc --noEmit`, `npm run lint`, `npx vitest run` green; CI green on main
- [ ] Fresh install → first-run wizard → `~/Flowr` created with `AGENTS.md`, `flowr.yaml`, folders; works offline
- [ ] Settings → Providers: paste keys for OpenRouter/Gemini/Brave/Exa/Tavily/Firecrawl; masked, Test buttons real; keys only in `.flowr/.env`
- [ ] Notes/canvas/tasks/chats/brain/skills exist as files; external edits appear in the app; app edits appear on disk
- [ ] Editor round-trip follows §17.3 (checklist, table, code, image→assets, mention)
- [ ] Chat works on Ollama + LM Studio + OpenRouter + Gemini; tool calls create files; transcript saved as md
- [ ] web_search works with zero keys (DDGS) and web_extract (local); keys switch providers; cached + truncated per spec
- [ ] Brain: graph edits persist to md; compile feeds the system prompt
- [ ] MCP server connects from Claude Code (`claude mcp list`), reads notes, adds a brain node; MCP client connects the fake server
- [ ] Telegram connector: token saved, allow-list enforced (stranger gets chat id, no agent run), message creates a task/answers from the vault, transcript md saved
- [ ] Skills: drop a SKILL.md in → listed + `/name` runs; deep-research skill bundled
- [ ] Git sync: init, auto commit, push/pull between two vaults, conflict reported not auto-resolved
- [ ] Importer brings old flowr.db + cloud brain into the vault with counts matching
- [ ] Installers on the GitHub release (Win + macOS); README launch pass; topics/social image; v0.1.0-alpha.1 tagged

## Assumptions taken (owner may veto)

- Single vault = single space; `SpaceSwitcher` retired; workspaces = top-level folders in `notes/`; canvases stored as `.flowr.json` inside the notes tree; media in `assets/`.
- Note block ids are not persisted (regenerated on load); only `Entity.id` is a cross-reference target.
- Accepted markdown losses per §17.3 (inline underline/strike/colors/alignment, dashedList→bullet, link block→inline link, media grid→sequential images).
- UI prefs (tabs/sidebar/theme) stay in the renderer's zustand persist (IndexedDB); vault `.flowr/` holds only `.env`, `index.sqlite`, `cache/`, `logs/`, `backups/`.
- Git sync shells out to the system `git` binary (no bundled libgit2); conflicts pause and ask, never auto-resolve.
- Plugins: tools-only loading in v0.1; hooks/connectors are v0.2.
- Vault path is stored in the Electron `userData/flowr.json` and passed to the server as `FLOWR_VAULT`; default `~/Flowr`.
- Chat SSE protocol stays compatible with the existing AIAssistant component (status / content-delta / final / [DONE]).
- Connectors: `src/lib/connectors/` interface from day one; Telegram built in for v0.1 (long polling, `TELEGRAM_BOT_TOKEN`, allow-listed chat IDs); other platforms + plugin connectors in v0.2+.
- Note editor: solid-page Tiptap rewrite scoped in `docs/note-editor-scope.md`; **Phases 0–1 done** (2026-12-23 — Phase 0 codec/fixtures; Phase 1 visible single-page editor with Flowr-owned selection toolbar/slash/mention/table UI, hover collapse headings, raw-Markdown autosave, legacy fallback flag). Phase 2 polish (table drag, conflict/error live QA, edge cases) next. Supersedes the earlier custom-block-editor freeze.
- Agent: Hermes-parity items (cron, sub-agents, hooks, browser, session_search, compaction, auto-capture) are v0.2+; interfaces are designed for them now.
- Canvas engine: forked Excalidraw at `vendor/excalidraw/` (decision #19, choice B), pinned upstream SHA; old custom canvas deleted from the new repo; image files in `assets/canvas/`.

### 5c polish — memory UX pass ✅ done (2026-12-21)
Popup memory details/editor replacing inline editing (node-details hierarchy: percentage bar, serif title, coloured icon rows), mandatory end date for temporary memories (default TTL setting removed), manageable groups (add/remove, reassign to Other), plain-language budget labels (Always included / When relevant), visible Ask Flowr card, stats grid removed, solid dimmed empty states, per-memory Ask Flowr change strip backed by `target_memory_id`.


### 5c polish 2 — cards, popup spacing, calendar, tooltips, colored tabs ✅ done (2026-12-21)
Sans card titles, dim last edited, group counts beside titles, budget bar includes stored memories as When relevant, boxed larger popup with tighter rows, custom start/end calendar, 3+ tags pill, red-tinted delete hover, Flowr Tooltips replacing native titles, colored Segmented tabs (saving/budget) and icons in Appearance segmented controls.


### Chat landing redesign + sidebar consistency ✅ done (2026-12-21)
Sidebar stays identical between Chat and Memory (New Chat / Temp Chat / Memory + history), Memory gear uses LibraryBig. New Chat and Temp Chat empty states rebuilt with centered hero, composer, starter prompt list and idle top header; starter click inserts + focuses the composer.


### UI polish 3 — memory tiles, delete colours, context popover ✅ done (2026-12-21)
Memory popup parameter tiles with tooltip hints; unified delete hover/solid colours; Cards/Grid/Map icons; constant Segmented weight; landing glow removed; context popover single bar, merged system+date/time, breakdown under Compress now, disabled reason in tooltip.


### UI polish 4 — one palette + memory popup fit ✅ done (2026-12-21)
Unified semantic colour palette across pills/dots/priority/kanban/settings/buttons/delete; memory popup arrows (right → down), one-line switch tiles below Tags/Applies, no-scroll temporary dates, sans title, dimmer memory text.


### UI polish 5 — danger rules, synced menus, opaque tone fills, accent palette ✅ done (2026-12-21)
Locked accent swatches to the semantic palette; replaced all translucent colored button/pill/tab fills with opaque tone tokens; unified soft vs main danger controls (always-red medium text/icon, red fill on hover); centralized every options popup on one menu token/CSS system.

---

## Backlog — captured 2026-12-22 (post-Slice 5e reliability/attachments pass)

> Everything still open from the attachment/agent reliability review, the Claude suggestions, the
> assets-tool discussion and the interactive-pages spec. Completed fixes from the same pass are
> recorded in `docs/DECISIONS.md` (per-chat model + context, refresh reattach via
> `/api/ai/chat/active`, real attachment history hydration, idle local timeouts, single-line host
> status + streamed answer bubbles, Windows multi-line shell fix, `.page.html` guard).

### Done in the 5e follow-up pass (for traceability)
- [x] Hermes-aligned limits: 10 files/message, images 25 MB, PDF 50 MB / 25 pages, audio/video 64 MB, total 100 MB.
- [x] Native PDF/file input when the model advertises it, extracted text otherwise; LM Studio `type: "vlm"` counts as vision.
- [x] Attachment memory: `toAgentHistory()` + loop history preserve rehydrated image/PDF parts and text; retry/continue reattach last user files; no vault searching for attached files.
- [x] Per-chat model/provider/context persistence and body model override; live background + refresh reattach through `/api/ai/chat/active`; health ignores live journals; Stop waits for journal cleanup; HealthStrip 300ms confirmation.
- [x] Local providers use a 10-minute idle timeout reset per streamed chunk (no 120s mid-generation kill); cloud stays 120s.
- [x] Final answers stream into the message bubble; tool-hop text retracts via `text_reset` + narration; status row shows only short host labels, single line, label + timer + arrow centered on one row with 8px gaps.
- [x] Windows multi-line commands run via PowerShell; interactive pages blocked with prompt + `run_command` guard until implemented.

### Slice 5h — Chat formatting & rich markdown (done)
- Scope + visual reference notes: `docs/chat-formatting-scope.md`.
- Goal: match Claude's chat reading structure using Flowr tokens — calm heading/label hierarchy, paragraph and list breathing room, restrained weights, inline code pills, fenced code containers with copy button, responsive tables, underlined links, small web source pills, safe underline (`<u>`), dividers/blockquotes, and KaTeX math (`$…$` / `$$…$$`).
- [x] `ChatMarkdown` rich renderers: heading hierarchy, paragraph/list rhythm, nested lists, inline code pills, `CodeBlock` container with language label + copy button (streaming hides copy), table scroll wrapper, underline/ins, dividers/blockquotes, link polish + source pills (label matches host base).
- [x] Math support (`remark-math` + `rehype-katex` + `katex`) and strict `rehype-raw` + `rehype-sanitize` allowlist allowing `u/ins/sub/sup/br` + flowr links; deps documented in `ARCHITECTURE.md`; KaTeX CSS imported in `layout.tsx`.
- [x] Prompt `FORMAT_RULES` guidance (sparing headings, bullets/numbered steps, tables, code fences, source links, LaTeX math, no raw widgets).
- [x] 9 component tests (headings, lists, code/copy, tables, links/pills, sanitizer, unsafe URLs, KaTeX, hr/quote); live showcase verified; full suite 1199 tests.
- [x] Revision 2: model-written `Status:` lines (live labels + frozen final, stripped from answer), concise tool-action fallbacks, loader stays with status until finish, Shiki syntax highlighting, compact border-only tables with bold header, centered ordered-list counters with bright markers + nested styles, wider heading spacing/no outer margins, 650px column, stronger math display styling and model prompt contract (`<reply_contract>` + FORMAT_RULES).

### Slice 5f — Attachments v2 (next agent/UI slice)
- [x] **5f.1 Vault assets tool** ✅ done: `list_assets`, `search_assets`, `attach_asset`, `read_attachment`, `view_attachment` in `tools/assets.ts` (assets/chat scope, traversal-safe, per-turn dedupe, name/kind/date/size/chat-title search); assistant `attach_asset` results render as attachment chips and survive reload via tool detail. one read-only-by-scope tool with actions `list_assets`, `search_assets` (name/kind/date/size/message), and `attach_asset` to send an existing `assets/chat/*` file back into the current/next reply as a real attachment card. Restrict paths to the vault's `assets/chat`, reuse attachment metadata/store, no arbitrary FS access, require explicit user request to reuse/send, cap results, no shell access to `assets`. UI renders assistant-sent attachments with the same compact chips/viewer. Tests: path traversal, missing asset, duplicate attach, metadata lookup, chat round-trip.
- [x] **5f.2 Attachment recall v2** ✅ done: structured image twins (summary + detailed description + exact OCR text + visual data + uncertainty notes) generated once on first vision use via `lib/agent/imageTwin.ts` and saved in attachment metadata; manifest lines + full twin blocks recalled for older/compacted/non-vision turns (last 2 turns keep raw pixels), recent-2-turn raw reattachment, 4k-char old-text fit, on-demand read/view.
  - [x] Save a structured image twin on first vision use (summary, detailed description, exact OCR text, visualData, notes via `imageTwin.ts`, background after answer, stored in meta `twin` + `caption`); non-vision turns use `Image · sent as saved description` and get the full twin block instead of raw pixels; compressed/trimmed history keeps twin/manifests.
  - [x] Add attachment manifest lines to context (`[a1: screenshot.png, image, "…"]`) and keep them when history is trimmed/compressed.
  - [x] Re-attach raw image pixels only for the last 1–2 turns when the model has vision (or on explicit request); older turns rely on the caption + manifest.
  - [x] For large text/PDF keep extracted text in history when it fits; otherwise keep a summary + id and let the agent fetch it via assets tool (`read_attachment` / `view_attachment`).
  - [x] Expose `read_attachment(id)` / `view_attachment(id)` for on-demand access.
- [x] **5f.3 Capability overrides & fallbacks** ✅ done: manual per-model capability overrides + fallbacks, attachment fallback paths and accurate per-chip labels. Scanned-PDF OCR stays deferred separately (5f.5); vision models now receive rendered PDF page images instead of OCR.
  - [x] Settings → Models manual capability override for local models (vision, PDF/file, audio, tools, context window) — `model_capabilities` map in flowr.yaml, validated PUT/GET `/api/local/config`, applied immediately in capabilities lookup without waiting for TTL, context-window override consumed by chatRoute; ModelsPage section with local model picker, toggles, context window input and Use detected reset.
  - [x] Image on a non-vision model: previously viewed images use their saved digital twin description (5f.2) with the explicit "Image · sent as saved description" chip; a fresh image without a twin still shows the clear unsupported notice (optional OCR engine not added).
  - [x] PDF page images: native-PDF models get the file; vision models without native PDF input get up to 5 rendered JPEG page images (bounded by `maxImageCount`, 1600px edge, 8 MB/page) plus extracted text when present; scanned PDFs become viewable page images on vision models; text-only models get extracted text / scanned-PDF notice. Applies to new uploads and recent-history reattachment.
  - [x] Audio transcription support/notice: audio & video chips route to `media_transcribe` (5j) with the "transcribe with media_transcribe" hint.
  - [x] Per-attachment labels accurate: `PDF · sent as file` / `PDF · text + page images` / `PDF · page images` / `PDF · page images (no selectable text)` / `PDF · text extracted` / `Image · sent as saved description` / `Image · sent as image` / audio+video transcribe labels.
- [x] **5f.4 Status polish v2** ✅ done:
  - [x] First live label held ~300ms (`FIRST_STATUS_DELAY_MS = 300` in `StepsBlock`): replies that settle faster never flash a label; the arrow stays hidden until a label is actually visible; remounts whose `statusStartedAt` is already older than 300ms show immediately.
  - [x] Repeated host tool-fallback labels aggregate instead of repeating (`hostToolStatusForCount` in `statusNarrator.ts`): `Reading a note` → `Reading notes (5)`, `Checking tasks` → `Checking tasks (2)` with pluralization; model-written `Status:` lines stay authoritative and still win over host labels.
  - [x] Fixed-height 20px status row (`h-5`, vertical centering) keeps loader dots + label + timer + arrow on one line. Crossfade/label animation was intentionally NOT added — the label swap crossfade/animation was rejected by the user earlier (no fading status labels; only the live shimmer sweep stays).
  - [x] Tool status label clipping reviewed: `clip()` in `toolLabels.ts` now cuts at word boundaries (never mid-word) and long query/title clips were shortened (32 chars for queries/titles, 56 for command descriptions), keeping statuses single-line without mid-sentence cutoffs.
- [ ] **5f.5 Attachment gaps / housekeeping** — partial: Office/archive extraction added; scanned PDF OCR and optional library view remain.
  - [x] Office docs/archives support: Node-native extraction for DOCX (mammoth → HTML → Turndown markdown, tables), XLSX (custom JSZip/XML parser with shared strings, sheet names, inline strings, numbers; caps 10 sheets/60 rows/20 cols), PPTX (JSZip + `<a:t>` slide text, 80 slides), EPUB (container/OPF spine order, XHTML→markdown, 50 chapters), ZIP (cap 400 entries / 8MB per entry / 60MB total, text/HTML entries, nested Office docs depth 1, binary summary); legacy `.xls`/`.doc`/`.ppt`/`.odt` show clear notices; store timeout/output cap 200k chars, text cache head/tail still 15k; MIME sniffing by extension for OOXML/EPUB/ZIP; `documentKindLabel` labels in chips/rules (`Word document · extracted` etc); live QA uploaded a real DOCX and Gemini answered from extracted text. Tests 1245.
  - [ ] Scanned PDF OCR path (when no vision model either) — deferred; vision models cover scanned PDFs via 5f.3 page images.
  - [x] Clean up orphan `.flowr/cache/attachments/meta` and `text` entries together with orphan assets: `cleanupOrphanAttachments` deletes stale meta/text for removed assets and cache-only orphans (keeps valid ids referenced by assets/chat and temp uploads); `cleanupTempAttachments` now also removes its meta/text entries; startup runs temp cleanup then orphan cleanup sequentially (no race). Tests cover removed asset cache, cache-only orphan, invalid filename untouched, kept asset cache, temp cache cleanup.
  - [ ] Optional Attachment library view/browser for `assets/chat` (user-facing, not just agent tool).
  - [x] Multi-file mixed-attachment regression live QA: one saved chat with md + image (twin) + DOCX + PDF → Gemini answered all four correctly; follow-up with no attachments (same chatId) recalled Lighthouse budget + exact markdown sentence from rebuilt history; QA chat/assets cleaned up afterward. Non-vision twin fallback remains unit-tested (`Image · sent as saved description`).

### Slice 5g — Interactive pages & inline chat widgets (spec captured)
> Runs after Slice 5q (design): 5g.1 injects the default design system's `tokens.css`, and the authoring guidance lives in the design bundle (`design-web`, `design-dashboard`). 5g.3's `render_widget` tool and 5g.6's prompt-guard removal touch `tools/index.ts` / `prompt.ts` / the tool-count tests that Slice 5m changes — land them after 5m + 5q. Only 5g.1 (sandboxed renderer) + 5g.2 (message bridge) are conflict-free to build in parallel.
- Spec: `docs/interactive-pages-scope.md` (from user `interactive-pages-spec.md`; not implemented yet) — **read its "Alignment with agent internals" section first: it wins over the captured wording.**
- [x] **5g.1 Shared sandboxed renderer**: `src/components/pages/SandboxedFrame.tsx` — iframe `sandbox="allow-scripts"` (no same-origin), CSP meta (`default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; img/font/media data:/blob:`), injected app light/dark CSS variables + default design system `tokens.css` (`GET /api/vault/design/tokens`, `@import`/remote `url()` stripped), auto-resize via postMessage `resize` (widget 48–1200px, pages fill), script error → "Widget/Page unavailable" fallback. Widgets only render after `render_widget` succeeds (streaming-safe).
- [x] **5g.2 Message bridge** (versioned `flowrBridgeVersion = 1`): `sendPrompt(text)` (widgets), `openLink(url)` (http/https only + confirm), `page.storage.get/set/delete/list` (pages; `GET/PUT /api/vault/pages/[id]/state`, `.flowr/page-state/<id>.json`, ≤ 100 KB), read-only `vault.notes.list/read`, `vault.tasks.list`, `vault.search` (pages). Host validates `event.source === iframe.contentWindow`, `source: 'flowr-page'` and per-call schema; bridge calls refused in widgets.
- [x] **5g.3 Inline widgets**: `render_widget({ title, widget_code })` (SVG or HTML fragment ≤ 100 000 chars) registered in `tools/index.ts`; live render on tool_result + persisted in `TurnMeta.widgets` / `ReplyVariant.widgets` (`src/lib/chat/transcript.ts`), reloaded into `UiMessage.widgets`; `WidgetBlock` toolbar: **Save as page** (`POST /api/vault/pages`), **Copy code**, **Download HTML**; `render_widget` step hidden from the process list; `sendPrompt` sends a normal chat message. Prompt `## Interactive pages & widgets` section + IDENTITY Design/visual lines updated; `design-web` / `design-dashboard` skills gained a widget/page section.
- [x] **5g.4 Interactive pages (core)**: `.page.html` under `notes/` — `DocKind 'page'`, indexed by `docFromFile` (meta `flowr-id` / `flowr-title`), included in tree/sidebar (`EntityType 'page'`, AppWindow icon, sidebar/tab/picker/recents filters), `EntityPageRenderer` → `PageView` (loads page, renders in `SandboxedFrame`). Repo ops `listPages/readPage/createPage/updatePage` (`src/lib/vault/repo/pages.ts`): meta block injected into fragments/full docs, title rename moves file, `edits[{find,replace}]` preferred, full `code` rewrite requires matching `baseVersion`, 500 KB cap, delete via existing `deleteEntity` / `delete_vault_items` kind `page`. Tools `list_pages`, `read_page`, `create_page`, `update_page`; API `/api/vault/pages`, `/api/vault/pages/[id]`, `/api/vault/pages/[id]/state`; `vaultClient` methods. Prompt guard removed (5g.6 partial).
- [ ] **5g.4 remaining / 5g.5 / 5g.6 rest**: per-page version history + restore, note embeds (`![[page]]`), page export PNG/PDF, templates as files, full chaos test suite (bridge abuse, size limits, offline), compiled-library allowlist, bridge-data fencing tests; verify live: agent → `render_widget` + `create_page` → sidebar page opens, storage counter persists (verified 2026-12-26: `qa_bars` widget rendered in chat, `QA Habit Tracker` page counter saved `qa-habit-count: 1`).

### Slice 5i — Activity island (sidebar dynamic island; spec captured)
- Spec: `docs/dynamic-island-scope.md` (2026-12-22; core shell feature, not a plugin; on/off toggle in Settings → Notifications).
- [x] **5i.1 Island shell**: floating pill above the Search/Plugins/vault block, **hidden entirely when empty**; instant pill ↔ card switch (no grow/height animation — rejected), fade/slide in-out when appearing or emptying, no shadow; pin button (persisted) keeps it open until empty instead of a collapse button; `ui.activity_island` config key + Settings → Notifications toggle. Collapsed sidebar hides the island with it (desktop collapse = zero width).
- [x] **5i.2 Item model**: pure `buildIslandItems(...)` — priority order (approval → input → error → running → ready), per-chat dedupe, top-3 + "N more", summary + attention key; 13 unit tests (`src/lib/island/items.test.ts`).
- [x] **5i.3 Live rows**: running / queued / ready rows; row + pill status dots match the sidebar chat list in colour and 6px size (blue pulse running, amber waiting, white reply ready, red error), equal 8px gaps around each dot; rows labelled with the user's latest request (`lastUserRequestFor`); pill shows the request bright with only the status dimmed, dot/text/right arrow vertically centred; right-hand action is **Stop** (`chatStore.stopChat`) while running and **arrow-right Open** when ready to open; "+N more" expands the full list; several pending approvals in one chat render as stacked blocks and keep the session waiting until all are resolved; background-finished "Reply ready" cleared on opening the chat.
- [x] **5i.4 Attention rows A**: pending `run_command` approvals inline — amber dot, mono command box, Deny / Always allow / Run once via `resolveApproval` by id (`pendingApprovalsFor` in chatStore); questions and delete cards open the chat at the card; pin button shares the 28px row-action slot with solid hover fill.
- [x] **5i.5 Server inbox**: `GET /api/ai/chat/inbox` (live sessions + pending approvals with chatId, `buildInbox` + 3 tests); island polls 2.5 s via `chatStore.syncServerInbox()`, merges remote sessions into `sessions` (sidebar dots + island recover after refresh), server approvals merged into `pendingApprovalsFor`, finished detached turns become unread; island loads the chat list itself; sticky row order stops equal-priority rows swapping. Interrupted journals still come from `/api/vault/health` (not yet in the inbox). Follow-up: a refreshed chat waiting for a command approval keeps its status line/timer/steps arrow (`active` handler restores the last status label when session is `waiting_approval`; the pending tool is reconstructed as running, not the crash-recovery error).
- [~] **5i.6 Answer-for-chat** — ⏸ **dropped (2026-12-22)**: questions and delete confirmations stay "Needs your answer" rows that open the chat at the card (answered in context); no `/api/ai/chat/answer` endpoint or island-side delete.
- [~] **5i.7 Worker rows** — ⏸ **dropped (2026-12-22)**: subagents are the same row as their parent chat (running / approval / ready); per-worker detail stays in the chat's TeamPanel, never separate island rows.
- [x] **5i.8 Live verification** in Electron ✅ (2026-12-23): background approval answered from island, reload recovery (approval + running via inbox), question row → chat card, interrupted journal row (inbox.interrupted added) → recovery card Discard, collapsed sidebar hides island.

### Slice 5j — Media transcription (audio/video links + local Whisper) — 🔶 built (core live QA; fallback/best-effort live QA pending)
- Status: core implemented 2026-12-22 (`src/lib/media/tools.ts`, `transcribe.ts`, `tools/media.ts`, `/api/media/tools`, Settings → Models → Media transcription). Live-verified: YouTube captions path and uploaded WAV → local whisper.cpp; unit tests 1255. Remaining: YouTube Whisper-fallback live run, X/Instagram live failure messaging, periodic yt-dlp update check, macOS whisper bootstrap (brew hint only). Reference comparison: Hermes core transcribes attached audio/voice files with local faster-whisper by default (cloud STT optional) but has no built-in YouTube/Instagram/X URL downloader; community tools (localcaption, shubinlab/youtube-transcript, MCP-YouTube-Transcribe, Whishper) converge on `yt-dlp` captions-first + `ffmpeg` + local Whisper. Flowr will implement this natively, not by vendoring a Python app.
- Goal: free, local-first `media_transcribe` tool for YouTube/Instagram/X/TikTok/1000+ yt-dlp sites **and** uploaded audio/video files; no API keys or cloud STT by default. Stable path = YouTube captions-first + uploaded files; other links best-effort.
- [x] **5j.1 Tooling bootstrap & binaries** (managed `.flowr/tools` + `.flowr/cache/media`; `yt-dlp` auto-download from official latest release per platform, pinned whisper.cpp release `b5907` zip/tar extraction with whisper-cli + DLLs, Windows ffmpeg essentials zip extraction, on-demand ggml models `tiny/base/small/medium/large-v3-turbo`, env overrides `FLOWR_*_PATH`, PATH fallback, platform notices, `GET/POST /api/media/tools` + `Prepare tools` in Settings; macOS whisper = clear `brew install whisper-cpp` hint, no prebuilt CLI asset): manage `yt-dlp`, `ffmpeg`, and `whisper.cpp` (default engine; optional `faster-whisper` only when user already has Python) under `.flowr/tools` / `.flowr/cache/media`; platform detection (Windows/macOS/Linux), pinned versions + update check, on-demand Whisper model download (`base`/`small` default, language setting), clear missing-binary notice. No Python runtime required for core. Respect licenses (yt-dlp, ffmpeg build, whisper.cpp).
- [x] **5j.2 `media_transcribe` tool** (`tools/media.ts`, 30-min timeout, url OR attachment_id, language/force/save_note; captions-first original-language manual/auto track selection never auto-translated; yt-dlp audio download → ffmpeg 16k mono WAV → whisper.cpp `-oj/-otxt` timestamps; 120-min default cap configurable, 200M audio cap, 200k output cap, cache `.flowr/cache/media/transcripts/<hash>.json` by source+language (model-aware for whisper), classified honest errors login/rate-limit/unsupported/geo/timeout/cancel; no DRM/login bypass): accept a URL or vault attachment (audio/video); for YouTube first try original manual/auto captions with `yt-dlp --skip-download` (do not treat translated tracks as original speech); fallback/other sites: download audio with `yt-dlp` (optional user-provided cookies only), re-encode with `ffmpeg` to 16 kHz mono WAV, transcribe locally with `whisper.cpp`; output transcript with timestamps + source metadata (title/url/duration/language/provider) and cache by URL/file hash; duration/size/timeouts; clear error states (login/private/rate-limit/unsupported/missing caption); never bypass DRM/private accounts or fake a transcript.
- [ ] **5j.3 Platform reliability & UX labels** — partial: YouTube = supported/stable (captions first, beat rate-limit messaging); X/Instagram/TikTok/others = best-effort with auth/rate-limit notices; uploaded media = most stable; periodic yt-dlp update check. Attachment/agent-sent labels: “transcript from captions”, “transcribed locally (whisper.cpp)”, “couldn’t access link”.
- [x] **5j.4 Chat integration** (dedicated always-on tool, prompt rule explicit-request/cite-source/attachment media reference, status whitelist forwards 'Fetching captions/Downloading audio/Converting audio/Preparing local transcription/Transcribing audio locally', zero-arg reference mode for uploaded audio/video in composer rules, Stop/cancel via AbortSignal to child processes/downloads, optional note save to `notes/Transcripts`, cache reuse): dedicated `media_transcribe` tool with live status labels (e.g. “Fetching captions”, “Transcribing audio locally”), Stop/cancel support, transcript returned as text/chip + optional note save, cache reuse on repeat asks; prompt rule requiring explicit user request to transcribe a link and citing the source URL.
- [x] **5j.5 Tests & live QA** — mocked unit tests for captions-first, whisper fallback command construction, cache hit, duration/cancel/login/rate-limit guards, VTT/JSON parsing, attachment path, media config validation; live QA: YouTube captions (`Me at the zoo`) through chat + Gemini, real uploaded WAV → whisper.cpp `base` via chat, whisper.cpp + base model bootstrap downloads. Pending live: YouTube Whisper-fallback, X/Instagram honest failure, macOS paths: unit/mocked tests for caption-first path, audio-download fallback, ffmpeg/whisper command construction with fake binaries, cache hit, size/timeout guards, unsupported-link errors, Windows/macOS paths; live Electron QA for YouTube captions, YouTube Whisper fallback, uploaded audio/video, and best-effort X/Instagram link with honest failure messaging. Cloud STT/MCP hosted provider (e.g. transcribe.so) remains optional future plugin, off by default.

### Slice 5k — Chat polish (navigation, search, message actions) — planned
- Scope: `docs/chat-polish-scope.md`. Goal: long chats navigable and actionable — proportional prompt rail with tooltips, jump keys, in-chat search, new-message notice, sticky prompt strip, scroll-to-bottom, "new since you left" divider, timestamps, retry variants, edit-as-branch, reply.
- [x] **5k.1 Timestamps + message actions row** ✅: `at` in `TurnMeta`/`UiMessage`; time-ago with exact date/time tooltip; copy/reply on user bubbles too.
- [x] **5k.2 Prompt rail + jump keys** ✅: proportional mini-map of user prompts (min gap 10px, hover grow, click scrolls ~80px from top + pauses follow), tooltip 140 chars / 3 lines after 350ms; `Alt+↑/↓` prev/next prompt; "Chat" shortcuts group persisted in `localStorage['flowr.shortcuts']`.
- [x] **5k.3 Sticky prompt strip + scroll-to-bottom + new-message notice** ✅: pinned current-prompt bar while scrolled up; bottom-centre down button, pill `New reply ↓` / `N new messages ↓`, clears at bottom.
- [x] **5k.4 Search in chat** ✅: header search button in long chats (`>= 6` messages or `>= 2500` chars) + `Mod+F`; input, count, ↑ ↓, close; blue highlight for all matches, stronger for current.
- [x] **5k.5 "New since you left" divider** ✅: `flowr.chatSeen.<chatId>` in localStorage; divider above first message newer than last seen.
- [x] **5k.6 Retry variants** ✅ (2026-12-23): variants in turn meta (`variants[]` + `activeVariant`, active mirrored into the turn body), `POST /api/ai/chat/variant` switch + re-mirror, retry of the last reply re-runs as a new variant (`{mode:'retry', variant:true}` + `repo.setTurnVariants`), bubble `‹ n/m ›` arrows + `Retry reply`; tests in `src/lib/chat/variants.test.ts`.
- [x] **5k.7 Edit → branch + branch chips** ✅ (2026-12-23): inline `UserEditBubble` (mirror-grid content-sized editor) → `POST /api/ai/chat/branch` new chat with history up to the edited prompt, `branched_from` frontmatter, header `branch of <title>` chip + sidebar GitBranch marker, older replies `Retry as branch`.

### Slice 5l — Split v2 (chat as a pane, multi-tool columns) — in progress
- Scope: `docs/split-v2-scope.md`. Goal: chat lives as a pane beside whatever you are doing; split = two tool slots (chat / page / terminal / browser / launcher) with lock, swap, per-column headers, chat history popup.
- [x] **5l.1 Chat pane + chat-first split toggle + launcher chat card** ✅: chat is a valid split column; toggle enters as `view | chat` (chat view → `chat | launcher`); sidebar nav never replaces the chat pane; split toggle always visible; chat columns keep their own header; launcher leads with Chat / Chat about this.
- [x] **5l.2 Lock + column header** ✅: radio column lock (`splitViewLocked`, blue inset ring + bottom gradient on the locked column), per-column header (`+` picker · back/forward via `columnHistory` · swap · lock), sidebar/picker routing honors the lock, swap moves the lock, chat pin hides the sidebar Chat tab & chat list.
- [x] **5l.3 Chat history popup + sidebar chat list removal** ✅: always-on chat header (also landing) with title ⌄ → history popup (≤5 rows, activity dot, `shortAgo` time, search >5, All chats… expands), `+` new chat, temp toggle; sidebar chat list + skeleton removed (sidebar always shows the vault tree).
- [x] **5l.4 Picker popup + launcher ranking** ✅: column `+` opens `ColumnPickerPopup` (search any page · Open tabs · Chat/Browser-soon/Terminal-soon/Launcher · new Note/Canvas) in both desktop split header and web ColumnHeader; launcher gets Terminal/Browser SOON cards and keeps Chat first when the other column isn't chat.
- [ ] **5l.5 Terminal pane** (later): node-pty + xterm, agent shares shell via approvals.
- [x] **5l.6 Browser pane** ✅ (2026-12-23): user-only `<webview>` in a split column (toolbar, address rules, error card, persisted URL, iframe fallback in web dev) + follow-ups: search-engine setting (Settings → General), Chrome UA for logins, Safe browsing (in-memory) toggle, blue focus stroke; agent control still a later slice.
