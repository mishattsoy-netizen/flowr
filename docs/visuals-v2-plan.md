# Flowr Visuals v2 — plan (widgets + interactive pages)

Owner notes (2026-12-26) after testing inline widgets, pages, genui and Claude's native visuals.

## Decisions locked (owner, 2026-12-27)

- **1a — Agent vision = workspace summary + tools.** Every turn carries a compact workspace block (open tabs, active entity type/id/title/version, split mode, page sections + visible section); agent reads details with `read_page` / `read_note` / `search`. No screenshot per turn. Optional later: screenshot on explicit "look at the screen".
- **2a — Hybrid visuals.** Structured blocks (data-only, Flowr renders) for common visuals; freeform HTML/SVG widgets with validator + guidelines for unique things; interactive pages for long-form.
- **3a — Three-dot menu = Open as full page + Download PNG + Copy as image + Download HTML + Save as page.** SVG/blocks rasterize exactly; framed HTML best-effort; complex games fall back to "open full page → print/PDF".
- **4a — Empty IP presets = instant starter template + agent refines.** Preset click creates a consistent starter page immediately; follow-up chat refines it in place.
- **5a — Chat widget state persists per widget id** in the vault (ticks/toggles survive reload); saved pages already persist via `page.storage`.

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


## Gap closures (technical spec — decided in the plan, not open questions)

### A. Frame, height and lifecycle
- Document: `html, body { margin:0; padding:0; height:auto; overflow:hidden; background:transparent }`; widget content lives inside `#flowr-root` (Flowr wraps fragment body content).
- Height = `flowr-root.getBoundingClientRect().height` (never `documentElement.scrollHeight`); clamp 48–720 for framed/bare, fixed 240–560 for canvas; ignore <2px changes; debounce 70ms in frame + 60ms host; re-measure after `document.fonts.ready` and images; hard stop if the root height did not change but the requested height grew (kills the grow loop).
- Theme changes: postMessage updates the CSS variables in place (no iframe reload → interactive state survives).
- Lifecycle: `IntersectionObserver` mounts widgets 300px before visible; unmounts far-offscreen ones while keeping a height placeholder so the chat doesn't jump; skeleton 96px then 150ms fade.
- UI contract inside the frame: 12px body padding only for `framed`; `bare` and `canvas` get zero padding/frame; no title/header inside the widget (validator warns on inner title/heading); one hover/focus three-dot button is drawn by Flowr, never by the widget.

### B. Freeform widgets: `surface`, width, height
- `render_widget({ title, widget_code, surface?, width?, height? })`: `surface: 'auto' | 'framed' | 'bare' | 'canvas'` (default `auto`), `width: 'compact' (≤380) | 'wide' (≤680, default) | 'full'`, `height` only for `canvas` (240–560).
- Auto inference: chat/diagram/math illustration/chart/mockup/artwork → `bare`; game/simulation/physics/sandbox → `canvas`; tracker/quiz/calculator/small dashboard/checklist → `framed`; scrollable long content → suggest `create_page` instead.
- `bare` gets Flowr-owned zoom controls (− / + / fit) when the content is an SVG or a large diagram (shown on hover/focus).
- `framed` is the only surface with an app container (hairline border, rounded 14px, subtle surface); no header bar. Saved-as-page wraps the widget in the page shell (responsive, centered) and can optionally be refined by the agent.

