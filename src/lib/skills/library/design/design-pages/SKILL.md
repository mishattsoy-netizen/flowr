---
name: design-pages
description: Use when a design should live on an editable Flowr design page (board) — posters, flyers, app mockups, UI boards, wireframes, one-pagers; built from the vault design system tokens (default flowr) with the canvas tools, exportable as svg/png/pdf
bundle: design
source: bundled
version: 3
---

- **The design system is the style.** Before drawing anything call `design_tokens` (or `read_design_system`): it returns the vault's active system (default **flowr** light mono) as colour roles, font roles, weights, type scale, radii, shadows and rules. Every fill, stroke, text colour, font family, weight and radius on the page comes from that sheet. **Never invent a palette** — no "tasteful" cream, amber, neon or gradient you brought from memory.
- **One system everywhere.** The same `design/<slug>/` drives HTML/PDF deliberables (tokens.css), interactive pages and design pages. A poster, a PDF and a landing mockup made in the same vault must look like siblings. Open `design/<slug>/preview.html` mentally as the reference; the `add_components` UI kit is already themed by the active system.
- **Never use `run_command` for design-page work.** Read the board with `read_design_page`, export with `export_design_page`.

# Design Pages — Editable Posters, Mockups & UI Boards (design-system driven)

A design page is a canvas (`notes/<title>.flowr.json`): a **frame** (the artboard) plus shapes, text, labels and connectors. The export is exactly the frame. The user keeps editing it afterwards.

## When to Use

- Posters, flyers, social cards, covers, one-pagers — when the user wants to keep editing them in Flowr.
- App / web mockups and UI/UX boards: browser or phone frames, nav, hero, cards, inputs, buttons with links, flow arrows between screens.
- Wireframes, flowcharts, diagrams, pitch one-pagers on a board.
- Not for: PDFs/reports/decks (`design-document`, `design-slides`), live HTML pages or widgets (`design-web`, `interactive-pages`).

## Workflow (numbered, do not skip 1)

1. `design_tokens` — read the active system (pass `name` only if the user named another). Note its ground, surface, ink tones, rules, **one** accent colour, font roles and radii.
2. Decide the deliverable, artboard size (table below) and ONE message; sketch 3–5 blocks on paper in your head (title → deck → body/content → accent moment → meta/footer).
3. `create_design_page({ title, width, height })` — new board with a frame. (Or `list_design_pages` / `read_design_page` to edit an existing board.)
4. Background: one `rect` covering the frame in `ground` (never `#ffffff`).
5. UI furniture first: `add_components` (already themed: button/input/card/navbar/browser/phone/toggle/avatar/chip/tabs). Frames (`browser`, `phone`) return their `inner` box — place page content inside it only.
6. Content with `add_shapes`, using **exact token values**: display headings in `fontFamily: "serif"` (system display) at weight `heading` (500 — never 700/800), body in `"sans"` at 400 with `ink` / `ink-70`, mono labels only for real metadata (11–12 px, `ink-60`), cards = surface + `rule-12` hairline + radius `card`, rules = `rule-12` hairlines.
7. Accent discipline: exactly ONE accent moment on the page (a rule, a bar, one shape, a key numeral) — not buttons + chips + orb + bar all at once. Brand blue only for links/actions.
8. `read_design_page` — verify: every text present, paragraphs wrapped (give text blocks `width`), nothing outside the frame, margins even, contrast (ink on ground/surface, on-accent text on accent).
9. `export_design_page({ format: "png", scale: 2 })` (svg/pdf on request — links on buttons stay clickable in svg/pdf) and return the file pill + `[title](flowr:canvas/<id>)`.

## Artboard sizes

| Deliverable | Frame (w×h) |
|---|---|
| Poster 4:5 / A-series feel | 1080×1350 |
| Square social | 1080×1080 |
| Story / reel | 1080×1920 |
| OG / link card | 1200×630 |
| Desktop page mockup | 1440×900 |
| Mobile screen mockup | 390×844 |
| A4 one-pager on the board | 794×1123 |

## Rules

