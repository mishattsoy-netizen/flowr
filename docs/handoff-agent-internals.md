# Handoff — Agent internals continuation (next slices)

Repo: `C:/Users/misha/Documents/Dev/flowr`, branch `main`, remote `mishattsoy-netizen/flowr`. Pull fresh `main` before starting (another session is concurrently landing cleanup/Folders work in `store.ts`, `store.types.ts`, `EntityPageRenderer.tsx`, `Sidebar.tsx` — stage explicit paths, commit often, push with `GIT_TERMINAL_PROMPT=0 git push origin main`). Never stage `src/components/layout/SmoothScroll.tsx` (user's WIP).

Dev: `http://127.0.0.1:3200/app`; Electron loads it with `PORT=3200`. Checks: `npx tsc -p tsconfig.json --noEmit`, `npx vitest run` (≈1522 tests). Docs-first: update `docs/plan-v0.1.md` + `docs/DECISIONS.md` before code; commit per task.

Authoritative scope docs (READ THESE FIRST):
- `docs/agent-internals-scope.md` — prompt, skills, planning, memory, security, approvals, delegation, design systems, model-adaptive I/O.
- `docs/plan-v0.1.md` — slice task lists (5m.7c, 5m.8, 5m.9, 5n, 5o, 5p, 5q, 5r).
- `docs/DECISIONS.md` — locked decisions; `docs/cleanup-old-code.md`, `docs/handoff-tab-drag.md` — parallel work by other session.

## Already shipped (do not rebuild)
- 5m.1 prompt v2 + AGENTS.md migration; 5m.2–5m.4 skills runtime + core/coding bundles + Plugins → Skills page; 5m.5 agent-authored skills (proposals always pending, hash-guarded refresh); 5m.6 plan state (`update_plan`, `PlanBlock`, phases/steps/substeps + change notes).
- 5m.7a right-column work surface: `src/data/paneStore.ts`, `src/components/pane/{RightPane,PaneTabStrip,SkillViewer,FileViewer}.tsx`, `src/lib/pane/tabs.ts`, `src/lib/files/access.ts`, API `src/app/api/files/{text,raw,open}`, `src/app/api/vault/skills/[name]`, `flowr:file/<path>` pills, Electron preload `pathForFile` for drop-in.
- 5m.7c0 view-context row: client `src/data/viewContext.ts` sends `view` in the chat request body; server `src/lib/agent/viewContext.ts` `describeViewRow()` appends ONE system-prompt line with the page the user is looking at (note id only, canvas id, browser URL, tasks/memory/skills/home/workspace descriptions, file/skill/preview targets). No content injection — agent reads via tools if the request touches it.
- Chat surface: session tabs (`src/components/chat/ChatSessionTabs.tsx`, `src/data/chatTabsStore.ts`), unified fullscreen tab strip in `HeaderBar` (docs + chat sessions), sidebar pills Home/Chat with split column context (`splitActiveColumn` in store).
- Toolset today: ~33 builtin / 35 chat-route tools (files/notes/canvas/brain/tasks/skills/plan/shell); no split/viewer/app/DOM tools, no `delegate_task` until 5p.

## Next: Slice 5m.7c — agent tools for the new surface
Goal: agent can act on the surface the user is viewing (see 5m.7c0 view context). Read scope §"5m.7c" in `docs/agent-internals-scope.md` for exact tool list; typically:
1. **File tools**: read/write/edit/create/delete under allowed roots (`src/lib/files/access.ts` policy already exists), open in viewer/pane; cite deliverables as `flowr:file/<path>` pills.
2. **Pane/split tools**: open target in pane (`usePaneStore.openTarget/openEntity`), open in main column, activate/close pane tab, preview URL tab (`PaneTarget` kinds entity|preview|skill|file in `src/lib/pane/tabs.ts`).
3. **Background shell**: long-running command jobs + status/kill; wire to shell policy (5o.1 later rewrites policy — keep interface compatible).
4. **App/DOM/browser tools**: open browser tab on localhost, read current view, app actions.
Tools live in `src/lib/agent/tools/*` (registry in `src/lib/agent/tools/index.ts` or similar — follow existing `tools/plan.ts` pattern), prompt rule updates in `src/lib/agent/prompt.ts`; approval matrix unchanged ("keep approval system as it is"; "approve for this session" later). Skills/notes written by agent must use Flowr tools only, never Claude-Code-specific tools; skill files need `description: Use when …`.

## Then, in order
- **5m.8 Code mode**: one thread two skins — same loop, coding tools/skills emphasis, per-session mode switch, verification loop hooks.
- **5m.9 `import-to-note`**: Obsidian `.md` import (`import-to-note` + `convert_markdown`: frontmatter, links, attachments).
- **5n Memory → profile**: 5n.1 memory tools for model · 5n.2 retrieval feedback · 5n.3 review prompt v2 (profile extraction + two triggers) · 5n.4 consolidation job · 5n.5 profile surfacing · 5n.6 review runtime hardening · 5n.7 self-improvement review notice strip.
- **5o Security + approvals**: 5o.1 shell policy rewrite · 5o.2 Smart guardian · 5o.3 approval mode picker (Manual/Smart/Off) + config migration · 5o.4 untrusted content fencing · 5o.5 filesystem/SSRF/approval binding/caps. Verify: Smart — `git status` silent, `npm install` asks with reason, `curl … | sh` hard-blocked every mode; Off — suspicious runs, `rm -rf /` still blocked.
- **5p Delegation**: 5p.1 child runner · 5p.2 `delegate_task` tool · 5p.3 worker events → TeamPanel · 5p.4 live verify + docs.
- **5q Design systems**: design systems in vault `design/<slug>/` (not skills), design bundle seeded with core+coding, Flowr internal skills.
- **5r Model-adaptive inputs/outputs** (proposed): model profile, per-turn media resolution at send, mid-session model switch, output capabilities, config/UI, verification.
- **5g.5**: CSP, bridge validation, size limits, broken widget fallback, offline, compiled-library allowlist, untrusted bridge data fencing.

## Parallel work by the other session (don't duplicate/conflict)
- Folders/Projects rename: copy/label fixes, entity type `workspace` → `folder` (+ Project badge when tasks enabled), collapse `Space`/`spaceId`/`activeSpaceId` into folder entities, drop workspace-dashboard leftovers; `/api/vault/*` stays storage-only. Naming audit in `docs/DECISIONS.md` ("Naming audit: vault vs space vs workspace").
- Tab drag/unified tab order: `docs/handoff-tab-drag.md`, `src/lib/useTabReorderDrag.ts`, `HeaderBar`, `SplitDocStrip`.
- If you must touch `store.ts`/`store.types.ts`/`Sidebar.tsx`/`EntityPageRenderer.tsx`, check `git status` first and re-read files before editing; never overwrite uncommitted changes from the other session.

## Constraints / preferences
- Plain-language progress reports; user is not a pro coder. No filler.
- No paid services; free tiers only. Don't touch uncommitted user files. Never commit secrets.
- Run and verify what you build (tsc + tests + live QA in Electron/desktop-mode Chromium); report pass/fail with key output.
- Approval matrix unchanged; coding/regular chat must not feel spammy with approval boxes.
- Width/tab UI rules already agreed: 22px in-tab buttons r5, 16px icons (17px dots), 4px gaps, 5px inset; header buttons 32×32 r8 18px icons; sidebar chips 24×24 r8 18px icons; active chip `border-[var(--bone-10)] bg-sidebar`, inactive `border-transparent`; suppress width transitions while strips resize.
