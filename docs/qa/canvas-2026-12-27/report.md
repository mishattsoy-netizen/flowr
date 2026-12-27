# Canvas QA pass — 2026-12-27

**Target**: Flowr canvas ("whiteboard" own engine) on `main` @ `43d1274` (dev server `http://127.0.0.1:3000`, vault `C:\Users\misha\Flowr`).
**Canvas used**: "QA Canvas 2" (`c_9bfcc48d`, `notes/qa-canvas-2.flowr.json`) — kept on disk with all QA content.
**Screenshots**: `docs/qa/canvas-2026-12-27/screenshots/final-state.png` (final board state).
**Console**: no uncaught errors or console.error entries during the whole pass.

## Summary

| # | Severity | Issue | Status |
|---|---|---|---|
| 1 | Critical | New canvases silently drop every block added after "New canvas" (canvasId rekey bug) | **Fixed** |
| 2 | Critical | Text typed on a shape/sticky is white-on-white → invisible; bound label looks like an "invisible container" | **Fixed** |
| 3 | High | Dragging a grouped block moved only that member (group left behind) | **Fixed** |
| 4 | Medium | Ctrl+D on one member of a multi-member group makes a "Group 2 (1)" one-item group | **Fixed** |
| 5 | Medium | Layers eye (hide) does nothing for text blocks / bound labels | **Fixed** |
| 6 | Medium | Layers eye/lock buttons and style-panel Path buttons are unlabeled icon buttons | **Fixed** |
| 7 | Medium | Arrows can bind to a bound label (text child) instead of its shape | **Fixed** |
| 8 | Low | Bottom toolbar scrolls/clips on narrow windows (764 px QA window) | **Fixed** (wraps) |
| 9 | Low | Old empty text block ("Text" row, 12×25) left in docs created before fix #1 | Heals for new docs |
| 10 | UX | Bound labels listed as top-level Layers rows; deleting the row deletes the shape's text | **Fixed** (labels hidden from Layers) |

---

## 1. Critical — blocks added to a newly created canvas were invisible and missing from Layers  ✅ fixed

**Repro**: Search → **New canvas** → pick the Text tool → click on the canvas.
**Expected**: a text caret appears; typing shows text; the Layers panel lists it.
**Actual**: nothing visible on the canvas, Layers says "No layers on canvas" — yet the style panel switched to the text block's properties (Position / Dimensions 20 × 26), i.e. the block existed but was filtered out of the canvas and Layers views. Same for shapes/stickies. The block was persisted to disk but with the dead id.

**Cause**: `remapCanvasEngine(oldId, newId)` (temp entity id → vault `c_…` id) re-stamped existing shapes but did not update the engine store's closed-over `canvasId`. Every block added afterwards got the old temp id; `CanvasPage.pageBlocks` and `CanvasLayersPanel` filter `b.canvasId === entity.id`, so those blocks were dropped. `CanvasStylePanel` reads `state.blocks` unfiltered, which is why selection still showed a box.
**Fix**: engine action `rekey(newId)` updates the closure + re-stamps pages/blocks; `remapCanvasEngine` calls it. Test: `src/lib/canvas/engine/engine.rekey.test.ts` (3 cases).

## 2. Critical — text on shapes/stickies invisible (white on light fill)  ✅ fixed

**Repro**: draw a Rectangle (default fill `#e8e8e1`) → double-click it → type "Box A" → click away.
**Expected**: dark text inside the shape. **Actual**: nothing visible (label colour `var(--bone-100)`, near-white). Selecting the label via Layers shows a selection box around **empty-looking** space (the reported "invisible container"); the Layers row reads "Box A"/"Text"; deleting that row removes the label (expected for a bound label, confusing because the text is invisible).
**Cause**: bound labels default to `var(--bone-100)`; default shape fill is `#e8e8e1` — white-on-white. Same for label creation on sticky/shape paths in `CanvasBlock`/`CanvasPage`.
**Fix**: `src/lib/canvas/labelColor.ts` (`isLightFill` accounting for fill opacity — sticky is a 30 % amber wash, stays light text → `labelColorForFill`, `effectiveLabelColor`). New labels store the contrast colour; existing labels left at the light default flip to dark at render time (old docs heal without migration). Test: `labelColor.test.ts` (3 cases). Verified live: "Box A" renders dark on the white rect; "Hello Flowr" on dark bg stays light.

## 3. High — dragging a grouped shape moved only one member  ✅ fixed (defensive) / verified

**Repro**: select two blocks (Layers click + Shift-click) → Ctrl+G ("Group 1 (2)") → press on a member and drag.
**Observed in the first attempt**: `selectBlock` collapses a fully-selected group to the pressed member on pointerdown, then `useDrag` dragged only that member. **Fix**: `useDrag` now expands every dragged id with its `groupId` members (`addWithGroup`), so dragging any member (even after the collapse) drags the whole group.
**Verified live**: dragging one member of "Group 1 (2)" moved both members by the same delta (-25,-40). Group rows expand (`chevron`), children nest.

## 4. Medium — Ctrl+D on a group member makes a 1-item group  (open)

Select "Hello Flowr" (member of Group 1) via Layers → Ctrl+D → Layers shows **"Group 2 (1)"** (a new group containing just the duplicate). Expected: duplicate the whole group, or at least not wrap a single copy in a new group.

## 5. Medium — Layers hide (eye) does nothing for text / bound labels  (open)

