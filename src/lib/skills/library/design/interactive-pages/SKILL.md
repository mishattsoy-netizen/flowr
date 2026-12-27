---
name: interactive-pages
description: Use when building Flowr interactive pages or widgets
bundle: design
source: bundled
version: 2
---

# Interactive Pages & Widgets — Flowr design system

Use this skill whenever the user asks for an Interactive Page (`create_page` / `update_page`) or an inline chat visual (`render_widget`). It overrides generic web/marketing looks: **everything inside Flowr looks like Flowr** — the app's default design system.

## When to Use

- Any saved Interactive Page (`create_page` / `update_page`) — dashboards, study pages, planners, landing pages, travel pages, trackers, journals.
- Any inline chat visual (`render_widget`) — diagrams, charts, mockups, cards, calculators, quizzes, games.
- Refining a clicked preset (Dashboard, Calendar, Landing page, Study page) — keep the Flowr look and extend it.
- Not for printable PDFs/documents (`design-document` / `document-pdf` + `design_check`) or static `.html` reports (`write_file`).

## Hard rules

1. **Flowr style only, always — exact palette and type.** Typography: **Crimson Text** (weight 500, **never italic**) for h1/h2/h3 and the brand wordmark only; **DM Sans 400** for ALL body copy — paragraphs, decks/ledes, card text, lists, tables, buttons, inputs, quotes (16px/1.5, letter-spacing -0.005em). Never set decks, quotes, cards or body in Crimson. **DM Mono 400** only for small labels/meta and tabular numbers (11px, tracking .06em). Palette: paper `#F2F2F0` / panel `#F7F7F5` (dark `#141413` / `#1E1E1C`), ink `#242423` (dark `#EEEEE8`), secondary `#5A5A58`, muted `#6D6D6A` minimum for text (never lighter), hairlines `rgba(36,36,35,.12)` (dark `rgba(233,233,226,.12)`), fill `rgba(...,.06)`. **Blue = `#2A78D6` (Flowr brand blue) ONLY** for links, primary action buttons and focus rings — never a lighter/darker invented blue, never on charts, progress bars, ticks, pills, borders or card fills. **Warm accent `#E85A1F` (dark `#E48921`) at most ONE moment per page** — e.g. one emphasized word in the H1 (`font-style: normal`), never borders, multiple headings, chips, progress or quotes. Everything else is monochrome ink/bone; green/amber/red only for real semantic status (`#2E7D4F/#B26A00/#C0392B`), not decorative KPI arrows. No gradients, noise textures, blur, colored card fills or glows.
2. **Call `read_skill("interactive-pages")`, then `page_kit({ style: "flowr" })` before every `create_page` or full page rewrite.** Build your page from that starter (or from a Flowr preset: Dashboard, Calendar, Landing page, Study page). Keep its masthead rule, serif display hero + **DM Sans deck**, hairline KPI strip, quiet panels, DM Mono table headers, monochrome checks/progress/charts, footer.
3. **No italic headings.** `em` in body copy may be italic per Flowr typography, but never italic in h1/h2/h3, mastheads, quotes or display lines; if you emphasize a word in a heading, use the single warm accent color, upright.
4. **Build directly.** When the request already says what the page is about, create it — do not ask clarifying questions first; pick sensible content and mention assumptions in one line at the end.
5. **Do not call `design_check`, `run_command` or `edit_file` for pages.** `create_page` / `update_page` validate design + script syntax themselves; edit an existing page only with `update_page` (find/replace edits or full code with `base_version`). Never write `.page.html` with raw file tools.
6. **No raw tool-call text.** Never paste `{"title":…,"widget_code":…}`, `<call:render_widget …>` or `{"id":"p_…","edits":[…]}` into the reply — call the tool. Never claim a page was created/updated unless the tool call succeeded in this turn.
7. **Persist with `await window.page.storage.*`** (pages) / `await window.widget.storage.*` (widgets). `get/set/delete/list` return Promises — `await` them; never compare a Promise to a value; limit 60–90 KB; wrap in try/catch. Render user data with `textContent`, never `innerHTML`. Scripts must pass the server syntax check.
8. **Responsive + accessible:** `@media` at 900 px and 640 px, fluid display sizes with `clamp()`, contrast ≥ 4.5:1, `:focus-visible` outlines, `prefers-reduced-motion` guard. No fixed positioning, no nested scroll panes, no network requests.

## Page structure recipe (Flowr)