### C. Validator (tool refuses + asks for fix; two attempts, then fallback)
- **Errors (block the call):** `<html>/<head>/<body>`/doctype in a widget; external URLs other than `http://www.w3.org/2000/svg`; `fetch`/XHR/WebSocket/EventSource/`import(`; `innerHTML`/`outerHTML`/`document.write`/`eval`/`new Function`; `<iframe>`/`<form>`; fixed `width` > 680px; `height` > 560px (unless `canvas`); `overflow: auto|scroll`; `position: fixed`; `font-size` < 11px; color literals (`#hex`, `rgb()`, `hsl()`, named colors except `transparent`/`currentColor`); gradients, `box-shadow`, `text-shadow`; emoji; `<h1>`; missing `aria-label`/text on buttons; non-gesture `sendPrompt` on load.
- **Warnings (returned, allowed):** inner `<h2>–<h4>`/title-like heading (frame has the title); more than ~28 interactive elements; text-muted dressed as primary body text; fixed widths 300–680px.
- Pages get a lighter validator (no fixed widths > 100%, no overflow-x, required `max-width` shell, heading order, font floor 12px for body) plus a runtime **layout probe**: after mount the frame reports horizontal overflow, clipped text, first-screen height and element count; failures go back to the agent once for an automatic fix.
- Errors are returned as `{"error":"<rule> at line N: fix …"}` so models fix them deterministically (genui lesson).

### D. Structured blocks (MVP 10, data-only)
`chart` (line/bar/donut/area/histogram), `table` (typed columns, sort, pagination, totals), `kpis` (stat tiles + trend), `comparison` (pricing / pros-cons cards), `timeline`, `checklist` (states + progress), `calendar` (month + events), `quiz` (question + options + explanation), `calculator` (inputs/sliders + result + chart), `flow` (nodes + edges schematic). Each block is a JSON object with a `type`; Flowr renders native tokens/light-dark/a11y/responsive and formats numbers by locale. Short menu in `render_visual`/`render_widget` description; per-block fields + example loaded lazily via a `visual_guide` tool (no giant prompt). Blocks work on every model including local ones; freeform is gated on model capability (if output truncates or model is weak → blocks/text).
Pages may embed blocks in a later phase via a `block` placeholder; MVP keeps them separate.

### E. Pages / IP (Interactive Pages)
- **Entity registry** `src/lib/entities/types.ts`: note = blue file icon, canvas = purple grid, interactive = amber sparkle (same icon + colour in New Page popup, sidebar row, tab, page header, empty workspace, preset cards). Interactive is no longer "Soon".
- **Creation:** New Page popup → Interactive creates the page entity immediately, opens split mode (chat left, IP workspace right) and selects the new page. Empty `code` → right pane shows the dimmed "Ask the agent to create anything…" + preset cards (Dashboard · Calendar · Landing · Study page · Blank). Clicking a preset writes the consistent template (page shell + sections) immediately, sets the title, and tells the agent via workspace (`template: "dashboard"`); it does not auto-send a chat message.
- **Page shell** injected by Flowr when the page lacks it: centered `max-width 960px` (1040 wide variant), padding 24px (16 on narrow), section rhythm 28px, heading scale 28/20/16/14, container queries at 640/960, `overflow-x: hidden`, theme from `theme` param (`auto` follows app; `light`/`dark`; `brand` for landing pages — final call in final questions). Pages are validated and probed at 380/640/960 pane widths.
- **Indexing:** every `.page.html` — created via `create_page` or written by `write_file`/`edit_file` — gets the Flowr meta block, is indexed as a page entity and appears in the sidebar (never as a file preview). One-time migration for old `.page.html` files without meta. The old `open_in_split` on a `.page.html` route must open the page renderer, not the file preview.
- **Editing from chat:** `update_page` prefers `edits:[{find,replace}]` with `base_version`; full rewrite requires a fresh version. Edits never touch `.flowr/page-state/<id>.json`. Agent edits via workspace-aware follow-ups; SSE pushes `file_changed` so the open tab updates live.
- **Page states preserve interaction data**; on an agent update the iframe reloads only when code changed, then re-hydrates `page.storage`.
- **Telegram fallback:** agent describes the visual briefly and can export PNG/PDF via `telegram_send_file`; never dumps HTML.