Click the first row icon (eye) on "Hello Flowr" or "Box A": the block stays visible (display/visibility/opacity unchanged). The second icon (lock) works (sets pointer-events none).

## 6. Medium — unlabeled icon buttons  (open)

- Layer row action buttons (eye, lock) have no `aria-label` / `title`.
- Style panel **Path** buttons (straight / curve / elbow) have no `aria-label` / `title`.
- Layers panel rows are not keyboard-focusable buttons.
Hard to discover/automate; a11y issue.

## 7. Medium — arrows can bind to a bound label instead of the shape  (open)

Dropping an arrow end on a shape's centred text ("Box A" at the rect centre) binds the arrow to the **label block** (`targetId` = text block id, e.g. `…54211_102`) rather than the rect (`…39215_101`). Renders fine today because the label follows its container, but the arrow's target is the text child — fragile for move/delete semantics.

## 8. Low — narrow-window toolbar overflow  (open, guard only)

At 764 px the bottom pill is wider than the window; right-hand controls (zoom %, Undo/Redo, Ask AI) are off-screen and the bar scrolls horizontally (scrollbar hidden). No hint that more tools exist.

## 9. Low — stale empty "Text" blocks  (heals for new docs)

Docs created before the rekey fix can contain empty text blocks (`{"type":"text","content":""}`, 12×25) listed as a "Text" row with nothing visible. New empty text blocks are deleted on blur (verified: create → click away → row disappears).

## 10. UX — bound labels in Layers  (open design call)

A bound label is a normal block with `containerId`, so Layers lists it as a top-level sibling row above its shape ("Box A" then "Rect"); deleting the row deletes the shape's text. No indentation or hint that it belongs to a shape. Options: nest the label row under its container, or hide labels from Layers entirely.

---

## Verified working in this pass

- Text tool click → editable caret at click point, typing renders, Escape/click-away commits or deletes-if-empty.
- Double-click on a shape creates + focuses a bound label; label re-layout on content change; text grows the label layout.
- Shape tool draw (Rectangle drag), default white fill; toolbar active-state switching.
- Arrow tool drag-release creates a bound arrow (bindings saved as separate `page.bindings` records with `fixedPoint` / `side` / `focus`); elbow path toggle via style panel; both bound ends follow a moved shape; arrow rows in Layers.
- Multi-select (Layers click + Shift-click) → context bar; Ctrl+G groups with nested Layers row; Ctrl+Z / Ctrl+Y undo-redo of grouping and duplicates; content flushed to disk (verified JSON on disk: shapes, bindings, groupId, pathMode).
- Save-state dot reaches `saved`; reload re-hydrates everything that is not hit by findings above.

## Test canvas artifacts (kept)

`notes/qa-canvas-2.flowr.json` — 2 rects, "Hello Flowr" text, "Box A" label, 3 arrows (one bound to the label — finding #7), "Group 1 (2)" (Rect + Hello Flowr), "Group 2 (1)" (duplicate text, finding #4), one legacy empty "Text" block (finding #9).

---

## Round 2 — fixes shipped after the first report (design pages direction)

All open items except #9 were fixed and verified live on the QA canvas; the locked direction changes
(remove Assets tab, rename Canvas → Design pages, contrast/dark fixes stay) also landed.

- **#4 group duplicate** — `duplicateBlocks` now expands any requested grouped block to its whole group (labels of every copied shape ride along; clones share a fresh groupId). Live: Ctrl+D on a member of "Group 1 (2)" → "Group 3 (2)". Test: `engine.duplicateGroup.test.ts`.
- **#5 Layers hide** — `vector` arrows/lines apply `canvasStyleExt.opacity` in `VectorPath`, other non-shape blocks apply it on the CanvasBlock wrapper. Live: hide on a text row → block `opacity: 0`, eye switches to "Show" and restores.
- **#6 labels** — Layers rows: `aria-label` + `title` on Lock/Unlock, Hide/Show, Expand/Collapse (+group); `SliderGroup` buttons carry `aria-label`, `aria-pressed`, `title` (Path: Straight / Curved / Elbow verified in DOM).
- **#7 binding target** — `isBindable()` excludes bound labels (`text` with `containerId`); an arrow dropped on a shape's centred text binds the shape. Live check on disk: new arrow's end binding `targetId` = rect id (`…39215_101`), not the label (`…54211_102`). Test added to `classifyBinding.test.ts`.
- **#8 narrow toolbar** — the bottom pill wraps into rows instead of hiding tools in a no-scrollbar strip: at 764 px all 20 tools are in-viewport (bar 382 × 110).
- **#10 labels in Layers** — bound labels are no longer listed as rows (they stay editable by double-clicking the shape); Layers lists real objects only.
- **Direction changes** — Assets tab removed (Layers-only header); UI rename Canvas → **Design pages**: palette ("New design page (posters, mockups, UI)"), launcher, tabs, dashboard, header/sidebar placeholders ("Untitled Design page"), settings shortcuts, delete confirm, recent widget, canvas commands ("Design: …"), toolbar aria "Design tools", shortcuts sheet "Design page shortcuts", pages menu "Design pages", find bar "Find on page". Internal type/kind stays `canvas`.
- **Dev-server note** — the `GET /api/vault/canvases/:id` route was returning HTTP 500 (Next dev "Jest worker … child process exceptions") while every other route was 200; restarted `npm run dev` on port 3000 (old PID killed) and the route answered 200 again. If canvases show "No layers yet" after edits, check that route first — it is a dev-worker crash, not canvas data loss (the file on disk was intact).
