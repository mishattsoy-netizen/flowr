# Flowr Canvas (whiteboard) — master scope

> Captured 2026-12-20 after seeing Claude's Whiteboard (tldraw-style). **Rewritten 2026-12-26.**
> Engine: **Option B — own engine** (locked, see below). Status: **S1–S8 shipped** (S8 design agent, 2026-12-27).
> Direction (2026-12-27, owner): **Design pages** — keep Layers + style panel, remove the Assets tab, rename Canvas → Design pages in the UI (file kind stays `canvas`), S8 = design agent (posters/mockups/UI boards per design systems + export). QA report: `docs/qa/canvas-2026-12-27/report.md`.
> References: tldraw SDK docs (`apps/docs/content/sdk-features/*.mdx`, read 2026-12-26) and
> Excalidraw (MIT, `packages/excalidraw/actions/*`, read 2026-12-26). We borrow **architecture
> and behaviour**, never code.
>
> **How to use this file:** §4 is the master checklist. Every capability has a status.
> A slice is done when its rows flip to ✅ and nothing regressed. Use §4 to compare what is
> wrong with the canvas at any time.

---

## 1. Engine decision — own engine (Option B)

- **tldraw SDK rejected**: not MIT. Production needs a licence key (100-day trial, paid commercial,
  or hobby licence for non-commercial). Hobby/trial builds keep the "made with tldraw" watermark,
  phone home (SDK version, licence status, full page URL), and commercial use needs a paid deal.
  Flowr is an open-source local-first tool — we will not tie it to a licence key, a watermark or
  telemetry.
