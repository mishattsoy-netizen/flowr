# Flowr Page Design Playbook (Interactive Pages)

Why: the first Visuals QA showed generated `.page.html` pages were generic flat cards (or unstyled white pages in the dark app). Dribbble / Godly reference pass (2026-12-27) showed the qualities that make a page feel designed: a clear atmosphere/background, an intentional colour story, expressive display typography paired with quiet body type, one bold layout move (oversized hero, asymmetric rail, bento mosaic, card stack, ruled editorial), real depth (ruled lines, sticky tape, offset shadows, glow), and small motion — instead of token-grey boxes with a blue button.

## The Page Kit (`src/lib/pages/pageKit.ts`, tool `page_kit`)

Every page must be built from a kit: the agent calls `page_kit({ style })`, adapts the returned starter HTML/CSS/JS to the user's content, and passes it through `create_page`/`update_page`. Clicked presets (`src/lib/pages/presets.ts`) use the same kits.

| Kit | Mood | Best for | Signature |
|---|---|---|---|
| `aurora` | Liquid glass / aurora gradient | dashboards, hubs, SaaS/product landing, goals | gradient mesh bg, frosted nav pill, glass bento tiles, SVG ring, gradient italic serif line |
| `editorial` | Magazine / field notes | study pages, reading notes, explainers, math scrolls, travel essays | paper texture, masthead rule, huge Crimson Text, drop cap, numbered chapters, pull quote, margin checklist |
| `brutal` | Neo-brutalist pop | landing pages, studio/portfolio, launches, roadmaps | acid/cobalt/coral blocks, thick ink borders, hard offset shadows, outline display type, marquee, sticker tags |
| `terminal` | Pro data desk | trading journals, finance/analytics dashboards, streaks | ticker strip, monospace labels, green/red deltas, big lead metric, SVG equity chart, heatmap, risk bars |
| `paper` | Field journal / planner | weekly planners, calendars, routines, recipes, reading logs | warm lined paper, taped sticky goal note, 7-day ruled columns, habit dot buttons, stamp badge |
| `candy` | Playful soft / learning | habit trackers, quizzes, flashcards, wellness, challenges | pastel gradient blobs, 24px rounded cards, gradient headline, streak card, pill toggles, answer feedback |
| `swiss` | Typographic grid | portfolios, architecture, minimal landings, indexes | strict grid, huge tight-tracked headline with one red accent, mono meta rail, numbered rows, 1px-gap stat tiles |

Supporting details baked into the kits:
- Light + dark palettes via `:root` and `:root[data-theme="dark"]` — the app defaults to dark, so hardcoded white pages are rejected.
- Fonts injected by Flowr tokens: `Crimson Text` (serif display), `DM Sans`, `DM Mono`; system fallbacks included.
- Responsive: `clamp()` display sizes + `@media` at ~900px and ~640px; single-column mobile, no horizontal scroll.
- Interactivity: checklists/filters/habit dots/quiz buttons wired with `textContent` (never `innerHTML`), `await window.page.storage.*`, `prefers-reduced-motion` guard.
- No network, no fixed positioning, no nested scroll areas; contrast ≥ 4.5:1.

## Reference principles (from Dribbble / Godly / Awwwards browsing)

1. **One atmosphere per page** — gradient mesh, paper grain, blueprint grid, ruled lines; never flat default background.
2. **Type contrast** — one oversized display face (serif italic, heavy grotesk, or tight sans) + small readable body; labels in uppercase mono/DM Sans with letterspacing.
3. **One bold move** — oversized headline, asymmetric rail, full-bleed colour block, marquee, taped note, or dense bento grid.
4. **Depth without kitsch** — soft glow/shadow/tape/offset shadow; avoid random gradients everywhere.
5. **Colour story** — 1 primary accent + 1-2 supporting hues + neutrals; semantic status colours only for data.
6. **Real micro-interactions** — hover lift, pressed chips, saved ticks, live counters; nothing auto-sends prompts on load.
7. **Density follows purpose** — editorial/reading = generous whitespace (max 66ch); terminal/dashboard = compact rows and tabular numerals.
8. **Content beats decoration** — replace every demo label with the user's real topic/data; never ship the starter verbatim.

## Server-side design gate (`validatePageDesign` in `src/lib/agent/tools/pages.ts`)

`create_page` / full `update_page` reject:
- inline JS syntax errors (compiled with `node:vm` — never executed);
- thin pages (< 4 KB);
- pages without a `<style>` block + Flowr `var(--…)` tokens;
- hardcoded light `html`/`body` backgrounds (`#fff`, `white`, `#f8…`);
- non-responsive pages (no `@media` / `clamp(`).

`render_widget` also compiles inline scripts and rejects syntax errors (Gemini 3.1's escaped-backtick tracker failure). Errors are actionable so the model retries with the kit.

## Prompt + skill wiring

- `prompt.ts`: "Interactive Page art direction — MANDATORY" rule naming all seven kits; forbidden pseudo-tool-call text (JSON/XML/edits) + "never claim an edit without a successful tool call"; `present_choices` previews for visual options; `await` storage.
- `design-web` / `design-dashboard` (version 7): page section rewritten for art-directed pages + page_kit; widgets stay compact/token-styled.
- `chatRoute` self-heal: fenced JSON and XML `<call:render_widget>` → widgets; fenced `{id, edits}` → applied via `repo.updatePage` + page event emitted.

## QA scenarios for page redesign

Run 10 DeepSeek sessions (landing, finance dashboard, travel itinerary, reading/study page, math scroll, workout planner, meal planner, trading review, moodboard/portfolio, widget+note+choices multitask) + 1–2 Gemini (rate limits are tight) and review page screenshots for: distinct style fit, atmosphere, type hierarchy, responsive behaviour, interactivity, no white-page-in-dark bug.
