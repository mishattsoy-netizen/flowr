---
name: design-pages
description: Use when a design should live on an editable Flowr design page (board) — posters, flyers, app mockups, UI boards, wireframes, one-pagers; built from the vault design system tokens (default flowr = the Flowr app look) with the canvas tools, exportable as svg/png/pdf
bundle: design
source: bundled
version: 8
---

- **The design system is the style.** Call `design_tokens` FIRST (or `read_design_system`). The default system **flowr** is the look of the running Flowr app: dark `#141413` ground, bone ink `#eeeee8`, **Crimson Text for headings and titles only**, **DM Sans for every body, button, label and table cell**, DM Mono for code/meta, **blue `#2A78D6` action buttons**, neutral mono cards, orange `#e48921` only as a rare special accent. Every fill, stroke, text colour, font family, weight and radius comes from that sheet — never invent a palette.
- **One system everywhere.** The same `design/<slug>/` drives the app UI, HTML/PDF deliverables, interactive pages and design pages. A poster, a PDF and a landing mockup from the same vault must look like siblings. `design/<slug>/preview.html` is the reference tile.
- **Borrow from the app's notes + chat formatting**: sentence-case small headers (never ALL CAPS); tables with sentence-case semibold headers and hairline rows (no header band — chat tables use bottom `rule-10` hairlines only, notes tables sit in a `rule-12` frame with a `bone-3` header); checklists as 18px rounded-square boxes checked in blue with a white tick (checked text `bone-60` struck); callouts/quotes with a 2–3px left bar; code chips in `rule-06` radius 5; mono meta labels.
- **Never use `run_command` for design-page work.** Read with `read_design_page`, export with `export_design_page`.

# Design Pages — Editable Posters, Mockups & UI Boards (design-system driven)

A design page is a canvas (`notes/<title>.flowr.json`): a **frame** (the artboard) plus shapes, text, labels and connectors. The export is exactly the frame; the user keeps editing afterwards.

## When to Use

- Posters, flyers, social cards, covers, one-pagers — anything the user wants to keep editing in Flowr.
- App / web mockups and UI/UX boards: browser or phone frames, nav, hero, cards, inputs, buttons with links, flows between screens.
- Wireframes, flowcharts, diagrams, pitch one-pagers on a board.
- Not for: PDFs/reports/decks (`design-document`, `design-slides`), live HTML pages or widgets (`design-web`, `interactive-pages`).

## Workflow (do not skip 1)

1. `design_tokens` — read the active system (pass `name` only if the user named another). Note ground, surface tones, ink tones, rule levels, blue, accent, font roles, radii.
2. Decide the deliverable, artboard size and ONE message; plan 3–5 blocks (title → deck → content → one accent/special moment → meta/footer).
3. `create_design_page({ title, width, height })` (or `list_design_pages` / `read_design_page` to edit).
4. Background: one `rect` covering the frame in `ground` (`#141413`).
5. UI furniture first: `add_components` (already themed: button/input/card/navbar/browser/phone/toggle/avatar/chip/tabs). Frames return their `inner` box — page content goes inside it only.
6. Content with `add_shapes` using exact token values: titles `fontFamily: "serif"` weight 400 (600 only for emphasis); **everything else `fontFamily: "sans"`** (body 400, buttons/labels/table heads 500, strong 600); mono only for code, URLs and small meta. Give paragraphs a `width` (auto-wraps).
7. Accent discipline: blue = actions/links/selected/toggles. Orange accent = at most ONE special moment on the page (a small highlight, a tiny label, an active sparkle). Cards flat: `surface` + `rule-10` hairline + radius 12, no shadow.
8. `read_design_page` — verify every text present, paragraphs wrapped, nothing outside the frame, even margins, contrast (ink/bone-70 on ground/surface; white on blue; `on-accent` `#242423` text on orange).
9. `export_design_page({ format: "png", scale: 2 })` (svg/pdf on request — button links stay clickable in svg/pdf). Return the **board pill first** — `[title](flowr:canvas/<id>)`: the board is the deliverable and opens in the side pane by itself (create and export focus it). The exported file is a secondary link only. Never open an exported file in the pane (`open_in_split` kind `file` is refused for `assets/exports/`); if the pane is not showing the board, call `open_in_split({ kind: "canvas", title })`. If PNG export fails or times out, the board is still delivered — say so and offer svg.