### F. Workspace awareness ("vision") contract
- `/api/ai/chat` body gains `workspace`: `{ mode: 'chat'|'split'|'home', active: { kind: 'page'|'note'|'canvas'|'chat'|null, id, title, version, sectionIds?, visibleSectionId?, template? }, tabs: [{kind,id,title,active}], selection?: {kind:'note-text'|'widget', text?} }`. Prompt serializer renders a ≤ 6-line block ("The user has the Interactive Page 'TradeMind' open (id p_…, version 7) in split mode, visible section: Trades. Tabs: …").
- New tool `workspace_state()` to refresh mid-turn (user may switch tabs while the agent works).
- Agent flow for follow-ups: workspace block → `read_page` (section-aware read: `sections: true` returns outline with ids + line ranges) → `update_page` with edits → confirmation sentence. Notes use the same contract with `read_note` / `update_content` (notes are editable; conflict = version mismatch error, agent re-reads).
- Canvas joins the same shape later (`canvas_state` / node tools); the embedded browser gets its own tools (`browser_navigate/click/type/screenshot/read_dom`) and the same `workspace.active.kind = 'browser'`.

### G. Interaction: selection, pickers, sendPrompt
- New `present_choices` tool (kept separate from `ask_user`): `{ title, description?, mode: 'single'|'multi', options:[{ id, title, description?, preview?: { kind:'block', block } | { kind:'widget', widget_code, surface? } }], submitLabel? }`. Flowr renders selectable cards (local selection only, no message per click); **one Submit** sends the selected ids/labels + optional note as a single turn; Cancel sends nothing. `ask_user` stays for plain text questions/forms.
- Inside widgets/pages: `sendPrompt(text)` only from a trusted user gesture (`event.isTrusted`), rate-limited (1 per 1.5s), visible action buttons only; never on load; pages open in the chat and send once.
- Selecting options inside a quiz/tracker widget is local state; a "Send" / "Discuss with AI" button is the only thing that calls `sendPrompt`.

### H. Exports and dependencies
- "Copy as image" → ClipboardItem `image/png` when available, else Download PNG. "Download PNG" renders at 2× scale; background follows the app surface (or transparent toggle in the menu); SVG/blocks via serialization → canvas (exact); framed HTML via best-effort rasterizer; on failure the menu falls back to "Open as full page → Print/Save as PDF".
- "Open as full page" sends the widget code + title + captured intent to the agent with a page brief (shell + responsive + theme) and opens the resulting page in split mode.
- Dependencies: prefer zero new runtime deps; if a small MIT rasterizer is accepted it lives behind a dynamic import so the chat bundle doesn't grow.

### I. Skills, routing and evals
- `visuals` router skill: when a visual helps vs plain text; propose proactively (diagram to confirm app structure, calendar page for a study plan, chart after price research, calculator for what-if); never for a simple answer; pick block vs widget vs page; choose surface; read the matching family guide.
- Family guides (lazy, ~12): chart · diagram/schematic · dashboard/kpis · timeline/plan · table/comparison/pricing · checklist/calendar · quiz/study · calculator/simulator · mockup/wireframe · game/art · math/math-illustration · landing/marketing; page guides: reading/study, dashboard, landing, docs/notes.
- Evals: ~15 golden prompts across families run against DeepSeek + Gemini with assertions (validator clean, height 48–720, no overflow at 380/640/960, min font ≥11, contrast, no inner title) + screenshot snapshots for the screenshot harness; run before shipping guidelines changes.

### J. Security
- Sandbox/CSP unchanged (`allow-scripts`, `default-src 'none'`, no same-origin). Bridges: widget storage for `framed`/`canvas` widgets only (per widget id, ≤60 KB, reset button in menu); pages keep `page.storage`. Rate/size caps; links confirmed; vault reads fenced as untrusted content; `sendPrompt` requires gesture; no network; PNG export runs locally.
- Deleting a chat removes its widget-state files.

## Final verification questions (owner — answer with codes like 1a 2b)

