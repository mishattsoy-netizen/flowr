# Handoff — tab drag reorder (unstable / CPU) + unified fullscreen tab order

Repo: `C:/Users/misha/Documents/Dev/flowr`, branch `main`, remote `mishattsoy-netizen/flowr`.
Run: dev server on `http://127.0.0.1:3200/app` (Electron loads it with `PORT=3200`; launch script in profile scratch `start-flowr-electron.cmd`; restart Electron after changes).
Checks: `npx tsc -p tsconfig.json --noEmit`, `npx vitest run src/lib/tabSizing.test.ts`.

## Bug 1 — drag is unstable, settle/reorder unpredictable, CPU/fans spike
Where: `src/lib/useTabReorderDrag.ts` (shared by `src/components/pane/PaneTabStrip.tsx`, `src/components/chat/ChatSessionTabs.tsx`, and the chat chips in the fullscreen unified strip in `src/components/layout/HeaderBar.tsx`).

Root cause: during drag the hook calls `setDrag({dx, target})` on every animation frame (rAF-throttled). That re-renders the entire strip: every chip re-renders (each `FadingText` has its own ResizeObserver), plus width/layout maths run again. During a drag this is hundreds of ms of work per second → stutter, unpredictable FLIP settle, high CPU.

What already works and must not regress:
- clicks activate tabs (whole chip), close/⋮ buttons excluded, post-drag click suppressed via `wasDragged()`;
- rects captured at mousedown (do NOT read `getBoundingClientRect` of chips during move — transforms pollute them);
- dragged chip clamped to strip bounds;
- closed tab logic, chat tab activation switches main view to `chat`; sidebar pills switch `splitActiveColumn` in split mode.

Proposed fix: make the hook imperative during the move (no React state per frame):
1. At mousedown: capture container rect, chip rects, widths, orig index.
2. On mousemove: set `el.style.transform = translateX(dx)` (transition none, zIndex 40) on dragged chip; set `translateX(±width)` + `transition: transform 160ms cubic-bezier(0.2,0,0,1)` on siblings currently inside the target span and reset those leaving it (track previous target to diff). Compute target from frozen rects (clamped pointer). No `setState`.
3. On mouseup: if moved and target != orig, compute FLIP offset (`remain = dx - shift`), call `reorder(from, to)` once, then in `requestAnimationFrame` re-apply `translateX(remain)` (no transition) to the chip, force reflow (`el.getBoundingClientRect()`), next frame set `transition: transform 160ms…; transform: ''` (0) and clear all inline styles after ~200ms / `transitionend`. Clear `draggedRef` in a short timeout.
4. Keep `styleFor()` as a no-op (return `{}`) or delete it and remove its spread in the 3 callers; keep `onMouseDown` / `wasDragged` API identical so callers don't change.

Reference implementation (working, but uses component state per crossing not per pixel): the document-tab drag inside `HeaderBar.tsx` (`onTabMouseDown` ~line 611, `pushShift` ~604, drag/release state ~578-580, release FLIP ~728-772).

## Bug 2 — cannot mix file (document) tabs and chat tabs in one fullscreen order
Where: order currently lives in two stores:
- documents: `openTabIds` in `src/data/store.ts` (HeaderBar internal drag reorders it),
- chat sessions: `openIds` in `src/data/chatTabsStore.ts` (`reorder(fromId, toId)`).

Fullscreen unified strip renders `[...chatSessionTabs.tabs, ...visibleTabIds]` (HeaderBar `mainItems`), so chats always sit left of docs; a chat can't cross a document.

Proposed fix: add one persisted ordered key list for the fullscreen header, e.g. `headerTabOrder: string[]` with keys `doc:<entityId>` / `chat:<sessionKey>` (store.ts + types in `store.types.ts`), helper that builds the display list: known keys in stored order, unknowns appended (docs then chats), dropped/stale keys pruned on read. Add action `reorderHeaderTab(fromKey, toKey)` used by:
- the shared hook for chat chips (reorder callback) and by HeaderBar's document-tab drag commit (replace its `openTabIds` reorder with the unified reorder; keep `openTabIds` for open documents),
- overflow menu order follows the same list.
Split view keeps showing chats in the chat column header and documents/pane tabs in the workspace column header (sorting per column is derived from the two stores as today); exiting split returns to the unified order.

## Known remaining gaps (not this bug)
- Split mode: workspace column header still shows only the active page pill / pane tabs — full sorting of all doc tabs into the workspace header is not implemented.
- Fullscreen chat tabs are draggable through the hook (data-session-tab on the chip in HeaderBar unified map); doc tabs use HeaderBar's internal drag — the two systems must be merged by Bug 2's `reorderHeaderTab`.

## Constraints / preferences
- Don't touch user's uncommitted files (e.g. `src/components/layout/SmoothScroll.tsx`); stage with `git add <files>` only.
- CSS/layout rules already agreed: 22px in-tab buttons r5, 16px icons (17px dots), 4px button gap, 5px inset; header buttons 32px r8 with 18px icons; sidebar chips 24px r8 with 18px icons; active chips use `border-[var(--bone-10)] bg-sidebar`; width transitions are suppressed while strips resize.
- Pull fresh `main` before starting; push with `GIT_TERMINAL_PROMPT=0 git push origin main`.
