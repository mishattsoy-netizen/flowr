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

## Blind spots found in review (must decide / design for)

1. **Model capability gap.** Freeform HTML quality depends on the model (DeepSeek class-based vs Gemini inline styles; small local models produce weak HTML or truncate 5–16 KB tool args). Structured blocks work with any tool-calling model; freeform needs a strong model + validator, and should fall back to blocks/text when the model is weak or output is truncated.
2. **Cost & latency.** A 16 KB page took ~46 s to generate. Iterating by full rewrite is slow/expensive — follow-up edits must be targeted (`update_page` find/replace edits, baseVersion), with section-level reads instead of dumping 100 KB of HTML every turn.
3. **Agent context of pages is huge.** Sending the open page code on every turn does not scale (cap 500 KB). Need a "workspace awareness" summary (open tabs, active entity, page id + version + section list, scroll/visible section) and let the agent call `read_page` / `search` for details.
4. **Chat widgets have no state store.** `page.storage` exists only for pages (widgets are `pageId`-less), so ticked glasses/toggles reset on reload. Decide whether chat widget state persists per widget id in `.flowr/widget-state/<id>.json` or is ephemeral.
5. **PNG/image export is not trivial.** Capturing an iframe (opaque-origin sandbox, CSS variables, fonts, SVG/canvas) to PNG is unreliable with pure client libraries; accurate raster needs a headless browser (Playwright/Electron offscreen) or SVG/flipbook-style capture. "Copy as image / Download PNG / Build as image" need an honest scope: SVG/diagram blocks can be rasterized cleanly; complex games/canvas need a browser capture path.
6. **"Build as image" is ambiguous.** Could mean (a) rebuild the widget as a responsive full page, (b) export a full-page PNG, or (c) both menu items. Pick one wording/behavior before building.
7. **Container/viewport confusion for pages.** Split pane is narrow; pages using only `@media` will flip breakpoints based on pane width (which is actually what we want) but tests must run at 380/640/960 pane widths, not just a full window. Use fluid grids + container queries, avoid fixed 1200 px layouts. Landing/marketing pages may want a deliberate own theme (light/dark), while dashboards/study pages must follow the app theme — need an explicit `theme: auto | light | dark | brand` param.
8. **Prompt injection / agent-triggering from visuals.** Pages can call `sendPrompt`; an auto-run on load could send messages or trigger agent actions without a user gesture. `sendPrompt` must require a trusted user click (and rate limit); widget/page code must never auto-send. `vault.notes.read` inside a page can pull untrusted note text — same fencing as other untrusted content. Consider approval for widgets that ask the agent to do destructive things.
9. **Interactivity between page state and agent edits.** Replacing the whole code may clobber live `page.storage` state or user ticks; edits must preserve state keys and never reset storage. Version conflicts need a UI (page changed while agent edits).
10. **No automated quality loop.** Model cannot see the result. Add a validator + injected layout probe (horizontal overflow, clipped text, contrast, element count, min font, fixed widths) that returns metrics/errors to the agent so it can self-correct without vision. Also add a small eval suite (the 5 prompts just run) with screenshot/violation checks.
11. **Widget lifecycle/memory.** Many chat iframes (long history) cost memory; lazy-mount when scrolled into view, unmount offscreen, don't reload on every state update; theme change should restyle without losing interactive state where possible (CSS vars via postMessage instead of re-rendering srcdoc).
12. **Icon/colour system for entity types.** New Page popup defines Note (blue), Canvas (purple), Interactive (amber sparkle). That type registry must drive the sidebar row, tab, page header, empty workspace and picker — one source of truth (`entityTypes.ts`), with type accent colours kept subtle so blue remains the action colour.
13. **Browser-for-agent is a separate product.** An embedded browser the agent can navigate needs webview/sandbox, DOM snapshot tooling, screenshots, click/type actions, network & login handling, and approvals — do not bundle it into the visuals milestone; design the workspace-awareness contract now so browser can join later.
14. **Telegram/phone fallback.** Widgets and pages can't render in Telegram; the agent should say the visual lives in Flowr (or send an exported PNG/PDF via `telegram_send_file`) instead of dumping HTML.
15. **Page indexing gap.** `.page.html` created via `write_file`/`edit_file` must be auto-detected, meta-tagged and indexed as a page entity (sidebar + tab + renderer), never a file preview. Old files without meta need a migration.
16. **Localization & numbers.** Widgets/pages must respect the user's language (RU/CS/EN) and locale number formats; pass `lang` into the frame and guidelines.
17. **Templates vs generation.** Empty-IP presets can either be instant local templates (no model call, guaranteed consistent) or starter prompts for the agent. Decide and keep both: template gives immediate skeleton, agent refines.

## Interactive Page (IP) creation experience — owner idea (add to scope)

- **One entity type registry:** Interactive Page has the same **amber sparkle icon + colour** in the New Page popup, sidebar row, tab strip, page header, empty workspace and preset cards. Note = blue note icon, Canvas = purple grid (both already in the popup); Interactive stops being "Soon".
- **Creating from the New Page popup → split mode:** the right pane opens an **empty IP workspace** while the chat stays open on the left. The empty workspace shows a dimmed instruction ("Ask the agent to create anything…") and a few preset cards: **Dashboard · Calendar · Landing page · Study page · Blank** (final set TBD). Clicking a preset either prefills/sends a starter prompt or creates a consistent template immediately, then the agent refines it in the open page.
- **Agent sees the open workspace ("vision"):** every turn carries a small workspace block — open tabs, active entity (type, id, title, version), split/chat mode, and for pages the section list + visible section; the agent uses `read_page`/`read_note` for details and `update_page` edits for follow-ups. No need to re-open or describe the page — the user can just say "make the header bigger" and the agent edits the open page in place. Same contract for notes now; canvas and an eventual embedded browser (navigate/click/type via tools) plug into the same interface later.
- Follow-up flow: user edits/continues in chat → agent sees the open page → targeted `edits` → SSE/wiki refresh updates the open tab live without reload or clobbering `page.storage`.


## Open questions for the owner (asked 2026-12-27 — defaults assumed until answered)

1. **Agent "vision" of the open workspace.** Default: workspace summary + tools (open tabs, active page id/version, visible section; agent calls `read_page` for details) — no screenshot each turn. Optional later: screenshot on explicit "look at the screen".
2. **Visuals architecture.** Default: hybrid — structured blocks (data-only, Flowr renders) for common visuals + freeform HTML with validator/guidelines for unique ones + interactive pages.
3. **Three-dot menu actions.** Default: two actions — "Open as full page" (agent rebuilds the widget as a responsive interactive page) and "Download PNG" (client canvas capture; exact for SVG/blocks, best-effort for complex games); "Copy as image" and "Download HTML" stay.
4. **Empty Interactive Page presets.** Default: both — preset click instantly creates a consistent starter template (Dashboard, Calendar, Landing, Study page, Blank), then the agent refines it from chat.
5. **Chat widget state.** Default: persist per widget id in the vault (ticks/toggles survive reload); saved pages already persist through `page.storage`.

Still open (decide in build): which preset list/order; page theme param (`auto | light | dark | brand`); whether `visual_pick` replaces or extends `ask_user`; default `surface` per content type (bare diagram vs framed widget vs canvas).

## Build order

1. **Stabilize the frame** (bug 1 + card UX): content-wrapper height, cap, hover three-dot menu + exports (PNG via canvas snapshot of iframe? fallback: html-to-image lib or serverless render; document SVG/widgets), remove forced header, add `bare | framed | canvas` surfaces + zoom wrapper for bare diagrams/art.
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
