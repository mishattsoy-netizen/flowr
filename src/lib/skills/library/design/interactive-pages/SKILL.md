---
name: interactive-pages
description: Use when building Flowr interactive pages or widgets
bundle: design
source: bundled
version: 5
---

# Interactive Pages & Widgets — Flowr design system v7

Use this skill whenever the user asks for an Interactive Page (`create_page` / `update_page`) or an inline chat visual (`render_widget`). It overrides generic web/marketing looks: **everything inside Flowr looks like Flowr** — the app's default design system (v7).

## When to Use

- Any saved Interactive Page (`create_page` / `update_page`) — dashboards, study pages, planners, landing pages, travel pages, trackers, journals.
- Any inline chat visual (`render_widget`) — diagrams, charts, mockups, cards, calculators, quizzes, games.
- Refining a clicked preset (Dashboard, Calendar, Landing page, Study page) — keep the Flowr look and extend it.
- Not for printable PDFs/documents (`design-document` / `document-pdf` + `design_check`) or static `.html` reports (`write_file`).

## Hard rules

1. **Flowr style only, always — exact palette and type (v7).**
   - **Page headings:** **Crimson Text** weight **500** (600 only for a rare emphasized word; **never italic**) for h1/h2/h3 and the Flowr wordmark only. Never set decks, quotes, cards or body in serif. (Inline widgets are chat-style: use **DM Sans 600** for their compact headings; a short display line may use Crimson Text 500.)
   - **Body & controls:** **DM Sans 400** for every paragraph, deck, card text, list, table cell, button, input and quote — `16px/1.55`, tracking `-0.005em`; DM Sans 500 for buttons/labels/tabs/table heads, 600 for strong.
   - **Code & meta:** **DM Mono 400/500** only for code, URLs and small meta labels (`11px`, tracking `.06em`); small headers are **sentence case, never ALL CAPS**.
   - **Palette (dark app default):** ground `#141413`, surface `#181817`, surface-strong `#1F1F1E`, panel `#2A2A28`, ink `#eeeee8`, secondary `rgba(233,233,226,.70)`, muted `rgba(233,233,226,.60)` minimum for text (never lighter), hairlines `rgba(233,233,226,.12)` / `.10`, fill `.06`. Light app variant (`:root` light / `data-theme="light"`): ground `#ebebeb`, surface `#e7e7e7`, panel `#e0e0e2`, ink `#242423`, secondary `rgba(0,0,0,.70)`, muted `rgba(0,0,0,.60)`, hairlines `rgba(0,0,0,.12)`.
   - **Blue = `#2A78D6` (Flowr brand blue) ONLY** for links, primary action buttons (white text), selected pills/toggles and focus rings — never a lighter/darker invented blue, never on charts, progress bars, borders or card fills.
   - **Accent `#e48921` (light `#FA6A2B`, on-accent `#242423`) at most ONE moment per page** — e.g. one emphasized word in the H1 (`font-style: normal`), never borders, multiple headings, chips, progress or quotes.
   - **Status colours** only for real semantic status: success `#22C55E`, warning `#D9A441`, danger `#CC3925`; never decorative KPI arrows.
   - **Components:** flat mono cards (surface + 1px rule hairline, radius 12, **no shadow**); neutral buttons are rule-10 fill **with no stroke**, radius 8; pills/chips are rounded squares (radius 6–8, **never fully round**); notes checklists use 18px radius-5 boxes with brand-blue fill + white tick and struck `bone-60` text; table headers are sentence-case DM Sans 600 with no header band. No gradients, noise textures, blur, colored card fills or glows.