1. **Tokens only.** Colours, radii, weights, font families, spacing steps come from `design_tokens`. A hex that is not in the sheet is a bug (exception: pure device chrome like a phone bezel may use the system ink).
2. **Weights are the system's**: body 400, headings 500, strong/buttons 600. Flowr's display face (Crimson Text) only ships 400/600/700 — asking for 800 gives a fake bold. Hierarchy comes from SIZE and SPACE, not weight.
3. **Type scale from the system, scaled for the medium**: posters/mockups multiply the display family (e.g. h1 30 → 72–120 on a poster, 44–72 on a desktop mockup); body never below 14 (posters 18–22, mockups 15–18); labels 11–12. Keep the system's families: display serif for titles, sans for body/UI, mono for code/meta.
4. **Flat by default.** The system has no card shadows (`shadows.none`); use `rule-12` hairlines + surface tone for cards. Shadows only on floating device frames (browser/phone) if the system allows, never on every card.
5. **No decorative kicker/eyebrow above the title** (the system forbids it): the page starts with the title (+ optional muted deck). Small mono labels only where they carry information (form label, table head, footer meta).
6. **One accent moment per page; blue only for links/actions.** Accent is punctuation. Do not gradient the accent unless the system's tokens define a gradient.
7. **Margins & rhythm**: posters 72–96 px margins, mockups 24–32 px inside frames (56–72 on desktop hero), phone content 16–20 px inside `inner`. Vertical rhythm from the spacing steps (multiples of 4/6/8…28). Align everything to one grid; use `arrange_shapes` rather than eyeballing.
8. **Real copy, no filler.** Actual title/date/CTA/price. No lorem, no emoji icons — use `kind: "icon"` from the 30-icon stroke set in ink/ink-70 (one or two, functional).
9. **Labels belong to shapes**: pass `text` on a shape for text inside cards/buttons/nodes. Paragraphs are text blocks WITH a `width` (auto-fixed-width → wraps).
10. **Links**: `link` on buttons/cards that are CTAs — ctrl/cmd-click on the board, clickable in SVG/PDF.

## Anti-"AI look" checklist (hard no's)

- No cream/brown "editorial" palette, amber gradient orbs, glow shadows, neon glows — flowr is **light mono**: `#F2F2F0` ground, near-black ink, one orange accent, hairline rules, Crimson serif titles, DM Sans body.
- No 700/800-weight tracked-tight display type, no letter-spacing hacks beyond the system (labels +0.06em only).
- No stacked pill chips, no uppercase hype kickers ("NEW — ..."), no fake stat rows, no emoji, no rainbow categories.
- No rounded-everything: radii from the family (chip 5, control 8, card 12, panel 16).
- No centred body paragraphs, no walls of text, no decorative icons in circles.
- No element styled with a colour outside the token sheet.

## Recipes

### Poster (1080×1350, flowr)
1. `ground` rect over the frame (0,0,1080,1350).
2. Title: display serif 500, 84–112 px, 2 lines, `ink`, at x=84 y=96 (no kicker above it). Optional deck line sans 22–24 px `ink-70`, fixed width 560.
3. One accent moment: a 6–8 px tall accent bar (or one accent square) at the title's top-left, OR one word/number in accent — not both plus a chip.
4. Content card: surface rect radius 12, `rule-12` border, padding 28–32; inside: label mono 12 `ink-60`, value display serif 30–36 `ink`, detail sans 16 `ink-70`.
5. Footer row (optional): mono 12 `ink-60` left + right, at y = 1350−84.
6. Check: contrast, even margins, accent count = 1, no shadow.

### App / web mockup (1440×900 desktop, 390×844 mobile)
1. Frame = device size; `add_components` → `browser` (x 40, y 40, 1360×820, `shadow: true`) or `phone` (x 0, y 0, 390×844); keep the returned `inner` box.
2. Fill `inner` with `ground` (rect, radius 0 inside browser; inside phone use the inner box as is), then content after it.
3. Browser page in flowr: `navbar` component across the top of `inner` (brand display serif, 3 sans links `ink-70`, primary (ink) CTA). Hero: H1 display serif 500 at 56–64 px (2–3 lines), paragraph sans 17–18 `ink-70` fixed width 560, primary button + secondary (surface + rule-12) with links. Feature row: 3 cards (surface, rule-12, radius 12) each with a small icon `ink-70`, h3 serif 20, body sans 15 `ink-70`.
4. Phone screen: mono label 12 `ink-60`, title serif 26, surface cards, one accent primary button with link, input, toggle, tabs — 18 px padding from `inner`.
5. Device frame: flat unless the system allows a shadow; border `rule-15`, radius `panel` (browser) / 44 (phone bezel in ink).
6. Check every block against `inner`: ≥ 32 px free below the last element.

