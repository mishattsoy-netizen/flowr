---
name: design-pages
description: Use when a design should live on an editable Flowr design page (board) — posters, flyers, social posts, app mockups, UI/UX boards, wireframes the user keeps editing; compose with the canvas tools and export svg/png/pdf
bundle: design
source: bundled
version: 1
---

- **The board is the medium, not HTML.** For anything the user will keep editing in Flowr, build it on a design page with the canvas tools (`create_design_page`, `add_shapes`, `update_shape`, `connect_shapes`, `arrange_shapes`, `edit_design_pages`, `read_design_page`, `export_design_page`). HTML + `export_document` stays for printable documents, slide decks and coded interactive pages.
- **Never use `run_command` for design-page work.** No shell, no converters, no image scripts. Reading the board = `read_design_page`; exporting = `export_design_page`.

# Design Pages — Editable Posters, Mockups & UI Boards

A design page is a canvas (`notes/<title>.flowr.json`) made of a **frame** (the artboard) and shapes, stickies, text, bound labels and connectors on top. The user can drag, edit and restyle everything afterwards, and the export is exactly the frame. Treat it like a Figma frame, not a drawing.

## When to Use

- Posters, flyers, event cards, social posts (1:1, 4:5, 9:16), quote cards, covers — when the user wants to **keep editing** them in Flowr.
- App / web mockups and UI/UX boards: screens as frames, nav bars, cards, buttons, annotations, flow arrows between screens.
- Wireframes, flowcharts, mood boards, hero-section sketches, pitch one-pagers.
- Not for: PDFs/reports/decks (`design-document`, `design-slides`), live HTML pages or widgets (`design-web`, `interactive-pages`), quick throwaway scribbles.

## Artboard sizes (the frame)

| Deliverable | Frame (w×h) |
|---|---|
| Poster (A-series feel) | 1080×1350 (4:5) or 1080×1536 |
| Square social | 1080×1080 |
| Story / reel cover | 1080×1920 |
| OG / link card | 1200×630 |
| Desktop screen mockup | 1440×900 |
| Mobile screen mockup | 390×844 |
| Slide-like board | 1280×720 |

Create the page with the frame already sized: `create_design_page({ title, width, height })`. One deliverable = one page; multi-screen flows go on extra pages (`edit_design_pages({ op: "add", name })`) or as several frames on one page.

## Rules