2. **Call `read_skill("interactive-pages")`, then `page_kit({ style: "flowr" })` before every `create_page` or full page rewrite.** Build your page from that starter (or a Flowr preset: Dashboard, Calendar, Landing page, Study page). Keep its masthead rule, Crimson display hero + **DM Sans deck**, hairline KPI strip, flat mono cards, sentence-case DM Sans table heads, blue-fill notes checks, monochrome charts/progress, accent max once, footer. **In the same chat, a small follow-up edit does NOT need the skill or page_kit again** — read the current page with `read_page`, then use targeted `update_page` edits; re-read/re-fetch only for a restyle, full rewrite or new page. Don't burn steps and prompt tokens repeating setup that's already in context.
3. **No italic headings, no ALL-CAPS small headers.** `em` in body copy may be italic; never italic in h1/h2/h3, mastheads or display lines. Emphasize a heading word with weight 600 or the single accent colour, upright.
4. **Build directly.** When the request already says what the page is about, create it — do not ask clarifying questions first; pick sensible content and mention assumptions in one line at the end.
5. **Do not call `design_check`, `run_command`, PowerShell, node or `edit_file` for pages — ever.** `create_page` / `update_page` validate design + script syntax themselves — including find/replace `edits` (the full edited result is checked, not just raw rewrites). Edit an existing page only with `update_page` (prefer small exact `edits`; full code requires `base_version`). Never write `.page.html` with raw file tools. Do not shell out to inspect/grep/verify a page or a cached tool-result copy of one (a follow-up once burned 20+ PowerShell calls checking characters this way): use `read_page`, `search_content` or `read_file`, and trust a successful `update_page` result with at most one read/search afterwards. If the user explicitly asks for a non-Flowr font/accent, do not keep `flowr-style` and swap `--f-serif` / `--f-blue` — the gate rejects it; either use `page_kit({style})` with an alternate kit + its style marker, or explain the Flowr constraint.
6. **No raw tool-call text.** Never paste `{"title":…,"widget_code":…}`, `<call:render_widget …>` or `{"id":"p_…","edits":[…]}` into the reply — call the tool. Never claim a page was created/updated unless the tool call succeeded in this turn.
7. **Persist with `await window.page.storage.*`** (pages) / `await window.widget.storage.*` (widgets). `get/set/delete/list` return Promises — `await` them; never compare a Promise to a value; limit 60–90 KB; wrap in try/catch. Render user data with `textContent`, never `innerHTML`. Scripts must pass the server syntax check.
8. **Responsive + accessible:** `@media` at 900 px and 640 px, fluid display sizes with `clamp()`, contrast ≥ 4.5:1, `:focus-visible` outlines, `prefers-reduced-motion` guard. No fixed positioning, no nested scroll panes, no network requests.
9. **One source of truth for numbers and units.** Store canonical values once (e.g. budget in RUB); when a currency/unit/percentage toggle is added, convert **every** displayed amount including hero totals, ledger totals, summaries and copied text — never show the base number with a converted symbol. Update derived prose too (hero kicker/eyebrow/aria labels), not just inputs: a hardcoded “75% country loaf” label must follow an 80% preset.
10. **Buttons that copy, link or tick must fail visibly.** Clipboard `writeText` can reject in the sandbox/headless; wrap it in try/catch and offer a fallback (`execCommand` textarea) plus visible state (`Copied` 2 s, or `Copy unavailable`). External links call `window.openLink(url)` when available and fall back to `window.open(url, '_blank', 'noopener')`; internal jumps prefer a real `<a href="#section">` (the host intercepts and scrolls) or non-smooth `scrollIntoView({ block: 'start' })` — smooth scrolling can stall inside the sandboxed iframe.
11. **Timers and persisted state must survive reloads and cleanup.** Persist an absolute start/end timestamp (recompute elapsed on load) or saved elapsed, clear intervals on stop/reset/unmount, guard against double-logging after reload, and keep existing storage data/rows intact when a follow-up changes calculator defaults (recorded rows keep their snapshot; defaults migrate once).
12. **Verify before replying after every follow-up.** Re-check the specific interaction you changed (preset → dose → yield, toggle → total, reload → persisted value, timer stop → no further ticks), keep old storage keys/data, and do not claim fixed unless you can explain the new logic.

## Page structure recipe (Flowr v7)

- Masthead: Flowr wordmark (Crimson Text 20 px) · DM Sans nav links · mono meta label on the right · 1 px rule hairline.
- Hero: Crimson Text `h1` (weight 500, upright — one phrase may take the single accent) + DM Sans deck (max 62ch) + mono meta row on the left; optional aside with a large DM Sans figure and a 2 px hairline left border.
- Body: section labels in sentence-case DM Sans 500 ("01 / Overview"); hairline KPI strip; flat mono cards (`--f-panel` surface + 1px hairline, no shadow); tables with sentence-case DM Sans 600 headers, no header band, no ALL-CAPS, right-aligned DM Sans numbers; checklists with 18px blue-fill boxes + white tick; monochrome ink charts/bars/progress; a Flowr blockquote (DM Sans, left hairline) as the emotion beat; mono footer rule (11px, sentence case).
- Interactivity: at least one real interactive element tied to `page.storage` (checklist, planner note, waitlist email, filters, quiz) — it must actually work after reload.
- Real content: replace every demo label with the user's subject and data; page usually 12–35 KB; minified stubs fail validation.

## Presets (built from the same Flowr system)

`Dashboard` (figures, effort bars, up-next, persisted checklist) · `Calendar` (week grid, persisted weekly checklist + focus note) · `Landing page` (hero, three promises, local waitlist form) · `Study page` (core idea, key terms, persisted plan + quick quiz). When refining a preset page keep its CSS classes and palette; extend, don't restyle.

## Inline widgets (`render_widget`)

