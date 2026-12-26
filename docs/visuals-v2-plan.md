# Flowr Visuals v2 — plan (widgets + interactive pages)

Owner notes (2026-12-26) after testing inline widgets, pages, genui and Claude's native visuals.

## What is broken today (root causes, not symptoms)

1. **No contract.** The model writes arbitrary HTML into an iframe. Nothing enforces type, size, title, colors,
   interactivity or layout, so every widget looks different and some are unreadable.
2. **Frame makes every widget a box with a header.** The card header/title/buttons are forced on everything —
   wrong for a diagram, a floating chart, a mockup or a wide/tall piece.
3. **Height feedback loop.** The iframe reports `documentElement.scrollHeight`, the host sets that as the iframe
   height, the document viewport grows, `scrollHeight` grows again → widgets creep downward forever. Must measure
   a content wrapper, not the documentElement.
4. **Pages are not a first-class path.** `.page.html` files created outside `create_page` (write_file / open_in_split)
   open as a file preview and never show as a page in the sidebar; pages have no responsive shell (content sits
   top-left with no max-width/padding/breakpoints).
5. **No interaction contract.** Clicking inside a widget either does nothing or re-sends a message; there is no
   "pick options → Submit once" primitive like `ask_user` / delete confirm.
6. **No skills per visual type.** The model improvises layout and styling; consistency has to come from small,
   specific guidelines + renderer-owned rules, not from one long prompt.

## What to borrow

**Flowr hermes-genui plugin** (`plugins/hermes-genui`, ~30 block kinds: chart, table, timeline, checklist, kpis,
progress, calculator, form, flow, heatmap, calendar, steps, tiles, quiz-like flip/simulate…):
- "The model decides **what** to show, the plugin decides **how** it looks." Blocks carry data only (no HTML);
  the renderer owns look, tokens, accessibility, number formats.
- Lazy guide: short menu in the tool description; per-block fields/examples (`block_guide`) fetched only when used.
- Every block validated before storing; exact errors go back to the model; bad block never breaks the board.
- Markdown fallback outside the surface that can draw (Telegram/CLI).
- Boards can be updated in place; exports (PNG/CSV/Markdown); full-screen; kept pages refresh with tool calls.
- Security: no code from the model for block visuals; caps on size/counts; code-checked links.

