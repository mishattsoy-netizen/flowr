# AGENTS.md

Rules for anyone (human or AI) changing this repo.

## Before saying a task is done

- `npm run typecheck` — zero errors
- `npm run lint` — zero errors
- `npm test` — green
- Tests for the new logic were written first and run after the change

## Layers (imports point down only)

- `src/app` — thin routes and pages
- `src/components` — UI. Never `fs`, never `electron`, never read keys
- `src/data` — Zustand store, selectors, `vaultClient` (HTTP only)
- `src/lib/vault` — filesystem, parsing, serialization, index, watcher (no React, no Next)
- `src/lib/agent` — engine, loop, models, tools, web, skills (no React)
- `src/lib/mcp`, `src/lib/sync` — MCP server/client, git engine (no React)
- `src/lib/*` never imports from `components/` or `app/`

## Code rules

- Files ~400 lines max — split instead of growing
- Delete-first: orphaned code goes in the same change that orphans it
- One write path for vault files: `src/lib/vault/writer.ts`. No other `fs.writeFile` on the vault
- One mode only — no `isLocalMode()`-style guards
- New dependency? Add a row to the table in `docs/ARCHITECTURE.md` first (in the same commit)
- Secrets only in `<vault>/.flowr/.env`; never logged, never returned by an API, never committed

## Commits

Conventional commits: `feat(scope): …`, `fix(scope): …`, `refactor(scope): …`, `test(scope): …`, `docs: …`, `chore: …`.
One plan task ≈ one commit.

## UI

- Follow `design/CHECKLIST.md` before any UI change
- Use design tokens and existing primitives in `design/components/`; new patterns need a spec entry there first
- Every popup / menu / picker / dropdown follows `design/components/options_popup.md`:
  - `flowr-menu` shell only (never `popup-glass-small`, no ad-hoc bg/radius/shadow on the root)
  - use the shared primitives from `@/components/ui/menu` (`MenuSearch`, `MenuSection`, `MenuBackHeader`, `MenuMore`, `flowr-menu-check` for the blue check)
  - `usePopupLayer` (one popup open at a time), `useEscapeClose` (Esc), `usePopupPresence` / `usePresenceValue` + `data-popup-state` (open/close animation), `useHoverSubmenu` (90 ms open / 150 ms close grace, instant sibling switch)
- Never leave two unrelated floating popups open; submenus of the same popup are one layer