## Artboard sizes

| Deliverable | Frame (w×h) |
|---|---|
| Poster 4:5 | 1080×1350 |
| Square social | 1080×1080 |
| Story / reel | 1080×1920 |
| OG / link card | 1200×630 |
| Desktop page mockup | 1440×900 |
| Mobile screen mockup | 390×844 |
| A4 one-pager | 794×1123 |

## Rules (flowr / app system)

1. **Tokens only.** A hex not in `design_tokens` is a bug. (Exception: pure device chrome may use `app-dark` `#121212` or white knob on a toggle.)
2. **Fonts**: Crimson Text = headings and titles ONLY (plus a rare editorial accent like a big numeral or pull quote). DM Sans = ALL bodies, buttons, links, labels, table cells, captions. DM Mono = code, URLs, tiny meta. Never serif body text.
3. **Weights**: body 400 · buttons/labels/table heads 500 · strong 600. Serif headings 400 (600 for emphasis). Never 700/800; hierarchy comes from size and space.
4. **Sizes**: scale the system families for the medium — posters: serif titles 72–120, body 18–22, meta 11–13; desktop mockups: serif H1 48–72, body 15–18, UI text 13–14, labels 11–12; phone UI 13–15. Body never below 14 on posters, 12 in UI.
5. **Buttons are rounded squares**: radius 8 (sm 6, lg 12), height 36 (sm 32, lg 44). Primary = blue `#2A78D6` fill + `#ffffff` text, 14px weight 500. Secondary/neutral = `rule-10` fill + ink text, **NO stroke**. Ghost = transparent + `bone-70`. Outline (`1px rule-15`) rarely. Danger = `#CC3925` + white. Accent button (`#e48921` + `#242423`) rare.
6. **Pills/chips/tabs**: rounded squares radius 6 (chips, status) or strip radius 10 with active pill radius 8 — never fully round except avatars. Selected choice chip/filter/tab = **solid brand-blue `#2A78D6` fill + white text** (never a translucent blue tint or outline-only active state).
7. **Cards**: fill `surface` (`#181817`) + `1px rule-10` hairline + radius 12, flat, no shadow; nested blocks `surface-strong` (`#1F1F1E`); only popups/menus (`panel` `#2A2A28`, radius 12) and dialogs (radius 24) float.
8. **Inputs**: radius 8, `1px rule-15` stroke, transparent fill, 14px, placeholder `bone-30`. Search: `rule-02` fill + `rule-10` stroke. Toggle: blue when on, white knob.
9. **Text tones**: ink → bone-90 (table heads, strong labels) → bone-70 (secondary, nav links) → bone-60 (captions/meta, lightest text). `bone-30` and below never carry text.
10. **No decorative kicker/eyebrow above the title**; no duplicate titles; footers in flow, 11px `bone-60`, sentence case.
11. **Real copy, no filler**: actual title/date/CTA/price. Icons only from `kind: "icon"` (stroke set), in ink/bone-70 — never emoji, never icon spam.
12. **Links**: `link` on buttons/cards/text CTAs — ctrl/cmd-click on the board, clickable in SVG/PDF.
13. **Labels belong to shapes**: pass `text` on a shape for text inside cards/buttons/nodes; paragraphs are text blocks WITH `width`.

## Anti-"AI look" checklist (hard no's)

- No cream/paper light palette, gradient orbs, glow shadows, neon, glassmorphism, gradient text — flowr is dark mono: `#141413` ground, `#181817` cards, bone ink, hairline rules.
- No black-fill or outlined neutral buttons; neutral = bone-10 fill, no stroke. No fully-rounded pill buttons.
- No serif bodies/buttons/tables; no DM Sans headings; no 700/800 weights; no tracking hacks (body −0.005em, mono 0).
- No ALL-CAPS small headers or hype kickers ("NEW — ..."); section labels = DM Sans 500 sentence case.
- No orange as paint; no blue for decoration; no multi-colour gradient palettes; no fake stat rows; no emoji.
- No card shadows; no stroke on cards thicker than the 1px rule-10 hairline.

