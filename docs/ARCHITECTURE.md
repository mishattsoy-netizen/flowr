# Architecture

Flowr Local is a desktop app built from three processes and one rule: **the vault folder is the database**.

```
Electron main (window, updater, PDF export, reveal in file manager)
        └─ forks ── Next.js server (the ONE writer process)
                       ├─ src/lib/vault   files, parse, index, watch   (owner of the vault)
                       ├─ src/lib/agent   engine loop, models, tools, web, skills
                       ├─ src/lib/mcp     server (/api/mcp) + client
                       ├─ src/lib/sync    git engine (shells out to `git`)
                       └─ /api/*          the only door for the renderer
        renderer (React 19 + Zustand)  ──  HTTP + SSE  ──  ↴
```

- **Renderer** (`src/app`, `src/components`, `src/data`) never touches the filesystem or the keys. It hydrates the store from `GET /api/vault`, sends mutations through `src/data/vaultClient.ts`, and applies watcher events from `GET /api/vault/events` (SSE).
- **Server** owns everything else. One `service.ts` singleton wires `writer → files → watcher → index`, and every feature (note editor, canvas, tasks, brain, chats, agent, MCP, sync) calls the `repo` functions on top of it.
- **Write path** is unique: `lib/vault/writer.ts` (debounced per path, atomic tmp+rename, records self-writes so the watcher ignores echoes). No other module may call `fs.writeFile` on the vault.
- **Index** (`<vault>/.flowr/index.sqlite`, FTS5) is disposable: delete it and it rebuilds from disk.
- **Secrets** live only in `<vault>/.flowr/.env` (via `lib/vault/env.ts`). APIs return `{ configured, last4 }`, never the value.

Full format contract: `docs/vault-format.md`. Design rationale: `docs/mvp.md`. Task list: `docs/plan-v0.1.md`.

## Where new code goes

| Layer | Location | May import | Never |
|---|---|---|---|
| Routes/pages | `src/app` | everything below | — |
| Components | `src/components` | `data`, `lib/*` (types/helpers), hooks | `lib/vault` fs functions, `electron`, `process.env` keys |
| Data | `src/data` (`store.ts`, `vaultClient.ts`) | `lib/*` types | `fs`, `electron` directly |
| Vault | `src/lib/vault` | node stdlib, `yaml`, `zod`, `chokidar`, `better-sqlite3` | React, Next, `src/components`, `src/app` |
| Agent | `src/lib/agent` | `lib/vault`, `lib/mcp`, node stdlib, `fetch` | React, Next |
| MCP / Sync | `src/lib/mcp`, `src/lib/sync` | node stdlib, SDKs | React, Next |
| Canvas engine (fork) | `vendor/excalidraw/packages/{element,math,common,utils,excalidraw}` | its own runtime deps listed in its package.json files | `src/app`, `src/components`, `src/data` — UI wrappers live in `src/components/canvas` |
| Electron | `electron/` | Electron, Node | app code |

Rules: `src/lib/*` never imports from `components/` or `app/`. UI never imports from `src/lib/vault/*` runtime modules (types only) — go through `data/vaultClient.ts`.

## Approved dependencies

Inherited and kept: next, react, react-dom, zustand, better-sqlite3, electron, tailwindcss (v4), vitest, plus UI libs already used by surviving components (check `package.json` after Slice 0 cleanup).

Added for Flowr Local (all free, all used in `lib/` layers only):

| Package | Why |
|---|---|
| `zod` | single source of truth for vault schemas (`lib/vault/schemas.ts`); TS types derived |
| `yaml` | frontmatter + `flowr.yaml` parse/serialize (block styles, round-trip safe) |
| `chokidar` | cross-platform file watcher for the vault |
| `linkedom` | DOM parse for inline HTML ↔ markdown (`noteFormat.ts`) and Readability input |
| `@mozilla/readability` | web_extract main-article extraction |
| `turndown` | Readability HTML → markdown for web_extract only (notes use our own serializer) |
| `@modelcontextprotocol/sdk` | MCP server + client |
| `remark-math`, `rehype-katex`, `katex` | chat math rendering (`$…$` / `$$…$$`) — MIT |
| `rehype-raw`, `rehype-sanitize` | safe inline HTML allowlist (underline/ins/sub/sup/br) in chat markdown — MIT |
| `shiki` | syntax highlighting for chat code blocks (lazy-loaded, client-side) — MIT |

Anything else requires an entry in this table with a reason, in the same commit.

Vendored: **Excalidraw** (MIT) at `vendor/excalidraw/` — npm workspaces under `vendor/excalidraw/packages/*`; its own deps (roughjs, perfect-freehand, points-on-curve, jotai, pako, …) come from its package.json files. Never edited via `node_modules`; every Flowr change to the fork is a normal commit inside `vendor/excalidraw/` with the upstream SHA recorded in `vendor/excalidraw/README.flowr.md`.

## Key invariants

1. Files are the truth; a file that cannot be parsed is never overwritten or deleted automatically — it surfaces as `file_broken` in the UI and index.
2. One writer process; every vault mutation goes through `repo` → `writer`.
3. The store is a view: external edits arriving via SSE replace the in-memory copy (unless the editor has unsaved changes, then the user is asked).
4. IDs live in frontmatter/JSON, never in file names. `Entity.id` is the only cross-reference target (brain refs, mentions).
5. No auth, no accounts, no cloud. Network calls happen only for (a) the selected model provider, (b) web tools, (c) git remote.
