---
name: design-dashboard
description: Use when building dashboards, KPI views, charts, tables, analytics pages or data widgets — chart rules, density, layout grid, filters, colorblind-safe encoding
bundle: design
source: bundled
version: 10
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Dashboard — Metrics, Charts, Tables

A dashboard answers "what is going on?" in 5 seconds and "why?" in 30. Data density is welcome; clutter is not. Chart and number rules are strict; pair with `design-foundations`.

## When to Use

- Dashboards, analytics pages, KPI strips, report pages with charts, interactive HTML widgets.
- Tables-heavy pages and filterable lists.
- Not for a single narrative chart in a document (`design-document`) or slides (`design-slides`).

## The Iron Law

**One dominant number per view, honest charts, no decoration.** Every pixel of color encodes data or status; if it doesn't, remove it.

## Rules

1. Layout grid: KPI strip (3–5 metrics, one lead metric largest) → primary chart (≥ half width) → supporting charts/tables in a 2-column band.
2. One primary chart per view; secondary charts support it, never compete.
3. KPI cards: label (small caps/muted) → big tabular numeral (display) → delta with direction word and unit; no icons shouting louder than values.
4. Charts: 2D only; bar/line/area as the default vocabulary; no 3D, no rainbow pies, pie ≤ 4 slices (prefer bar list), no dual y-axis unless unavoidable.
5. Color: one sequential ramp family from tokens; categorical palette colorblind-safe (≤ 6 hues); status colors semantic with icon/label.
6. Direct labeling: label series at line ends / bars; legends only when direct labels don't fit; remove gridline clutter, keep one baseline and subtle horizontal rules.
7. Axes: units in axis/tooltip headers, sensible number formatting (K/M), truncated y-axis only when clearly marked.
8. Tables: header rule only, left text / right numerals (tabular), zebra off, compact row height consistent with tokens; overflow scrolls horizontally instead of squashing.
9. Filters/controls at the top-left above content, visually secondary; active filter visible; no modal blocking.
10. Density: 12–14px labels, 20–32px row heights; spacing rhythm from tokens; empty and loading states designed (skeletons preserving layout).

## Common rationalizations

| Excuse | Reality |
|---|---|
| "More colors make the chart readable." | ≤6 categorical hues, colorblind-safe, direct labels. |
| "A pie chart shows parts of a whole best." | Only ≤4 slices; otherwise a sorted bar list. |
| "The dashboard looks empty, add decoration." | Add a useful secondary metric or more whitespace, not ornament. |
| "Every metric should be big." | One lead metric; the rest are supporting cast. |

## Red flags

- 3D/rainbow pies, 8-slice pies, unlabeled axes, legend-only charts, dual y-axis.
- Every KPI card identical size with a colored circle icon.
- Gridline clutter, gradient fills, glow shadows behind charts.
- Numbers without units; deltas without direction; color-only status encoding.
- Five-column tables crushed into narrow cards or wrapped mid-token.

## Process

1. Read the design system + foundations; note the numeral font and color roles.
2. Decide the 5-second takeaway (lead metric + primary chart) and the 30-second story.
3. Lay out grid zones: header/filters → KPI strip → primary chart → supporting band.
4. Build charts with token palette; verify colorblind safety and direct labels.
5. Add empty/loading states; format numbers with units.
6. Audit (`design-audit`) with the data/chart red flags, open in pane, verify at 1280px and 360px.


## Interactive widgets and pages (Flowr 5g)

- Inline visual in chat: `render_widget({ title, widget_code, surface?, width?, height? })` — SVG or HTML fragment, ≤ 100 000 chars. Widgets stay compact and app-token styled (framed/bare/canvas); no inner page titles or outer chrome.
- Saved interactive page: `create_page({ title, code })` (.page.html in the vault sidebar); edit with `update_page` find/replace edits, full rewrites need `base_version`; read with `read_page`.
- **Pages are Flowr-styled by default:** read the `interactive-pages` skill first, call `page_kit({ style: "flowr" })` BEFORE `create_page` or a full rewrite and build from that starter (presets Dashboard/Calendar/Landing/Study are built from it). Flowr design system v7 only: Crimson Text headings (400, upright), DM Sans body/controls, DM Mono code/meta, dark mono app surfaces/ink tokens (light variant available), accent #e48921 once per page + brand blue #2A78D6 actions/selected, flat cards radius 12, rounded-square pills 6–8, sentence-case headers, responsive `@media`, persisted `await window.page.storage`. Other `page_kit` styles are for explicit style requests only. Never ship a plain flat card grid, hardcoded white background or default browser controls; edit pages only with `update_page` (no `edit_file`/`run_command`/`design_check`).
- Server-side validation rejects thin (<4 KB), unstyled, non-responsive, hardcoded-light or syntax-broken pages; read the error and fix it (usually by basing the page on the `page_kit` starter). Pages must stay readable/accessible (contrast ≥ 4.5:1, focus-visible, `prefers-reduced-motion`) and responsive at 900/640/380 px.
- The sandbox has no network: fonts are injected (Crimson Text, DM Sans, DM Mono), Flowr v7 tokens are available (`--fr-ground`, `--fr-surface`, `--fr-surface-strong`, `--fr-panel`, `--fr-ink`, `--fr-bone-70`/`60`, `--fr-rule-15/12/10/06`, `--fr-brand-blue`, `--fr-accent`, `--fr-font-display/body/mono`, `--fr-radius-chip/control/card`), plus widget aliases (`--surface`, `--surface-2`, `--border`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent` = brand blue, `--danger`, `--success`, `--warning`, `--radius`, `--font-display`, `--font-sans`, `--font-mono`) — use them for app surfaces/text, and pair with the kit's own theme-aware palette variables for expressive accents. Load vault images with `const src = await vault.image('assets/photo.jpg')`.
- Bridge: widgets get `sendPrompt(text)` (user-gesture only) + `openLink(url)`; pages get `page.storage.get/set/delete/list` (always `await`!), read-only `vault.notes.list/read`, `vault.tasks.list`, `vault.search`. Render text with `textContent`, never `innerHTML`; scripts must pass the server syntax check.
- Alternate short text, widget, text — never stack widgets back to back; the visual contains no prose answer.
- Design options: use `present_choices` (cards with optional small preview widgets — include previews when options are visual styles) or render options side by side with a `sendPrompt` button per choice.