- **Excalidraw fork rejected** (old decision #19): MIT, but its UX is not the tldraw feel and a
  fork is a maintenance tax on every upstream bump.
- **Decision**: keep and rebuild our own engine, copying tldraw's *architecture* — one store,
  shape records, transactions, per-shape history marks, bindings as first-class records, tools as
  state machines — and keeping the tldraw-style chrome from the original spec.
- The vault file stays **Flowr's own** `.flowr.json` canvas format.

## 2. What already exists (verified 2026-12-26, main @ b07a027; S1–S7 shipped)

**S7 (pages & navigation) shipped.** Pages UI (`CanvasPagesMenu`): a "Page 1 ▾" chip beside the
Layers panel opens a portalled menu — switch page (click row), rename inline (pencil → input),
duplicate, delete (disabled on the last page), "+ New page"; active page shows `n / total` and its
shape count. Page ops (add / rename / remove / duplicate) now push **undoable history entries**
(`pagesBefore/pagesAfter` snapshots in `CanvasHistoryEntry`; undo/redo restore the page list +
active page; `setActivePage` is not a history entry; `baseline` is refreshed after each page op so
subsequent shape marks stay minimal). Switching pages clears selection / editing / popovers /
in-flight strokes. **Move shapes between pages** = cut on one page, switch, paste (S6 clipboard is
module-level; paste lands on the active page). **Find in canvas** (Ctrl+F → `CanvasFindBar`
top-centre): matches block content including bound labels, shows `i / n`, Enter / Shift+Enter
cycles and selects + centres the match, Esc closes. **Keyboard shortcuts sheet** (`?` or the bg
menu): portalled modal listing Tools / Edit / Canvas shortcuts. **Canvas background right-click
menu** (`CanvasBgMenu`): Select all, Paste, Zoom to fit, Find, Add page, Toggle grid snap, View
only, Keyboard shortcuts. **View-only mode**: overlay blocks all canvas pointer interaction +
capture-phase keyboard guard (Esc exits, banner "View only — press Esc to exit"); toggle from the
bg menu or the palette. **Command palette canvas actions** (`canvasCommands.ts` registry filled
by CanvasPage while mounted): `/canvas`, `/zoom`, `/find`, `/page`, `/view` … appear in the
palette Commands section (zoom fit/in/out/100%, select all, undo/redo, find, shortcuts, grid snap,
view-only, add page, paste, sticky tool).

**S6 (editing UX) shipped.** Ctrl+A selects every unlocked top-level block on the page (labels
follow their container). Shift+1 fits the page, Shift+2 fits the selection (`handleZoomToFit`,
padding 48px, clamped to MIN/MAX_ZOOM). Ctrl+`'` toggles **grid snapping** (20-unit grid, state
`gridSnap` in CanvasPage, threaded into `useCanvasSnap`): during move and resize an axis with no
object snap rounds to the nearest grid line; object snaps still win. **Tool lock** (`Q` or the
lock tile in the bottom pill) keeps the active tool after placing a sticky/text instead of
jumping back to select. **Internal clipboard** (`src/lib/canvas/clipboard.ts` + engine
`pasteBlocks`): Ctrl+C copies the selection plus bound labels and frame children, Ctrl+X cuts,
Ctrl+V pastes fresh clones at the viewport centre with labels/groups/parents and internal arrow
bindings remapped (bindings to blocks outside the copied set are dropped) — module-level, so it
survives switching canvases (cross-canvas paste); with an empty internal clipboard Ctrl+V falls
back to the system clipboard as plain text (new text block). Image paste (clipboard `paste`
event) and drag-and-drop files on the canvas create image blocks (dataURL) or text blocks for
.txt/.md files. **Locked blocks are not hit-testable**: `CanvasBlock` sets pointer-events none
when `canvasStyleExt.locked`, so canvas clicks fall through to whatever is underneath; select
them from the Layers panel to unlock.

**S5 (text v2) shipped.** Text fields on `EditorBlock`: `fontFamily: 'sans' | 'serif' | 'mono'`
(CSS stacks, offline-safe — `src/lib/canvas/textFonts.ts`), `fixedWidth`, `link`,
`verticalAlign` (bound labels). **Font family**: style-panel Text section Font row (`Aa`
swatches), applied to free text, bound labels and the measurer/wrapper (`measureTextSize`,
`measureWrappedTextSize`, `wrapText`, `layoutLabelInShape`, `layoutLabelOnPath` are font-aware).
**Fixed-width text**: dragging with the text tool draws a fixed-width box (width = drag span,
min 40, edit mode opens); right/left resize handles on a text block switch it to fixed width;
`W` / `Alt+W` toggles auto ↔ fixed (style-panel Width row too). Auto-width measures single-line
box; fixed-width wraps at `width` (`white-space: pre-wrap`, `word-break: break-word`) and only
grows in height. **Hyperlink**: Ctrl/Cmd+K on a selected text block opens a portal link popover
(`LinkEditPopover`), auto-prefixes `https://`; the style panel has a Link field; a linked text
renders as an underlined brand-blue anchor opening in a new tab. **Vertical alignment**:
bound labels inside geo shapes can be pinned top / middle / bottom (style panel "Label vertical
align", `layoutLabelInShape` honours it). Empty text deleted on blur verified live.

**S4 (connectors v2) shipped.** Arrow tool = tldraw-style two-point: click start → click end, or
drag and release; the arrow commits immediately either way (binding targets resolved at both
ends). Line tool keeps Click-and-Flow multi-point strokes (double-click the last point / click a
shape / Enter / right-click / tool switch finishes). **Elbow routes honour interior waypoints**:
`computeElbowPoints` routes orthogonally through each interior point (two points still give the
classic midpoint Z), `computeElbowWithStubs` lets manual waypoints win over automatic stubs, and
`visibleWaypointIndices` exposes every point — so an elbow arrow's middle handle is a draggable
mid-segment bend (also works on straight and curved arrows via the same ghost midpoint handle,
removed the elbow exclusion in VectorPath). **Flowchart keyboard**: Ctrl+Arrow on a selected node
adds a 160×100 rect 72 px away in that direction joined by an elbow arrow pinned to the facing
sides (start/end side-centre bindings), selects the new node; Alt+Arrow hops the selection to
the connected node in that direction (nearest arrow binding); the combo is swallowed whenever
something is selected so Alt+Arrow never triggers browser back/forward. Still open from the S4
list: snap-kind record (center / edge / edge-point / none) and binding arrows to lines/free
points.

**S3 (shape set) shipped.** `src/lib/canvas/geoShapes.ts` = the single source for the geo set:
`GEO_SHAPES` (19 kinds: rect, ellipse, diamond, pill, triangle, pentagon, hexagon, octagon, star,
parallelogram, trapezoid, cylinder, document, speech bubble, cloud, heart, block arrow, X box, check
box), `geoPathData()` (SVG path inside the box for every kind), `geoOverlayPaths()` (x-box
diagonals, check mark, cylinder lip), `GEO_DEFAULT_SIZE` (click-to-create sizes) and the sticky
defaults. `GeoIcon` renders any kind as a 20×20 glyph (toolbar button, picker grid, context-bar
shape-type menu, layers panel icons). `CanvasShapeLayer` draws all kinds; `CanvasToolbar` shape
picker is a 5-column grid of all 19; the contextual style bar gained a **shape-type button ▾**
(single geo shape → switch kind keeping size, label and bindings). **Click-to-create**: with a
geo tool active a plain click drops the shape at its default size centred on the cursor. **Sticky
notes**: `shapeKind: 'sticky'` (amber card `STICKY_STYLE`) + an empty bound label that opens in
edit mode right away; the new **Sticky note** tool (`N`, `note`) click-creates a 180×120 note
(drag sizes it); labels wrap inside the note, grow the note's height via the bound-label
`containerGrowsTo` path, double-click edits; **clone handle** (round button on the selected
note's bottom-right corner) drops a copy at +28/+28; **Tab / Shift+Tab** with a note selected
spawns the next note beside it and starts typing. `vaultSync.flushCanvas` now retries a failed
canvas PATCH (backoff 2.5 s) instead of leaving the save dot on "saving" forever.

**S2 (chrome v2) shipped.** One floating bottom pill (`CanvasToolbar`) holds tools + shape
picker (`▾` grid) + pen presets (`▾` popover: Thin/Medium/Bold with live line preview) + zoom ·
undo/redo + **Ask AI** (opens Flowr chat until the board agent tools land in S8). The old bottom-left
zoom/history bar (`CanvasBottomBar`) and the dead Share button are gone. New `CanvasContextBar`:
contextual style bar that floats above the selection (and flips below near the top edge) with
colour (fill + stroke swatches), stroke weight, text size menu (S 16 / M 20 / L 28 / XL 36 /
Custom), lock, duplicate, bring to front, send to back, style-panel toggle, delete. It and its
popovers portal to `<body>` (`ScreenLayer` / `AnchoredPopover` in `canvasChrome.tsx`) so they
paint above the floating Layers / style panels. Save-state dot in the top-right strip (blue =
pending vault write, green = saved; `engine.revision === engine.savedRevision`). aria-labels +
`aria-pressed` / `aria-haspopup` on all canvas chrome. Active tool tile = blue-tinted
(`--tone-blue-soft` + `--brand-blue` hairline).

**S1 (engine core + format v2) shipped.** `src/lib/canvas/engine/` now holds the document model
(`records.ts` pages + binding records, `history.ts` shape-level marks with coalescing, `store.ts`
per-canvas zustand vanilla engine, `adapter.ts` CanvasFile v2 ⇄ engine, `v1Elements.ts` legacy
mapper, `registry.ts` one engine per open canvas). The canvas UI reads/writes the per-canvas
engine via `CanvasEngineContext` (`useCanvasStore` / `useCanvasEngineApi`); the global zustand
canvas-block slice (`state.blocks`, `addCanvasBlock` …) is gone, `flowrFile.ts` (Excalidraw
mapper) is deleted, `.flowr.json` is **format v2** (`scene.pages[]` of Flowr shape records +
`bindings[]` + `activePageId` + `camera`), legacy v1 files upgrade on read. Not yet wired:
camera persistence from the viewport, page-switcher UI, undo of page ops.

The old custom canvas is live and not a stub. Numbers: **9.7k LOC** components
(`src/components/canvas/**`), **3.7k LOC** geometry/canvas libs (`src/lib/geometry/**`,
`src/lib/canvas/**`), **1.4k LOC** hooks (`useCanvas*`, `useDrag`, `useBindingDrag`, `useEraser`).

Working today: pan/zoom with cursor-anchored ctrl+wheel, 11 tools + space pan, rect/ellipse/
diamond/line/arrow/freedraw + text/image/video/frame, arrow binding to shapes (4 side handles),
elbow + curved routing, 7 arrowhead types, bound arrow labels, inline rich-text editing (bold/
italic/underline/strike/H1–H3/lists/align), style side panel (fill, stroke, opacity, dash, width
presets, corners, rotation, flip, arrowheads, font size S/M/L/XL + custom), align/distribute,
z-order + layers panel, groups, frames, multi-select + marquee, snap-to-objects guides, resize +
rotate + alt-drag duplicate, arrow-key nudge, lock, eraser, undo/redo, export PNG/JPG/SVG +
scale, copy PNG to clipboard, `.flowr.json` round-trip (`lib/canvas/flowrFile.ts`, Excalidraw
element schema) and vault persistence.

Known structural problems (the reason for the rewrite):
1. Canvas blocks live in the **global zustand store** (`state.blocks`, tagged by `canvasId`);
   interactions spread over ~10 hooks inside a 2,243-line `CanvasPage.tsx` and a 2,358-line
   `CanvasStylePanel.tsx`.
2. **History** is a naive full-array snapshot, 100 deep, in-memory only (`useCanvasHistory`).
3. **Style is a permanent side panel**, not the contextual bar above the selection (the
   tldraw feel); there is no shape picker, no sticky notes, no pages, no zoom-to-fit, no
   internal copy/paste, no select-all.
4. `lib/canvas/flowrFile.ts` maps to Excalidraw's element schema — dead weight once the engine
   is ours.
5. `lib/vault/canvasFormat.ts` still documents "decision #19: forked Excalidraw scene".

## 3. Target architecture

```
src/lib/canvas/engine/            ← pure TS, no React, no zustand
  records.ts      CanvasShape | CanvasBinding | CanvasPage | asset ref
  store.ts        single store per open board: shapes/bindings/pages/selection/camera + listeners
  transactions.ts begin/run/abort; history marks (per-shape id sets); coalescing for typing/drag
  history.ts      undo/redo over marks; page ops undoable
  geometry.ts     bounds, hit-test, handles, rotation, outline, culling (reuse lib/geometry/*)
  binding.ts      arrow↔shape binding records, focus/gap/side, snap kinds, rebind on move
  routing.ts      straight / curved / elbow + waypoint mid-segment editors (reuse connectorGeometry)
  selection.ts    ids, bounds, marquee, group focus (layer), select-all, adjacent selection
  tools/          state machines: select(idle|pointing|translating|resizing|rotating|editing),
                  hand, geo, draw, arrow, line, text, note, frame, eraser, image, laser(⏭)
src/components/canvas/            ← pure views + chrome, render from store only
  CanvasView.tsx (was CanvasPage), ShapeView, ArrowView, TextEditor, selection overlays
  chrome/: ToolbarPill, StyleBar, ShapePicker, PenPresets, ZoomControls, PageMenu, AskAiPill
  panels/: Layers, Style, Export
src/lib/canvas/adapter.ts         CanvasFile v2 ⇄ engine store (round-trip tested)
```

- **Persistence**: debounce 600 ms → `PUT /api/vault/canvases/:id`; SSE external edits reload;
  images → `assets/canvas/<sha1>.<ext>`; save-state dot in the tab/header.
- **Rendering**: DOM per shape (what we have), with viewport culling by bounds. A `<canvas>`
  renderer is out of scope; target is smooth at ~500 shapes, usable at 1,000.
- **Migration path**: build `engine/` alongside; port tools one by one; store blocks slice
  (`AppState.blocks`, `addCanvasBlock`/`updateCanvasBlock`/`removeCanvasBlocks`) removed at the
  end of S1. `src/lib/geometry/*` stays shared with Brain Map — do not break its imports.
- **Format v2** (`scene: { pages: [{ id, name, shapes[], bindings[] }], camera, background }`,
  elements are now Flowr records, not opaque Excalidraw). v1 files load through a one-time
  migration. Pages exist in the model from day one even though the page-switcher UI ships in S7.

## 4. Capability matrix

Status: ✅ shipped and behaves per spec · 🟡 partial or below spec · ❌ missing · ⏭ deferred.
Ref: **T** tldraw docs · **E** Excalidraw · **F** Flowr's earlier reference spec.

### A. Canvas & camera
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Infinite canvas, pan (hand tool, space-drag, wheel/trackpad) | T E | ✅ | `useCanvasViewport`, space in `useCanvasKeyboard` |
| Zoom at cursor (ctrl/cmd+wheel, pinch) | T E | ✅ | |
| Zoom limits | T E | 🟡 | 10%–400% now → widen to 5%–800% |
| Zoom controls − / 100% / + | T E | ✅ | `CanvasBottomBar` |
| Zoom to fit all (Shift+1) | T E | ✅ | S6: fits every block with 48px padding |
| Zoom to fit selection (Shift+2 / Shift+3) | T E | 🟡 | S6: Shift+2 fits the selection; Shift+3 (zoom to selection 1:1) not wired |
| Background none / grid / dots | F | ✅ | `canvasPattern` |
| Grid/dot scale adapts to zoom | T | 🟡 | verify; grid is fixed px |
| Grid-mode snapping toggle (Ctrl+') | E | ✅ | S6: toggles 20-unit grid fallback snapping (no visual grid overlay yet) |
| Edge auto-scroll while dragging near viewport edge | T | ❌ | |
| Minimap | E | ⏭ | cheap once culling exists |
| Zen / view-only mode | E | 🟡 | S7: view-only mode state (overlay blocks canvas interaction, keyboard guard, Esc exits, banner); not yet a persisted read-only canvas entity |
| Save-state indicator (saving / saved dot) | F | ✅ | top-right strip dot: blue pending / green saved (S2) |

### B. Toolbar & tools
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Floating bottom pill toolbar, one centred bar (tools + zoom + undo/redo + Ask AI) | F T | ✅ | `CanvasToolbar` (S2) — the single bottom pill |
| Active tool = blue-tinted tile, tooltip + shortcut | F T | ✅ | blue-soft tile + brand-blue hairline (S2) |
| Select (V) · Hand (H) · Space pan | T E | ✅ | |
| Rectangle (R) · Ellipse (O) · Diamond (D) | T E | ✅ | |
| Arrow (A) · Line (L) | T E | ✅ | |
| Draw / pen (P) | T E | ✅ | freedraw; see G for quality |
| Text (T) | T E | ✅ | |
| Sticky note | T E | ❌ | no note tool; see F |
| Shape picker ▾ grid (full geo set) | T E | ✅ | 5-column grid of all 19 geo kinds (S3) |
| Click-to-create at default size (shape tool click, no drag) | T | ✅ | geo shapes + sticky (S3) |
| Eraser (E) | T E | ✅ | |
| Highlighter | T | ❌ | |
| Laser pointer | E T | ⏭ | nice-to-have |
| Image / media (I) | T E | ✅ | image + video |
| Frame / section (F) | T E | ✅ | |
| Tool lock (Q — keep tool after drawing) | T E | ✅ | S6: Q key or the lock tile in the bottom pill; sticky/text creation keeps the tool |
| Pen presets popover above the pen tool (pencil, marker, highlighter, brush) with live preview | F | 🟡 | pen ▾ popover with Thin/Medium/Bold live stroke preview (S2); pencil/marker/highlighter/brush styles come with S3/G |
| Command palette (Ctrl+/) canvas actions | E F | 🟡 | palette only has "New canvas" |

### C. Selection & manipulation
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Click select, Shift-click add/remove | T E | ✅ | |
| Marquee select | T E | ✅ | |
| Select all (Ctrl+A) | T E | ✅ | S6: unlocked top-level blocks; bound labels excluded (they follow containers) |
| Multi-select bounding box, group move | T E | ✅ | |
| Resize handles (corners + edges) | T E | ✅ | |
| Aspect-ratio lock (Shift resize, lock field) | T E | ✅ | `aspectRatioLocked`, Shift in `useDrag` |
| Rotate handle + group rotate | T E | ✅ | |
| Alt-drag duplicate | T E | ✅ | |
| Arrow-key nudge 1px / Shift 10px | T E | ✅ | |
| Group (Ctrl+G) / ungroup (Ctrl+Shift+G) | T E | ✅ | |
| Nested groups | T | ❌ | single level |
| Focused groups — double-click enters, Esc exits, click picks inside | T E | 🟡 | click-inside-when-selected exists; no focus layer/Esc semantics |
| Smart duplicate-move locked to one axis (Shift) | T | ❌ | |
| Snap to objects: translation + resize guides | T E | ✅ | `useCanvasSnap` |
| Snap to grid | E | ✅ | S6: 20-unit grid fallback when Ctrl+' is on (object snaps take priority; no drawn grid) |
| Gap snapping (equal spacing / adjacent) | T | ❌ | |
| Snap guides drawn | T E | ✅ | |
| Lock / unlock shape (Ctrl+Shift+L) | T E | ✅ | |
| Locked shapes cannot be selected or dragged from canvas | T | ❌ | lock exists but hit-test still catches them |
| Shape hyperlink (Ctrl+K, link popover, shows on hover) | T E | ❌ | |
| Cursor per tool / handle (grab, resize, rotate) | T E | 🟡 | verify all handles |

### D. Geo shapes
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Rectangle (rounded default), ellipse, diamond | T E | ✅ | |
| full geo set: oval/pill, triangle, pentagon, hexagon, octagon, star, rhombus ×2, trapezoid, block arrows ×4, cloud, heart, x-box, check-box | T | 🟡 | 19 kinds shipped (S3): rect, ellipse, diamond, pill, triangle, pentagon, hexagon, octagon, star, parallelogram, trapezoid, cylinder, document, speech bubble, cloud, heart, block arrow (right only), X box, check box. Open: arrow directions ×4, hand-drawn roughness, rounded-corner variants per shape |
| Label inside any geo, auto-contrast, wrap | T E | 🟡 | bound text works; overflow grow/clamp ❌ |
| Switch geo type of a selected shape, keeping size + text | T | ✅ | context bar shape-type button ▾ (S3); keeps size, label, bindings |
| Checkbox toggle by clicking the label (x-box/check-box) | T | ⏭ | |
| Text auto-resize when label outgrows the shape (growY) | T | ✅ | bound-label `containerGrowsTo` grows the shape height (verified on a sticky: 120 → 249) |
| Click / double-click enters label editing | T E | ✅ | |
| Dynamic resize mode (shape vs scale) | T | ⏭ | |

### E. Text
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Text tool click → auto-size text | T E | ✅ | |
| Text tool drag → fixed-width text box | T E | ✅ | S5: press-drag-release with the text tool creates a fixed-width box (width = drag span, min 40); right/left handles on a text block do the same |
| Double-click / Enter to edit, Esc to commit | T E | ✅ | |
| Inline rich text: bold, italic, underline, strike, H1–H3, bullet/numbered list, align | T E | ✅ | `CanvasTextToolbar` |
| Font size presets S/M/L/XL + custom | T E | ✅ | `CanvasStylePanel` |
| Font family choice (draw / sans / serif / mono, or hand / normal / code) | T E | 🟡 | Sans / Serif / Mono via `fontFamily` (CSS stacks) for text + bound labels, font-aware measuring/wrapping (S5); draw/hand fonts not included |
| Vertical alignment | T | 🟡 | bound labels inside geo shapes: top / middle / bottom (S5); free text auto-grows so align has no box to act on |
| Auto-size ↔ fixed-width toggle (W / Alt+W) | T E | ✅ | S5: W / Alt+W, style-panel Width row, or side handles |
| Empty text deleted on blur | T E | ✅ | verified live (S5 QA: click-create → blur → no block on disk) |
| Hyperlink on text (Ctrl+K) | T E | ✅ | S5: Ctrl/Cmd+K → link popover on the selected text block; style-panel Link field; underlined anchor opens a new tab |
| Link inside rich text | T | ❌ | per-block link only; inline links within a text block need rich-text nodes (deferred) |
| Scale text with shape (font scale factor) | T | 🟡 | text stays same size on shape resize |

### F. Sticky notes (new shape type)
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Note tool: click places a note, typing starts immediately | T E | ✅ | Sticky note tool (N) → `shapeKind: 'sticky'` + bound label in edit mode (S3) |
| Auto-size note to content (grow, wrap at width) | T | ✅ | wraps at width, height grows (S3); shrink-on-delete not wired |
| Note palette colours, dark-aware | T E | 🟡 | amber default + fill swatches from the context bar (S3); a dedicated note palette row is open |
| Clone handles (drag copy handle) | T | 🟡 | round clone handle on the selected note's corner — click drops a copy at +28/+28 (S3); drag-copy not wired |
| Adjacent snapping between notes | T | ❌ | open — notes move independently for now |
| Tab / Shift+Tab to move between notes | T | ✅ | spawns the next note beside the selected one and starts typing (S3) |

### G. Draw / pen
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Freehand stroke with smoothing (perfect-freehand-class) | T E | 🟡 | polyline points + `splines.ts`; no pressure taper |
| Pen/stylus pressure support (pointer events `pressure`) | T E | ❌ | |
| Stroke width presets thin/medium/bold | T E | ✅ | `strokePresets.ts` (2 / 3.5 / 6) |
| Stroke colour, dash, opacity | T E | ✅ | |
| Eraser: object erase (click + drag mark) | T E | ✅ | `useEraser` |
| Eraser: partial stroke erase | E | ❌ | |
| Draw shape auto-close + line snap | T | ❌ | |
| Highlighter strokes (wide, multiply) | T E | ❌ | |
| Touch / pen multi-pointer drawing | T E | ❌ | |

### H. Arrows, lines & connectors
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Line & arrow tool: drag to draw | T E | ✅ | |
| Click-click (two-point) line/arrow draw | T E | ✅ | arrow: click-click or drag-release commits a 2-point arrow (S4); line keeps Click-and-Flow multi-point (Enter / double-click / click on shape finishes) |
| Bind start/end to shapes; stay attached when shapes move; re-bind by dragging endpoint | T E | ✅ | `binding.ts` + `useBindingDrag`; 4 side handles + dots |
| Bind to lines/free points, precise snap kinds (center / edge / edge-point / none) | T | 🟡 | `ArrowBinding.side`, focus, gap, fixedPoint (side pins now saved in v2 binding records); still no snap-kind record and lines are not bind targets yet — carried past S4 |
| Routing: straight, curved (arc), elbow | T E | ✅ | `pathMode: elbow \| curved` + straight |
| Arc bend handle (middle handle drags curvature) | T | ✅ | ghost midpoint handle on any selected 2-point arrow: drag inserts a real bend waypoint, curved routes bend through it (S4; elbow too) |
| Elbow: draggable blue mid-segment waypoint handles | F T | ✅ | S4: elbow routes orthogonally through interior waypoints; midpoint handle inserts/drags the bend; verified on a bound flowchart arrow (waypoint committed to `points`) |
| Arrowheads: none, arrow, triangle, filled triangle, circle, diamond, reverse triangle, per end | T E | ✅ | 7 types `ArrowheadType` |
| Arrow label: inline editor + bound label moves with arrow | T E | ✅ | bound text (`boundText.ts`) |
| Arrow toolbar when an arrow is selected (style, colour, width/dash, head, snap mode, lock) | F T | ✅ | via `CanvasStylePanel` |
| Arrow colour / width / dash | T E | ✅ | |
| Flowchart keyboard: Ctrl+arrow adds a connected node, Alt+arrow moves between connected nodes | E | ✅ | S4: Ctrl+Arrow → 160×100 rect 72 px away + side-pinned elbow arrow, selects new node; Alt+Arrow hops to the connected node in that direction; combo swallowed so no browser history |

### I. Frames & groups
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Frame/section: drag to create, title header, rename | T E | ✅ | |
| Frame colour + background | T | 🟡 | pattern/background via style panel; verify |
| Moving a frame moves its children; dropping a shape in a frame adopts it | T E | 🟡 | verify both directions |
| Frame clips children (children outside bounds hidden/clipped) | T | ❌ | |
| Fit frame to content | T | ❌ | |
| Wrap selection in frame | E | ❌ | |
| Export selection / frame only | E | 🟡 | export is whole-canvas; format+scale ✅ |
| Groups: create/ungroup, bounds, move, resize, rotate | T E | ✅ | single level |

### J. Images & media
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Insert image from file picker / media popover | T E | ✅ | `MediaUploadPopover` |
| Image resize, aspect lock | T E | ✅ | |
| Image crop | E | ❌ | |
| Paste image from clipboard onto canvas | T E | 🟡 | S6: `paste` event with image files → image block (dataURL, 320×220, centred); live-untested with a real clipboard |
| Drag & drop files onto canvas (image, text, .md, .flowr.json?) | T E | 🟡 | S6: images → image block (dataURL), .txt/.md → text block at the drop point; .flowr.json / other files ignored; live-untested with real OS drag |
| Video block (Flowr extra: local video playback in canvas) | F | ✅ | keep |
| Web embed / bookmark / embeddable URL | T E | ⏭ | |
| Shape/sticker library (Excalidraw libraries, own stickers) | E F | ⏭ | |

### K. Styling
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Fill, fill opacity, stroke, stroke opacity | T E | ✅ | `CanvasStylePanel` |
| Stroke width presets thin / medium / bold | T E | ✅ | |
| Stroke style solid / dashed / dotted | T E | ✅ | |
| Shape opacity | T E | ✅ | |
| Corner radius preset (sharp / round) | T E | ✅ | `roundCorners` |
| Rotation | T E | ✅ | |
| Font size, text align, text colour | T E | ✅ | |
| Colour picker palette (fill + stroke swatches, custom colour) | T E | ✅ | `ColorPickerPopover` (554 LOC) |
| **Contextual style bar floating above the selection** (the tldraw feel) | F T | ✅ | `CanvasContextBar` (S2): colour fill+stroke, weight, text size (+custom), lock, duplicate, z-order, style-panel toggle, delete — portal layer above the panels |
| Shape-type dropdown inside the style bar | F T | ✅ | shape-type button ▾ on the contextual bar (S3) |
| Copy styles / paste styles (Ctrl+Alt+C / V) | E | ❌ | |
| Draw-tool defaults remembered: last used style becomes next shape's style | T E | 🟡 | verify per-tool defaults |
| Canvas background colour + pattern (none/grid/dots) + opacity | F E | ✅ | |
| Light/dark theme tokens (no hard-coded colours in canvas chrome) | F | 🟡 | audit in S2 |

### L. Arrange
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Bring forward / backward, to front / to back (Ctrl+] / [ , Shift variants) | T E | ✅ | `zOrder.ts`, layers panel |
| Layers panel (list, reorder, select, lock, hide) | F T | ✅ | `CanvasLayersPanel` (1,240 LOC) |
| Align left/center/right/top/middle/bottom | T E | ✅ | |
| Distribute horizontally / vertically | T E | ✅ | |
| Flip horizontal / vertical | E T | ✅ | `flipH`, `flipV` |
| Duplicate (Ctrl+D) | T E | ✅ | |
| Delete (Del / Backspace) — arrows too, bound labels go with them | T E | ✅ | |
| Lock | T E | ✅ | locked blocks are pointer-events none on the canvas (S6) — select via Layers to unlock |

### M. Clipboard, import/export
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Copy / cut / paste selection (Ctrl+C/X/V) inside a board; pasted at cursor, +offset, bindings inside the copied set remapped | T E | ✅ | S6: internal clipboard + engine `pasteBlocks`; labels & frame children collected; internal bindings/parents/groups remapped; pasted at the viewport centre (not cursor) |
| Copy between canvases / tabs | T E | ❌ | |
| Plain-text paste → text shape at cursor | T E | 🟡 | S6: Ctrl+V with an empty internal clipboard reads the system clipboard as text (viewport centre, not cursor); live-untested (clipboard permission) |
| Paste URL/link onto a shape → hyperlink | T | ❌ | |
| Copy selection as PNG to clipboard (2×) | E F | ✅ | `copyCanvasToClipboard` |
| Export PNG / JPG / SVG + scale | E F | ✅ | style panel export block (`format: png\|jpg\|svg`, `scale`) |
| Export selection only / transparent background / with-or-without grid | T E | ❌ | |
| Export whole board JSON (`.flowr.json` copy/import) | T E | ⏭ | file already in vault |
| Paste Mermaid → editable shapes | E | ⏭ | |

### N. History
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Undo / redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z) + bottom-bar buttons | T E | ✅ | `useCanvasHistory` |
| Granularity: one history mark per user action | T E | ✅ | `mark()` diffs since the last mark; same-key marks merge (nudge burst) (S1) |
| Per-shape history marks (only changed shapes stored) | T | ✅ | `engine/history.ts`, 200 deep, keyed coalescing (S1) |
| Undo covers pages, style changes, bindings, z-order | T E | 🟡 | style/bindings/z-order yes (shape marks); page add/remove/rename not undoable yet |
| History depth | T E | 🟡 | 100 entries |
| Redo stack cleared on new action | T E | ✅ | |

### O. Pages
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Multiple pages per canvas file, page switcher ("Page 1 ▾" top-left) | T F | ✅ | S7: `CanvasPagesMenu` chip + menu (switch, rename, duplicate, delete, add; `n / total` + shape counts) |
| Add / rename / delete / duplicate page | T | ✅ | S7 (engine methods + menu; delete disabled on last page) |
| Move shapes between pages (cut → switch → paste) | T | ✅ | S7 verified live: Ctrl+X → switch page → Ctrl+V lands on the active page |
| Pages in the data model + undoable page ops | T | ✅ | S7: page ops push `pagesBefore/pagesAfter` history entries — undo/redo restore pages + active page (verified live: delete → undo → copy back, redo → gone) |

### P. Discovery & help
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Command palette: canvas-scoped actions (zoom fit, export, group, align…) | E | 🟡 | S7: canvas action registry (`canvasCommands.ts`) feeds `/canvas`, `/zoom`, `/find`, `/page`… commands (zoom fit/in/out/100%, select all, undo/redo, find, shortcuts, grid snap, view-only, add page, paste, sticky tool); export/group/align not registered yet |
| Find text in canvas (Ctrl+F) | E | ✅ | S7: `CanvasFindBar` — matches content + bound labels, `i / n`, Enter/Shift+Enter cycles, selects + centres, Esc closes |
| Keyboard shortcuts sheet (?) | E T | ✅ | S7: `CanvasShortcutsSheet` (? key or bg menu), 3 groups × shortcuts, Esc/backdrop closes |
| Right-click shape context menu | T E | ✅ | duplicate / z-order / lock / delete set |
| Right-click canvas context menu (select all, paste, zoom fit, add page) | T | ✅ | S7: `CanvasBgMenu` — Select all, Paste, Zoom to fit, Find, Add page, Toggle grid snap, View only, Shortcuts |

### Q. Feedback & polish
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Snap guides + hover bind dots | F T | ✅ | |
| Selection chrome: resize + rotate handles, group box | T E | ✅ | |
| Hover highlight on shapes | T | 🟡 | bind dots only |
| Shape enter/exit animation, tool tile transition | T | ❌ | CSS, cheap in S2 |
| Cursor, focus ring and keyboard accessibility on all chrome | T E | 🟡 | aria-label + aria-pressed/haspopup/expanded on all S2 chrome; focus-ring audit still open |
| Multi-pointer / touch gestures (pinch zoom, two-finger pan) | T E | 🟡 | ctrl+wheel pinch is desktop-only |

### R. Keyboard map (target)
| Key | Action | Status |
|---|---|---|
| V / H / R / O / D / A / L / P / T / I / F / E | tools | ✅ |
| Space (hold) | pan | ✅ |
| Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z | undo / redo | ✅ |
| Ctrl+G / Ctrl+Shift+G | group / ungroup | ✅ |
| Ctrl+D | duplicate | ✅ |
| Delete / Backspace | delete | ✅ |
| Arrows / Shift+Arrows | nudge | ✅ |
| Ctrl+A | select all | ❌ |
| Ctrl+C / X / V | copy / cut / paste | ❌ |
| Ctrl+] [ / +Shift | z-order | 🟡 verify |
| Ctrl+Shift+L | lock | 🟡 verify |
| Ctrl+Alt+C / V | copy / paste style | ❌ |
| Ctrl+K | hyperlink | ❌ |
| Shift+1 / 2 / 3 | zoom fit / selection | ❌ |
| Ctrl+0 / + / - | zoom | 🟡 buttons yes, keys verify |
| Ctrl+/ or Ctrl+Shift+P | command palette | ✅ (global) |
| Ctrl+F | find in canvas | ❌ |
| Q | tool lock | ❌ |
| W / Alt+W | auto-size / fixed text | ❌ |
| ? | shortcuts sheet | ❌ |
| Ctrl+Shift+E | export dialog | 🟡 verify |
| Shift+H / Shift+V | flip | 🟡 verify |
| Shift+Alt+arrows / Alt+H/V | align / distribute | ❌ keys |
| Ctrl+Shift+arrows | align | ❌ |
| Ctrl+arrow / Alt+arrow | flowchart add / navigate | ❌ |

### S. AI & agent
| Capability | Ref | Status | Notes |
|---|---|---|---|
| "Ask AI" pill in the toolbar → chat scoped to the board | F | ❌ | |
| Agent reads board: outline (pages, shapes, text, connectors) into context | F | ❌ | no canvas tools in `src/lib/agent/tools/` |
| Agent writes board: create / update / delete shapes, text, notes | F | ❌ | |
| Agent connects shapes (arrow with bindings, label) | F | ❌ | |
| Agent arranges: auto-layout / align / move / z-order | F | ❌ | |
| Agent exports (PNG/SVG to file) | F | ❌ | |
| Agent tools register in the Slice 5 tool registry with approval cards | F | ❌ | |

### T. Collaboration & versioning
| Capability | Ref | Status | Notes |
|---|---|---|---|
| Comments with thread markers + side panel | F T | ⏭ | v0.2 |
| Version history snapshots (clock icon top-right) | F T | ⏭ | v0.2 |
| Real-time multiplayer / cursors / presence | T E | ⏭ | non-goal, local-first |
| Shared links / E2E collaboration | E | ⏭ | non-goal |

### U. Persistence & format
| Capability | Ref | Status | Notes |
|---|---|---|---|
| `.flowr.json` round-trip (load → edit → save → reload identical) | F | ✅ | adapter + canvasFormat tests; live-checked on a legacy v1 QA canvas (S1) |
| Adapter maps to **native Flowr records** (not Excalidraw element schema) | F | ✅ | Format v2, `engine/adapter.ts` (S1) |
| Pages inside the file | T | ✅ | `CanvasFile.scene.pages` + `bindings[]` (S1) |
| External edit arrives via vault sync → reload if clean, toast if dirty | F | 🟡 | canvas fingerprint sync exists; toast verify |
| Assets under `assets/canvas/<sha1>.<ext>` (never base64 in JSON) | F | 🟡 | verify image insertion path |
| Autosave debounce + flush on blur/tab close/PUT failure retry | F | 🟡 | verify; add save-state dot |
| Cell/space naming in canvas code vs "vault" vocabulary | — | 🟡 | pass in S1 |

## 5. Biggest gaps today (ranked)

1. **Engine/state layer** — zustand global blocks, naive history, 2.2k-line page, no transactions.
2. **Chrome** — no contextual style bar above selection; no shape picker; toolbar split in two bars; no save-state dot.
3. **Missing shapes** — no sticky notes; geo set is 3 shapes; no shape switching.
4. **Pages** — absent from model and UI.
5. **Clipboard** — no internal copy/cut/paste, no image paste, no file drop, no text paste.
6. **Text** — fixed-width text, font family, auto-size/grow, links.
7. **Connectors** — arc bend handle + elbow waypoint handles are stubs; no flowchart keyboard.
8. **Navigation** — zoom-to-fit, select-all, find, shortcuts sheet, tool lock.
9. **Snapping** — no grid snap, no gap snapping, locked shapes still hit-testable.
10. **AI** — nothing on the board side yet.

## 6. Slice plan (Option B)

Each slice ends with: `tsc` clean, tests, a manual verify pass, one commit.

- **S1 — Engine core + Format v2.** `src/lib/canvas/engine/` (records, store, transactions, history
  marks, selection, camera, binding records, pages in the model) + `adapter.ts` (CanvasFile v2 ⇄
  store, v1 migration) + port the existing canvas component to read/write the store; drop
  `state.blocks` canvas slice; delete `flowrFile.ts`; update `canvasFormat.ts` comment.
  *Verify:* open today's canvases → identical render; move/resize/rotate/undo/redo; reload; external
  edit reload; round-trip test; Brain Map untouched.
- **S2 — Chrome v2.** Bottom pill toolbar (tools, zoom, undo/redo, Ask AI slot), contextual style
  bar above selection, shape picker grid, text-size menu, pen presets popover, save-state dot,
  hover/hover-tile polish, accessibility pass.
- **S3 — Shape set.** Sticky notes (create, edit, grow, colours, clone handle, figure tab nav),
  full geo set (hexagon, parallelogram, cylinder, document, speech bubble, cloud, triangle, star,
  block arrows, pill…), switch-geo-type, click-to-create.
- **S4 — Connectors v2.** Arc bend + elbow waypoint handles, click-click draw, snap kinds,
  bind to lines, flowchart keyboard, re-bind behaviour.
- **S5 — Text v2.** Fixed-width text, font family, vertical align, auto-size/grow, hyperlink.
- **S6 — Editing UX.** Select-all, focus groups, nested groups, grid + gap snapping, tool lock,
  internal copy/cut/paste (+ cross-canvas), plain-text paste, image paste, file drop, zoom-to-fit.
- **S7 — Pages & navigation.** Page switcher, add/rename/duplicate/delete, move shapes between
  pages, find in canvas, shortcuts sheet, minimap, read-only mode, command palette actions.
- **S8 — AI ✅ (2026-12-27).** Board read/write agent tools (`list_design_pages`, `read_design_page`, `create_design_page`, `add_shapes`, `update_shape`, `delete_shapes` (approval), `connect_shapes`, `arrange_shapes`, `edit_design_pages`, `export_design_page` → svg/png/pdf; plan `docs/s8-design-agent-plan.md`); board SVG renderer + `htmlToPng`; "Ask AI" pill passes the open board as the chat's view context; `design-pages` bundled skill + prompt rule; dirty-engine guard so external writes never clobber unsaved edits.

## 7. Non-goals (first cut)

Real-time multiplayer, cloud sync, shared links, E2E collaboration, embeds/video/audio beyond the
existing video block, laser pointer, handwriting recognition, Mermaid import, libraries, minimap
(until S7), comments + version history (v0.2).