1. **Preset cards in an empty IP workspace:** (a) Dashboard · Calendar · Landing · Study page · Blank (recommended) · (b) those five + Tracker and Quiz · (c) other list (say which).
2. **Landing/brand pages theme:** (a) pages follow the app theme by default, with `theme: 'brand'` only when requested (landing pages may carry their own light/dark look) (recommended) · (b) landing pages always their own brand theme; dashboards/study always follow app · (c) everything always follows the app theme.
3. **New dependencies for PNG capture + eval/screenshots:** (a) allow two small free MIT tools: `html-to-image` (lazy-loaded, PNG for framed HTML) and Playwright (dev-only, eval/screenshot tests) (recommended) · (b) zero new deps: own SVG→canvas + Electron offscreen only, manual visual checks · (c) `html-to-image` only, no Playwright.
4. **Where Interactive Pages live in the sidebar:** (a) dedicated "Pages" section above Notes with the amber sparkle icon, notes tree stays plain notes (recommended) · (b) keep inside the Notes tree with amber icon · (c) both: Pages section + also listed in Notes tree.
5. **Ask-user vs visual choices:** (a) new `present_choices` tool for visual option cards, `ask_user` stays for plain questions/forms (recommended) · (b) extend `ask_user` with optional visual previews · (c) widgets with a Submit button only, no new tool.
6. **Block MVP list:** (a) chart, table, kpis, comparison/pricing, timeline, checklist, calendar, quiz, calculator, flow/schematic (10) (recommended) · (b) drop calendar + flow, add kanban + progress/gauge · (c) other (say which).
7. **PNG background for Copy as image / Download PNG:** (a) follow the app theme surface + 12px padding (shareable) with a "transparent" option in the menu (recommended) · (b) transparent by default · (c) always theme surface, no transparent option.
8. **Agent-updated page while open:** (a) auto-refresh the open page when the agent saves (state rehydrates from page.storage) (recommended) · (b) show a subtle "Updated — Reload" pill and refresh only on click · (c) auto-refresh only if the page is not focused, otherwise show the pill.

## Build order (revised)

1. **Frame stabilization + menu (quick wins):** content-wrapper height (kills the grow loop), no forced header, hover/focus three-dot menu (Copy as image · Download PNG · Download HTML · Save as page · Open as full page), `framed | bare | canvas` surfaces, theme via postMessage, zoom controls for bare, lazy mount/unmount.
2. **Interactive Page path:** amber entity registry across popup/sidebar/tab/header/empty state; New Page → Interactive opens split empty workspace with dim text + presets (instant starter templates); `.page.html` auto-index everywhere (write_file/file preview bug fixed); page shell + responsive/breakpoint validation; page theme param.
3. **Workspace awareness + live follow-ups:** `workspace` block in chat body/prompt, `workspace_state` tool, section-aware `read_page`, `update_page` edit loop + SSE refresh preserving `page.storage`; same for notes.
4. **Interaction contract:** `present_choices` tool + Submit-once UI; `sendPrompt` gesture/rate guard; widget state persistence per widget id.
5. **Validator + auto-fix loop + block MVP (10):** data-only blocks, lazy guide, renderer components, structured validation errors; freeform validator; layout probe.
6. **Skills + evals:** visuals router, 12 family guides, 4 page guides, golden prompt suite run on DeepSeek + Gemini; screenshot harness.
7. **Later:** canvas workspace awareness, embedded browser tools (navigate/click/type/screenshot), block embeds inside pages, screenshot-on-request vision.

## Non-goals / honest limits
- Don't try to fix consistency with prompts alone or with 100 freeform skills; freeform code from a model will
  always vary. Consistency comes from (a) structured blocks where possible, (b) a hard contract + validator for
  freeform, (c) a small guideline library loaded by type.
- Model cannot see the rendered result; don't ask it to nudge pixels blind. Prefer layouts that work at any width
  (grid/flex, fluid) and validate code-level rules.