- Masthead: Flowr wordmark (Crimson 20 px) · mono nav links · mono label on the right · 1 px bottom rule.
- Hero: Crimson `h1` (clamp 42–82 px, upright — one phrase may take the single warm accent) + DM Sans deck (max 62ch) + DM Mono meta row on the left; optional aside with a large DM Sans figure and a 2 px hairline left border.
- Body: sections numbered in DM Mono labels ("01 / Overview"); hairline KPI strip; quiet panels on `--f-panel` with 1 px rules; tables with DM Mono uppercase headers and right-aligned mono numbers; checklists with ink ticks (never blue); monochrome ink charts/bars/progress; a Flowr blockquote (DM Sans, left hairline) as the emotion beat; mono footer rule.
- Interactivity: at least one real interactive element tied to `page.storage` (checklist, planner note, waitlist email, filters, quiz) — it must actually work after reload.
- Real content: replace every demo label with the user's subject and data; page usually 12–35 KB; minified stubs fail validation.

## Presets (built from the same Flowr system)

`Dashboard` (figures, effort bars, up-next, persisted checklist) · `Calendar` (week grid, persisted weekly checklist + focus note) · `Landing page` (hero, three promises, local waitlist form) · `Study page` (core idea, key terms, persisted plan + quick quiz). When refining a preset page keep its CSS classes and palette; extend, don't restyle.

## Inline widgets (`render_widget`)

Compact Flowr glanceables: DM Sans 13 px body (no Crimson body text), DM Mono labels/numbers, Crimson Text only for a short display heading/figure if needed — upright, never italic; monochrome ink/bone surfaces, brand blue `#2A78D6` only on one primary action/link, at most one warm accent; stable height ≤ ~520 px, no header/title duplication (the frame draws none). State via `window.widget.storage`; buttons may call `window.sendPrompt(text)` only from real click/key handlers (gesture-guarded). Use `present_choices` (with a small `preview.widget_code` per option for visual picks) when the user should choose between looks.

## Bridge & sandbox

- Sandboxed iframe, no network, CSP blocks external requests. Fonts injected: Crimson Text, DM Sans, DM Mono.
- Pages: `window.page.storage`, read-only `window.vault.notes.list/read`, `window.vault.tasks.list`, `window.vault.search`, `window.vault.image(path)` → data URL.
- Widgets: `window.widget.storage`, `window.sendPrompt`, `window.openLink`.
- App tokens inside the sandbox: `--surface`, `--surface-2`, `--border`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent`, `--danger`, `--success`, `--warning`, `--radius`, `--font-sans`, `--font-mono` (light/dark switch automatically via `data-theme`).

## Common rationalizations

| Excuse | Reality |
|---|---|
| “A neon brutalist look will be more exciting.” | The app is Flowr; pages must share its typography and palette. Use warm accent contrast, not a foreign theme. |
| “I’ll ask what subject they want first.” | The request already describes the page; build it directly with sensible content and note assumptions. |
| “I’ll just edit the `.page.html` with edit_file.” | Raw file tools refuse Flowr-managed notes/pages; use `update_page`. |
| “I’ll run design_check to be safe.” | design_check is for print/PDF documents; interactive pages validate inside create_page/update_page. |
| “I can skip awaiting storage.” | `page.storage.get/set` return Promises; unawaited calls silently break persistence. |

## Red flags

- Page uses fonts other than Crimson Text / DM Sans / DM Mono, or a palette unrelated to Flowr tokens.
- Plain unstyled browser cards/inputs, white body in dark mode, no `@media` breakpoints.
- Raw tool-call JSON/XML in the reply, or “Updated the page” without a successful tool call.
- Scripts with `innerHTML`, unawaited storage, or syntax errors (page will be rejected).
- Calling run_command, design_check or edit_file while building a page.

## Pitfalls seen in QA

- Pasted tool args as fenced JSON/XML (self-healed in chatRoute, but still wrong) — call the tool.
- A broken `<script>` (double-escaped backticks, `storage.get()` not awaited) → render error card; keep scripts simple, test logic mentally, await storage.
- Hardcoded white page bodies → invisible text in the dark app; use `var(--surface)` / `var(--text-primary)`.
- Asking clarifying questions for an already-specified page → creates friction; build and note assumptions.
- Calling `design_check`/`run_command` on interactive pages wastes minutes; those checks are for PDFs/documents.
- `edit_file` refuses `.page.html`; always use `update_page`.