Compact Flowr glanceables: DM Sans 13 px body, chat-style **DM Sans 600** compact headings (a short display figure may use Crimson Text 500), DM Mono code/meta labels; dark mono surfaces, brand blue `#2A78D6` only on one primary action/link (plus selected pills/toggles) with explicit `#FFFFFF` text, accent `#e48921` max once; flat cards radius 12 and rounded-square pills radius 6–8 (no pills 999px, no gradients/shadows, no ALL CAPS). Stable height ≤ ~520 px, no header/title duplication (the frame draws none). State via `window.widget.storage`; buttons may call `window.sendPrompt(text)` only from real click/key handlers (gesture-guarded). Use `present_choices` (with a small `preview.widget_code` per option for visual picks) when the user should choose between looks. Compact calculators/quiz widgets: show live derived numbers with consistent units, persist settings/history with `await`, clear timers on stop/reset/re-render, and ensure percentages always sum to 100 (largest remainder) and answers cannot be marked before a click.

## Bridge & sandbox

- Sandboxed iframe, no network, CSP blocks external requests. Fonts injected: **Crimson Text, DM Sans, DM Mono**.
- Pages: `window.page.storage`, read-only `window.vault.notes.list/read`, `window.vault.tasks.list`, `window.vault.search`, `window.vault.image(path)` → data URL.
- Widgets: `window.widget.storage`, `window.sendPrompt`, `window.openLink`.
- Flowr v7 tokens inside the sandbox: `--fr-ground`, `--fr-surface`, `--fr-surface-strong`, `--fr-panel`, `--fr-ink`, `--fr-bone-70/60/30`, `--fr-rule-15/12/10/06`, `--fr-brand-blue`, `--fr-accent`, `--fr-font-display`, `--fr-font-body`, `--fr-font-mono`, `--fr-radius-chip/control/card`. Legacy widget aliases also work: `--surface`, `--surface-2`, `--border`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent` (brand blue), `--danger`, `--success`, `--warning`, `--radius`, `--font-display`, `--font-sans`, `--font-mono` (light/dark switch automatically via `data-theme`). On Flowr pages the `--f-*` variables from the Flowr kit have the same v7 values.

## Common rationalizations

| Excuse | Reality |
|---|---|
| “A neon brutalist look will be more exciting.” | The app is Flowr; pages must share its typography and palette. Use the single accent moment, not a foreign theme. |
| “I’ll ask what subject they want first.” | The request already describes the page; build it directly with sensible content and note assumptions. |
| “I’ll just edit the `.page.html` with edit_file.” | Raw file tools refuse Flowr-managed notes/pages; use `update_page`. |
| “I’ll run design_check to be safe.” | design_check is for print/PDF documents; interactive pages validate inside create_page/update_page. |
| “I can skip awaiting storage.” | `page.storage.get/set` return Promises; unawaited calls silently break persistence. |
| “Another serif will do.” | Crimson Text 500 is the Flowr heading face — don't substitute another serif. |

## Red flags

- Page uses fonts other than Crimson Text / DM Sans / DM Mono (Flowr), or a palette unrelated to Flowr v7 tokens.
- ALL-CAPS small headers, fully-rounded pills, stroked neutral buttons, shadows on cards, or orange painted on multiple elements.
- Plain unstyled browser cards/inputs, white body in dark mode, no `@media` breakpoints.
- Raw tool-call JSON/XML in the reply, or “Updated the page” without a successful tool call.
- Scripts with `innerHTML`, unawaited storage, or syntax errors (page will be rejected).
- Calling run_command, design_check or edit_file while building a page.

## Pitfalls seen in QA

- Pasted tool args as fenced JSON/XML (self-healed in chatRoute, but still wrong) — call the tool.
- A broken `<script>` (double-escaped backticks, `storage.get()` not awaited) → render error card; keep scripts simple, test logic mentally, await storage.
- Hardcoded white page bodies → invisible text in the dark app; use `var(--f-paper)` / `var(--fr-ground)` / `var(--text-primary)`.
- Asking clarifying questions for an already-specified page → creates friction; build and note assumptions.
- Calling `design_check`/`run_command` on interactive pages wastes minutes; those checks are for PDFs/documents.
- `edit_file` refuses `.page.html`; always use `update_page`.
- **Currency/unit toggle only converted line items** — the grand total kept the base number with the new symbol (e.g. 14,200.00 € instead of 154.35 €). Convert every display from the canonical stored value and verify a round-trip edit while non-base currency is selected.
- **Stale derived copy** — hardcoded “75% country loaf” in the kicker stayed after switching the hydration preset to 80%. Wire numeric labels to state or keep them number-free.
- **Clipboard silent failure** — copy buttons showed no feedback when `navigator.clipboard` rejected. Always catch and fall back / show “Copy unavailable”.
- **Smooth scroll jump did nothing in the sandbox** — a button using `scrollIntoView({ behavior: 'smooth' })` left scrollY unchanged in an automated run; use a real `<a href="#id">` anchor (host scrolls) or non-smooth `scrollIntoView({ block: 'start' })`.
- **Follow-up edits bypassed the design gate** — swapping `--f-serif` to Inter and `--f-blue` to `#7C3AED` passed through find/replace edits while keeping `flowr-style` (now rejected; explicit off-brand requests belong in an alternate kit with its own marker).