**Claude native visuals** (owner's Claude screenshots):
- One tool `show_widget(title, widget_code)`; sandboxed iframe, CSP `default-src 'none'`, theme CSS injected.
- Separate design guidelines per type loaded only when needed (`read_guidelines`); transparent background,
  fixed max width ~680px; model explicitly told it cannot see the result — keep layouts simple.
- Examples: spirograph (interactive canvas), water-cycle diagram (transparent SVG, no card), gravity sandbox
  (framed interactive widget with controls under it). Same tool, different presentation by content type.

## Visuals v2 model

Two layers, one tool family:

**A. Freeform visuals (widget_code) — for unique things** (games, simulations, mockups, bespoke diagrams, art).
Tool contract gains an explicit `surface` (or inferred + overridable):
- `bare` — transparent, no border/background/padding; floating SVG/diagram/chart/mockup; optional zoom/pan wrapper
  with − / + / fit buttons owned by Flowr (not the model).
- `framed` — an app-like container (like an iOS widget): rounded card, hairline border, subtle surface; model
  content only. No forced header.
- `canvas` — fixed-height stage (e.g. 320–520px) for interactive simulations/games that manage their own layout.
- Both bare/framed may declare `heightMode: 'auto' | 'fixed'` and ideal width class (`compact | wide | full`).
- **No header / title chrome inside the widget.** Flowr shows one hover-only three-dot button top-right (opacity 0
  until hover/focus) opening a popover: Copy as image · Download PNG · Download HTML · Save as page · Build as
  full page (agent adapts the widget into a properly scaled full-page).
- Frame rules (code-enforced, then validated): tokens only, no named/hex colors, min font 11px, no gradients/
  shadows/emoji, transparent root, no fixed widths > 680 (pages may be fluid), ≤ ~560px tall unless `canvas`,
  button text = `var(--surface)` on `--accent`, `aria-label` on interactive elements.
- Height contract: measure a hidden content wrapper (`body > #flowr-root`), `html/body {height:auto; overflow:hidden}`,
  never documentElement; clamp 48–720; ignore <2px; debounce; hard stop if height would grow while content unchanged.

**B. Structured blocks (data, no code) — for common visuals** where consistency matters most: chart, table,
timeline, comparison, KPI tiles, pricing table, checklist, calendar/plan, quiz, calculator, progress, flow diagram,
map/schematic (nodes+edges), mockup frame. Model sends JSON from a menu; Flowr renders with native components
(tokens, light/dark, responsive, accessible). This is the genui lesson: for these, the renderer owns the look.
Start with 8–10 blocks that cover most asks (chart, table, kpis, comparison/pricing, timeline, checklist, quiz,
calculator, flow/schematic, callout/pros-cons). Freeform stays for everything else.

**C. Interactive pages** (`.page.html`): long-form, multi-section, scrollable reading/study/dashboard pages.
- Created only via `create_page`/`update_page`; files written as `.page.html` by other tools are auto-registered
  as pages and appear in the sidebar.
- Page shell owned by Flowr (optional `page` wrapper): centered max-width 880–1040px, 24–32px padding, vertical
  rhythm, breakpoints 640/960, sticky section nav optional, theme + typography from the design system. Model fills
  sections; no "tucked top-left" raw body.
- "Build as full page" converts a widget: agent gets the widget code + a page brief and returns a full page.

**D. Interaction contract** — replaces click-to-resend:
- New tool `visual_pick` (or `ask_user` visual mode): options = array of `{id, title, description, preview?}`
  where preview is a small widget or block; `mode: single | multi`; `submitLabel`. Flowr renders options as
  selectable cards (local selection only), one Submit sends the chosen ids back as one turn. Works for "pick a
  design direction / pick examples / pick a plan".
- Inside widgets: `sendPrompt` only on explicit user intent (a real action button), never on selection toggles;
  `page.storage` remains for persisted state. Selection widgets should use `submit` callbacks batched once.

**E. Skills library** — small family of guidelines, not 100 one-off skills:
- One `visuals` router skill (what kind to make; when a visual helps vs plain text; surface/size choice; never
  show widget for a simple answer; propose a visual when it clarifies — diagram to confirm structure, calendar
  page for a schedule, chart for price research).
- Per-family guideline docs (loaded lazily, ~10): chart, diagram/schematic, dashboard/kpis, timeline/plan,
  table/comparison/pricing, plan/calendar/checklist, quiz/study, calculator/simulator, mockup/wireframe, game/art.
  Each: when to use, allowed sizes, layout pattern, typography scale, do/don't, a good example.
- One `page` guideline set: reading/study pages, dashboards, landing/marketing style, docs — with breakpoints and
  responsive rules.
- A validator error loop: `render_widget`/`create_page` validate code first; failures return exact "fix X" errors;
  agent must pass validation before the tool succeeds.

## Build order

1. **Stabilize the frame** (bug 1 + card UX): content-wrapper height, cap, hover three-dot menu + exports (PNG via
   canvas snapshot of iframe? fallback: html-to-image lib or serverless render; document SVG/widgets), remove forced
   header, add `bare | framed | canvas` surfaces + zoom wrapper for bare diagrams/art.
2. **Visual picker** tool + `sendPrompt` batching (interaction contract).
3. **Page pipeline fixes**: `.page.html` always a sidebar page (write_file indexing), page shell/responsive defaults,
   "Build as full page" from widget, breakpoint presets in page skills.
4. **Structured blocks** MVP (8–10 kinds) + lazy `visual_guide` + validation; route common asks to blocks, keep
   freeform for the rest.
5. **Skills/guidelines library** (families + page types) + router prompt rules for intuitive use.
6. **Validator + quality loop**: enforce tokens/min font/no named colors/no innerHTML/no external URLs/aria;
   responsive smoke check for pages (no horizontal overflow at 380/768/1200).

## Non-goals / honest limits
- Don't try to fix consistency with prompts alone or with 100 freeform skills; freeform code from a model will
  always vary. Consistency comes from (a) structured blocks where possible, (b) a hard contract + validator for
  freeform, (c) a small guideline library loaded by type.
- Model cannot see the rendered result; don't ask it to nudge pixels blind. Prefer layouts that work at any width
  (grid/flex, fluid) and validate code-level rules.