## Recipes

### Poster (1080×1350, flowr dark)
1. `ground` `#141413` rect over the frame.
2. Title: Crimson Text 500, 100–120 px, 2 lines, ink, at x=84 y=110 (no kicker above it). Deck: DM Sans 400 20–22 px `bone-70`, fixed width 540 (2–3 lines).
3. One editorial accent: a large serif date/number in ink, or ONE small accent (`#e48921`) mark — e.g. a 28px sparkle icon or a short 3px bar beside a label. Not both, not more.
4. Info card: `surface` rect, `rule-10` hairline, radius 12, padding 28–32; inside: label DM Sans 500 12px `bone-60` sentence case, value Lib. Serif 34–40 ink, detail DM Sans 15–16 `bone-70`.
5. Buttons row inside/below card: primary blue "Save my seat" (link) + neutral `rule-10` "Directions" (link), height 40–44 for posters, radius 8.
6. Footer: hairline `rule-10` + mono 11–12 `bone-60` left URL, right meta. Check: margins ≥ 72, accent count = 1, no shadows.

### App / web mockup (1440×900 desktop, 390×844 mobile)
1. Frame = device size; `add_components` → `browser` (x 40, y 40, 1360×820; chrome = `panel` with three dots and mono URL chip; returns `inner`) or `phone` (390×844, `app-dark` bezel, `ground` screen; returns `inner`).
2. Fill `inner` with `ground` (rect, radius 0 inside browser inner; phones already ground), then content after it.
3. Browser page: `navbar` across the top of `inner` (blue rounded-square mark, serif brand, DM Sans links `bone-70`, blue CTA). Hero: serif H1 56–64 px ink (2–3 lines), body DM Sans 17–18 `bone-70` fixed width 520, blue primary button + neutral `rule-10` secondary button with links; a text link in blue (weight 500).
4. Below: 2–3 feature cards (`surface`, `rule-10` hairline, radius 12): small icon `bone-70`, h3 serif 20 ink, body DM Sans 14–15 `bone-70`. Side card: rows separated by `rule-10` hairlines, status chip (`rule-06` fill, radius 6, 12px 500, sentence case "Draft"), blue CTA button. Optional metric card: label 12px `bone-60`, serif value 44 ink.
5. Phone screen: title serif 26 ink, `surface` cards radius 12, blue primary button (link), input radius 8, blue toggle, tabs strip; 16–18 px padding from `inner`.
6. Checklist rows (notes style): 18px rounded-5 box (`rule-30`/1.7px bone-30 border; checked = blue fill + white tick, checked text `bone-60` struck) + 14px ink text.
7. Check everything against `inner`: ≥ 32 px free below the last element.

### Diagram / flow (1280×720, flowr dark)
1. `ground` rect; title serif 34–40 ink + deck DM Sans 16 `bone-70`.
2. Nodes: `surface` rects radius 12, `rule-10` hairline, 240–280×96–110, equal gaps 64; label inside via shape `text` (DM Sans 500 16 ink, centred, sentence case). Highlight exactly ONE node with the accent (`#e48921` fill, `#242423` text) — that is the page's one accent moment.
3. Connectors: `connect_shapes` `pathMode: "elbow"`, `stroke` token ink70/ink60 (never hardcoded hex), `strokeWidth: 1.5`, labels DM Sans 13 `bone-60` with `labelColor`.
4. Footer mono 11–12 `bone-60` optional; nothing floats.

### A4 one-pager (794×1123, flowr dark — mirrors the PDF style)
1. `ground` rect; margins 56–64; title serif 34–40 ink; deck DM Sans 16 `bone-70`; hairline `rule-10` only between sections.
2. Sections: h2 serif 22 ink (space above 28), body DM Sans 15 `bone-70`/ink, strong 600; table: header band `header-fill` with 12px 600 DM Sans `bone-90` sentence case (no ALL CAPS), rows `rule-10` hairlines, no outer border; callout: `surface-strong` radius 8 hairline with a 3px blue left bar; footer mono 11 `bone-60` in normal flow.