1. **Design system first.** `list_design_systems` → `read_design_system` (slug + tokens). Pull colours, fonts, spacing and the type scale from the system's tokens; never invent a rainbow. Tokens are hex/rgba strings — the board has no CSS variables from the system.
2. **One message per artefact.** State it in one line before placing anything ("Launch night: big title, date, one info card"). Pick the focal point (usually the headline) and make it 3–4× bigger than body text.
3. **Grid, margins, breathing room.** Keep 64–96 px outer margins on posters, 24–32 px on mobile frames, 12–16 px inner padding of cards. Left-align text by default; centre only symmetric hero blocks. Use `arrange_shapes` (`align-left`, `row`, `column`, `distribute-v`, `grid`) instead of eyeballing.
4. **Contrast is automatic but check it.** Shapes get a light fill by default and their bound label turns dark automatically; a dark or transparent fill gets light text. When you set `fill`/`textColor` yourself, keep a ≥4.5:1 contrast — dark text (`#1c1c1b`, tokens' ink) on light fills, light text (`#eeeee8`, `#f4f1e8`) on dark ones. Never rely on thin light text over a busy shape.
5. **Type scale from tokens.** e.g. display 96–140, H1 56–72, H2 36–48, body 24–32, caption 16–20 (posters); halve for mobile frames. Weights are not available — hierarchy comes from size, colour and spacing. Fonts: `sans` (app typeface), `serif` (editorial), `mono` (labels/code).
6. **Real copy, no lorem, no placeholder icons.** Write the actual headline/date/CTA. For icons use geometry (ellipse, star, diamond, block-arrow, check-box) or short mono glyphs — no emoji mountains.
7. **Draw back-to-front in ONE or two `add_shapes` calls.** Background rect → panels/cards → large shapes → text → labels → accents → connectors. 10–30 objects in a batch is normal; split above ~40 per call.
8. **Labels belong to shapes.** Passing `text` on a shape entry creates its centred label (fonts: `fontSize`, `fontFamily`, `textAlign`, `verticalAlign`, `textColor`). Use `text` on a shape instead of a floating text block whenever the text sits inside it.
9. **Connectors between screens/blocks use `connect_shapes`** (bound both ends, follow the shapes), `pathMode: "elbow"` for UI flows, optional `label`.
10. **Verify before delivering.** `read_design_page` → check ids, positions, sizes, missing text; fix with `update_shape`; then `export_design_page`.

## Process

1. Decide the deliverable and size; state the one message and the 3–4 blocks (headline, key info, CTA / detail, accent).
2. `list_design_systems` → `read_design_system` → note 4–6 concrete colours + 2 font families + the spacing rhythm you will use.
3. `create_design_page({ title, width, height })` (or `list_design_pages` → `read_design_page` if editing an existing page the user named).
4. `add_shapes` batch 1: frame fill (rect covering the frame), large colour blocks, cards/panels, big geometry (star, ellipse, block-arrow).
5. `add_shapes` batch 2: text blocks (headlines, body, captions) and shape-bound labels; then `arrange_shapes` to align rows/columns and `connect_shapes` for flow arrows.
6. `read_design_page` — sanity check: every text present, nothing outside the frame, margins respected, contrast readable. Fix with `update_shape` (move/resize/recolour/text).
7. `export_design_page({ format: "png", scale: 2 })` (also `"svg"` when the user wants vector) and return the file pill plus the canvas pill `[title](flowr:canvas/<id>)`. Mention what can be edited next.
8. For multi-screen mockups, repeat 4–6 on a new page (`edit_design_pages({ op: "add" })`), then connect screens with `connect_shapes` or note the flow in text.

## Canvas tools cheat sheet

| Tool | Use |
|---|---|
| `list_design_pages` / `read_design_page` | find boards, list objects `{id,type,kind,text,x,y,w,h,z,labelId?}` |
| `create_design_page` | new file + page + frame (width/height) |
| `add_shapes` | batched objects: `kind` geo (rect, ellipse, diamond, pill, triangle, pentagon, hexagon, octagon, star, parallelogram, trapezoid, cylinder, document, bubble, cloud, heart, block-arrow, x-box, check-box), `sticky`, `arrow`, `line`, `freedraw`; `type: "text"` blocks; `roundCorners`, `rotation`, `opacity`, `fill/fillOpacity/stroke/strokeWidth/strokeStyle`, `fontSize/fontFamily/textAlign/verticalAlign/textColor`, `group`, `z` |
| `update_shape` | move/resize/retext/recolour/switch kind; text on a shape creates its label |
| `connect_shapes` | arrows bound to shapes (auto sides, `side`, `fixedPoint`, `waypoints`, `pathMode`) |
| `arrange_shapes` | align-*, distribute-*, row, column, grid |
| `delete_shapes` | removes objects (approval card) |
| `edit_design_pages` | add / rename / duplicate / activate / delete pages |
| `export_design_page` | svg / png (scale 1–3) / pdf of a page; frame = exact artboard |

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I'll build the poster as HTML and screenshot it — faster." | Then the user cannot edit it in Flowr. Design pages exist for editable deliverables; use HTML only for documents/decks. |
| "I'll add shapes one call at a time as I think." | Slow and fragmented; plan the blocks, then send 1–2 `add_shapes` batches. |
| "I'll eyeball positions." | Use the grid in the Artboard sizes table and `arrange_shapes`; read the page back and fix overflow. |
| "Emoji and gradients will carry the layout." | No gradients on the board and emoji render as text glyphs; rely on type scale, colour blocks and restraint. |
| "I'll skip reading the design system, I know a nice palette." | The user picked a system; tokens keep series and brand consistent. |
| "Close enough — export without reading back." | Missing label text or a shape outside the frame is the #1 defect. `read_design_page` first, then export. |

## Red flags

- Text placed as a floating block where it sits inside a card or button (it will not move with the card) — use the shape's `text` label.
- White text on a white/light fill, or dark text on a dark fill (check `textColor` you set manually).
- Elements outside the frame bounds — the export crops to the frame, so they silently disappear.
- Font sizes below 16 on a poster or below 11 on a mobile frame; walls of text with no focal point.
- More than 2–3 colours from outside the design system; pure `#000`/`#fff` where the system uses off-white/off-black.
- Exporting without `read_design_page`, or reporting success without an export pill.
