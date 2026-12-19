# Flowr Whiteboard — scope (v0.1+)

> Captured 2026-12-20 after seeing Claude's Whiteboard (tldraw-style). Supersedes the
> "fork Excalidraw" decision (#19) for the canvas engine. Status: **scoped, not started**.

## Goal

A dark, minimal infinite whiteboard that feels like tldraw / Claude's Whiteboard:
floating pill toolbars, contextual style bar above the selection, blue drag handles for
shapes and connectors, inline text in shapes, and an "Ask AI" pill that can read and
write the board. Built on Flowr's design system (surfaces, hover, radius, medium weights).

## Engine decision (open before build)

Reference: https://github.com/tldraw/tldraw — open-source React whiteboard SDK.

- **Option A — tldraw SDK.** Fastest to the tldraw feel (camera, arrow binding with elbow
  routing + mid-segment handles, shape geometry, undo/redo, export). **Licence caveat:**
  tldraw is not MIT — the free tier shows a watermark and a commercial licence is required
  to remove it / for paid products. Flowr is MIT and portfolio-facing: verify the current
  licence terms and pick the watermark-on or licence path before adopting. Pin the version.
- **Option B — own canvas engine, tldraw-style chrome.** Keep the existing custom canvas
  geometry and rebuild the toolbars/interactions after this spec. More work, no licence
  question, full design control.
- Either way: the vault file stays Flowr's `.flowr.json` canvas format — a thin adapter
  maps engine state ⇄ `CanvasFile` (elements, appState/viewport, background).

## Feature inventory (from the reference screenshots)

### Canvas & chrome
- [ ] Infinite canvas, dark grid/dot background, pan (hand / space / wheel) + zoom (ctrl+wheel, pinch).
- [ ] Top-left "Page 1 ▾" page switcher (pages inside one whiteboard file).
- [ ] Top-right: version history (clock), comments toggle, **Export** dropdown (PNG / SVG / copy).
- [ ] Expand / side-panel toggle in the tab bar; whiteboard is a normal note-type entity in a tab.

### Bottom floating toolbar (pill, dark, centred)
- [ ] Select (pointer) · Hand · Text (T) · Note/sticky · Pen/brush · Shape picker (square ▾) · Colour/style picker · Sticker/emoji (smiley) · **Ask AI** pill (replaces "Ask Claude").
- [ ] Tool presets popover above the pen (e.g. pencil, marker, highlighter, brush, eraser) with a live visual preview.
- [ ] Active tool = blue-tinted tile.

### Shapes
- [ ] Shape picker grid: rectangle (rounded), ellipse, diamond, hexagon, parallelogram, cylinder, document/note, speech bubble, cloud, arrow/line, person, text.
- [ ] Drag to draw, resize via corner/edge handles, rotate handle; rounded default corners.
- [ ] Default fill: light grey card on dark board; text auto-contrast.
- [ ] Double-click / Enter → inline text editing (contenteditable) inside the shape; text wraps with overflow fade/clamp as in reference.
- [ ] Multi-select: marquee, shift-click, selection bounding box with handles, group move.
- [ ] Lock (padlock), duplicate, delete, z-order (forward/back).

### Contextual style bar (floating above selection)
- [ ] Shape-type dropdown (switch between the shapes above, keeps size/text).
- [ ] Text style: "Body 16 ▾" menu — Small 14, Body 16, Large 28, Extra large 48, Huge 96, Custom › — plus Bold / Italic / Underline.
- [ ] Colour swatch + chevron (fill palette; stroke palette for lines/arrows).
- [ ] Alignment, bulleted / numbered list, link (URL popover with check), lock, comment marker.
- [ ] All popovers in Flowr's menu style (12px shell, 8px rows, hover-bg highlight).

### Connectors / arrows
- [ ] Four blue drag handles on a selected shape (top / right / bottom / left) → drag to another shape to connect.
- [ ] Arrowhead styles (dropdown), arrow colour, stroke width / dash, snap mode (normal / straight / elbow).
- [ ] Elbow routing around shapes (reuse Flowr's brain connector router), with **draggable blue mid-segment handles** to reshape individual bends (tldraw-style waypoints).
- [ ] Arrow label editor popover (icon + input + ✓) shown inline on the connector.
- [ ] Arrow toolbar when an arrow is selected: style dropdown, colour, width/dash, arrowhead, snap, lock, comment.

### AI ("Ask AI" pill)
- [ ] Pill button in the bottom toolbar opens the chat/AI panel scoped to the board.
- [ ] Agent tools over the board: read board outline, add/update/delete shapes, connect shapes, arrange layout (registers with the Slice 5 tool registry).

### Comments (optional v0.2)
- [ ] Thread markers on shapes and a side list ("Tab 1", "New tab…" tabbed panel shows the reference is an artifact-style panel: keep as comments / AI tabs).

## Non-goals for the first cut

- Real-time multiplayer, cloud sync, embeds/video/audio, laser pointer, min-map beyond zoom controls,
  library of assets, handwriting recognition.

## Deliverables

1. Engine spike (Option A vs B) with licence check + a throwaway board wired to `.flowr.json`.
2. Adapter: `.flowr.json` scene ⇄ engine store (round-trip test).
3. Chrome per this spec: bottom toolbar, style bar, shape picker, text size menu, pen presets.
4. Connectors with elbow router + waypoint handles + label popover.
5. Export (PNG/SVG) and pages.
6. Agent tools + "Ask AI" pill (with Slice 5).