## Tools cheat sheet

| Tool | Use |
|---|---|
| `design_tokens` | THE token sheet for the active system — call first |
| `list_design_pages` / `read_design_page` | find boards, list objects `{id,type,kind,text,x,y,w,h,z,labelId?}` |
| `create_design_page` | new file + page + frame (width/height) |
| `add_components` | themed UI kit: button (link, variant primary [blue] / secondary [neutral, no stroke] / ghost / light / outline / dark / accent; size sm/md/lg), input, card, navbar (brand, items, link), browser + phone (return `inner`), toggle, avatar, chip (selected variant primary = blue-soft), tabs. Result echoes `palette` — reuse it in `add_shapes`. |
| `add_shapes` | batched objects: geo kinds (rect, ellipse, diamond, pill, star, block-arrow, …), `sticky`, `arrow`, `line`, `icon`, `type: "text"`, `type: "frame"`; style: `fill/fillOpacity`, `stroke/strokeWidth/strokeStyle`, `cornerRadius`, `gradient` (avoid on flowr), `shadow` (avoid on cards), `fontSize/fontFamily/fontWeight/letterSpacing/textAlign/verticalAlign/textColor`, `link`, `group`, `z` |
| `update_shape` | move/resize/retext/recolour/switch kind/re-link |
| `connect_shapes` | bound arrows (auto sides, `pathMode` elbow/curved, label, `labelColor`) |
| `arrange_shapes` | align-*, distribute-*, row, column, grid |
| `delete_shapes` | remove objects (approval card) |
| `edit_design_pages` | add / rename / duplicate / activate / delete pages |
| `export_design_page` | svg / png (scale 1–3) / pdf; frame = exact artboard; links stay clickable in svg/pdf |
| `list_design_systems` / `read_design_system` | switch systems or read DESIGN.md when the user asks for another look |

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I'll pick a nice palette myself — cream + orange serif looks editorial." | The vault has a design system: flowr = the Flowr app (dark mono, blue actions). `design_tokens` gives the real roles. |
| "Blue is for links, I'll make the main button ink/black." | In Flowr, action buttons ARE blue `#2A78D6` with white text; neutral buttons are `bone-10` fills with no stroke. |
| "I'll outline the secondary button so it reads." | Flowr's neutral buttons have no stroke; borders are for inputs, cards (1px rule-10) and separators only. |
| "Serif headings everywhere look classy — and serif body too." | Serif is titles/headings only (+ rare accent). All bodies and UI text are DM Sans. |
| "Round pill buttons / full-round chips match the app." | Buttons and pills are rounded squares (radius 6–8); only avatars are circles. |
| "All-caps mono kickers add hierarchy." | The app never uses ALL CAPS headers; labels are DM Sans 500 sentence case, 11–12px. |
| "Orange accent makes the page pop." | Accent is a rare special moment — one per page at most; blue carries action, ink carries content. |
| "A soft shadow lifts the card." | Cards are flat: surface + rule-10 hairline + radius 12. Only popups/dialogs float. |
| "I'll write HTML and screenshot it." | Then it's not editable in Flowr. Build on the board. |
| "Close enough — export without reading back." | Missing text or overflow is the #1 defect; `read_design_page` then export. |

## Red flags

- You used a hex that is not in `design_tokens` output (or the system's flowr roles above).
- Serif on body/buttons/table cells, or DM Sans on a title; weight 700/800 anywhere.
- Primary button not blue; neutral button with a stroke or black fill; full-round pills.
- ALL-CAPS small headers or a decorative kicker row above the title.
- Card shadows or gradients on a flowr page; orange/blue used as decoration; more than one accent moment.
- A paragraph text block without `width` (infinite line over the next block).
- Mockup content ignoring `inner` (slides under the browser chrome / off the phone screen).
- Exporting without `read_design_page`, or reporting success without an export pill.