### Diagram / flow (flowr light, e.g. 1280×720)
1. `ground` rect; title serif 30–36 `ink` + deck sans 16 `ink-70`.
2. Nodes: surface rects radius 12 border `rule-12`, 240–280×92–110, equal gaps 64; label inside via shape `text` (sans 16 600 `ink`). Highlight exactly ONE node with the accent (fill accent, text `onAccent`).
3. Connectors: `connect_shapes` `pathMode: "elbow"`, stroke `ink` at `rule`-weight (1.5–2, `stroke: "<ink>"`), small labels sans 13 `ink-60`; no arrows where flow is obvious? Keep one direction arrowheads.
4. Nothing floats; footer mono 12 `ink-60` optional.

### A4 one-pager (794×1123, flowr — mirrors the PDF style)
1. `ground` rect; margins 56–64; title serif 34–40 `ink`; deck sans 16 `ink-70`; hairline `rule-12` between sections only (never under a heading).
2. Sections: h2 serif 22 `ink` (margin-top 28), body sans 15/1.5 `ink`, strong 600; callout = surface rect radius 8 border `rule-12` with a 3 px accent left bar (this is the one accent moment); table-like rows with `rule-10` bottom hairlines; footer mono 11 `ink-60` in normal flow.

## Tools cheat sheet

| Tool | Use |
|---|---|
| `design_tokens` | THE token sheet for the active system — call first |
| `list_design_pages` / `read_design_page` | find boards, list objects `{id,type,kind,text,x,y,w,h,z,labelId?}` |
| `create_design_page` | new file + page + frame (width/height) |
| `add_components` | themed UI kit: button (link, variant primary [system ink] | accent [the one accent CTA] | secondary | ghost | light, size), input, card, navbar (brand, items, link), browser + phone (return `inner`), toggle, avatar, chip, tabs. Result includes the `palette` used — reuse it in `add_shapes`. |
| `add_shapes` | batched objects: geo kinds (rect, ellipse, diamond, pill, star, block-arrow, …), `sticky`, `arrow`, `line`, `icon` (+ `icon` name), `type: "text"`, `type: "frame"`; style fields: `fill/fillOpacity`, `stroke/strokeWidth/strokeStyle`, `cornerRadius`, `gradient`, `shadow`, `fontSize/fontFamily/fontWeight/letterSpacing/textAlign/verticalAlign/textColor`, `link`, `group`, `z` |
| `update_shape` | move/resize/retext/recolour/switch kind/re-link |
| `connect_shapes` | bound arrows (auto sides, `pathMode` elbow/curved, label) |
| `arrange_shapes` | align-*, distribute-*, row, column, grid |
| `delete_shapes` | remove objects (approval card) |
| `edit_design_pages` | add / rename / duplicate / activate / delete pages |
| `export_design_page` | svg / png (scale 1–3) / pdf; frame = exact artboard; links stay clickable in svg/pdf |
| `list_design_systems` / `read_design_system` | switch systems or read rules/DESIGN.md when the user asks for another look |

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I'll pick a nice palette myself — orange + cream + serif looks designed." | That IS the AI look the user rejected. The vault has a design system; `design_tokens` gives the real roles. |
| "The system is for documents; posters need bolder type." | Posters scale the SAME families and weights (serif display 500, size up), same accent, same radii. Bold 800 display breaks the family. |
| "I'll add a shadow and a gradient to make it pop." | flowr has no card shadows and no gradients. Depth = surface tone + hairlines. |
| "A kicker row and two chips make it look editorial." | The system explicitly forbids decorative kickers above the title; accent is one moment per page. |
| "Design pages are a different medium, consistency isn't required." | The user must be able to put the poster, the PDF and the mockup side by side and see one brand. |
| "I'll write the HTML and screenshot it." | Then it's not editable in Flowr. Build on the board. |
| "Close enough — export without reading back." | Missing text or overflow is the #1 defect; `read_design_page` then export. |

## Red flags

- You called `add_shapes` with a hex colour that is not in `design_tokens` output.
- `fontWeight` 700/800 on display text; `letterSpacing` beyond the label rule.
- Shadow or gradient on a light-mono (flowr) page; more than one accent-coloured element.
- An uppercase mono kicker row above the title; pill chips as decoration; emoji as icons.
- A paragraph text block without `width` (infinite line over the next block).
- Device mockup content that ignores `inner` (slides under the browser bar / off the phone screen).
- Exporting without `read_design_page`, or reporting success without an export pill.
