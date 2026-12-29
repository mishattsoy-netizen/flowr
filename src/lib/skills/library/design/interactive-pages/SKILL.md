---
name: interactive-pages
description: Use when building Flowr interactive pages or widgets
bundle: design
source: bundled
version: 6
---

# Interactive Pages & Widgets — Flowr design system v7

Use for any saved Interactive Page (`create_page` / `update_page`) and any inline chat visual (`render_widget`). Flowr v7 is the default: everything inside Flowr looks like Flowr. Alternate page kits exist only when the user explicitly asks for another look.

## When to Use

- Any saved Interactive Page (`create_page` / `update_page`): dashboards, planners, journals, travel pages, trackers, calculators, landing pages.
- Any inline chat visual (`render_widget`): calculators, trackers, quizzes, charts, diagrams, cards, compact tools.
- Refining a page in follow-ups: preserve data/storage, fix inconsistencies, restyle only on explicit request.
- Not for printable PDFs/documents (`design-document`/`pdf`) or static `.html` reports (`write_file`).

## Rules

1. **Typography (v7).**
   - **Headings:** Crimson Text 500 (600 rare emphasis; never italic) for h1/h2/h3 and the Flowr wordmark. Never set decks, quotes, cards or body in serif.
   - **Body & controls:** DM Sans 400 everywhere (16px/1.55 pages, 13px widgets, tracking -0.005em); DM Sans 500 for buttons/labels/tabs/table heads; 600 for strong.
   - **Meta/code:** DM Mono 400/500 only for code, URLs and small meta (`11px`, tracking `.06em`). Small headers are sentence case — **never ALL CAPS**.
2. **Palette (dark default; light variant required).**
   - Dark: ground `#141413`, surface `#181817`, surface-strong `#1F1F1E`, panel `#2A2A28`, ink `#eeeee8`, secondary `bone-70`, muted `bone-60` (never lighter for text), hairlines `rule-15/12/10`.
   - Light (`data-theme="light"`): ground `#ebebeb`, surface `#e7e7e7`, ink `#242423`, secondary/muted rgba(0,0,0,.70/.60).
   - **Brand blue `#2A78D6` only** for links, primary buttons, selected pills/toggles/filters and focus rings. Selected pills/chips/tabs/filter buttons are a **solid `#2A78D6` fill with white `#FFFFFF` text** — never a translucent blue tint, blue outline-only active state or neutral fill. Primary buttons are blue with explicit `#FFFFFF` text.
   - **Warm accent `#e48921` (light `#FA6A2B`) at most ONE moment per page** (e.g. one emphasized H1 word, upright). Never borders, multiple headings, chips, progress or quotes.
   - Green/amber/red (`#22C55E` / `#D9A441` / `#CC3925`) only for real semantic status.
   - Flowr token variables are enforced: keep `--f-serif` Crimson Text, `--f-sans` DM Sans, `--f-mono` DM Mono, `--f-blue` `#2A78D6`, `--f-warm` `#e48921`/`#FA6A2B`.
3. **Components.** Flat mono cards (surface + 1px rule hairline, radius 12, no shadow); neutral buttons rule-10 fill, no stroke, radius 8; chips/pills rounded squares radius 6–8 (never fully round); notes checklists 18px radius-5 checkboxes with blue fill + white tick, checked text struck `bone-60`. No gradients, glows, blur, colored card fills or decorative arrows.
4. **Copy discipline — labels, not prose.** One H1 + at most one deck line (≤16 words). **No description/subtitle under every section, card, table, form or button**; no “what this page does” helper sentences, no “Fill X to preview” hints, no restating labels. Put explanations only where a rare error/empty state needs one short sentence. Labels ≤ 5 words, table headers 1–3 words. Tool/tracker/journal pages should read as controls + numbers + data with almost no paragraph text. Content-first pages (landing/editorial) may have short scannable prose, not padding.
5. **Setup once per chat.** Before `create_page` or a full rewrite: `read_skill("interactive-pages")`, then `page_kit({style:"flowr"})` (or another kit only for an explicit style request), and build from that starter. **Small follow-ups in the same chat skip the skill and page_kit** — call `read_page`, then targeted `update_page` edits. Never re-fetch setup you already have.
6. **Build directly.** When the request describes the page, build it with sensible assumptions; ask only if a missing fact truly blocks work. Do not ask clarifying questions for already-specified content.
7. **Edit only with `update_page`.** Prefer small exact `{find, replace}` edits; full rewrites need `base_version`. `create_page`/`update_page` validate design + script syntax, including the full edited result. Never write `.page.html` with raw file tools. **Never inspect/grep/verify a page or cached copy with `run_command`, PowerShell, node or shell commands** — use `read_page`, `search_content` or `read_file`; trust a successful update and do at most one read/search after. Do not call `design_check` or `edit_file` for pages.
8. **Persistence & state.** `await window.page.storage.*` (pages) / `await window.widget.storage.*` (widgets): get/set/delete/list return Promises; limit 60–90 KB; wrap in try/catch; render user data with `textContent`, never `innerHTML`. One canonical unit/value: currency or unit toggles must convert every displayed amount including hero/ledger totals and copied text. Timers persist timestamps/elapsed, reconnect on reload, clear intervals on stop/reset, never double-log. Keep old storage keys/rows when defaults change. Derived labels/kickers with numbers must update live (no hardcoded “75%” after switching to 80%).
9. **Visible button feedback.** Clipboard buttons: try `navigator.clipboard.writeText`, catch rejection, fall back to textarea `execCommand('copy')`, and show visible `Copied` (2s) or `Copy unavailable`; never fail silently. External links call `window.openLink(url)` if available else `window.open(url,'_blank','noopener')`. Internal jumps use a real `<a href="#id">` (host scrolls) or non-smooth `scrollIntoView({block:'start'})`.
10. **Responsive + accessible:** `@media` at 900px and 640px, `clamp()` display sizes, contrast ≥4.5:1, `:focus-visible` outlines, `prefers-reduced-motion` guard. No fixed positioning, nested scroll panes or network requests.
11. **Explicit style changes.** Other `page_kit` styles (paper, terminal, editorial, brutal, aurora, candy, swiss) are allowed only when the user explicitly asks for that look; use the kit's marker and keep all features/data. Never keep `flowr-style` while swapping fonts/accent (the gate rejects it) — tell the user Flowr stays Crimson/DM Sans/blue, or switch to an alternate kit.
12. **No raw tool calls in replies.** Never paste widget/page code, JSON args or `<call:…>` text. Never claim a page/widget changed unless the tool call succeeded this turn.

## Page structure (sparse Flowr v7)

- Masthead: Flowr wordmark (Crimson Text 20px) · DM Sans nav · mono meta — 1px hairline.
- Hero: Crimson H1 (weight 500, upright; optional one accent phrase) + optional one-line deck + tiny mono meta row. No kicker/eyebrow.
- Body: section headings (Crimson 24–28px) directly followed by content. Hairline KPI strip (`label`, big value, short delta), flat mono cards with data/charts/lists, tables with sentence-case DM Sans 600 headers and no caption. No explanatory paragraphs under sections/cards/tables/forms.
- Interactive element persisted with `page.storage` (checklist, calculator, journal, filter, planner) must work after reload.
- Footer: single mono meta line; no pitch or instructions.
- Starter demo copy is placeholder only — replace with the user's real content and keep it equally terse.

## Inline widgets (`render_widget`)

- **One frame only.** `framed` = the host draws the app card (border, 12px padding, background). Start directly with controls; **never draw your own outer card, border, body background or big outer padding inside a framed widget** (the gate rejects it). `bare` = transparent floating SVG/diagram/mockup with no padding; `canvas` = fixed-height stage for games/simulations. On follow-ups keep the original `surface`, `width` and root structure unless asked to change them.
- Compact: ≤520px tall (compact width ≤380px for tools/cards; wide ≤680px default), 13px body, labels ≥11px, headings ≤15px, no inner header/title/chrome (the host adds the hover menu).
- No helper paragraphs or subtitles; labels + values + controls only. Flat Flowr tokens (no hex/rgb/named colours — except computed data swatches for pigments/swatches — no gradients, shadows or emoji).
- Primary action: solid `#2A78D6` fill with explicit `#FFFFFF` text, radius 8; active chips solid blue + white; chips radius 6–8; accent max once.
- State via `window.widget.storage` (await, try/catch); buttons may call `window.sendPrompt(text)` only from real clicks/keys (gesture-guarded, rate-limited); `window.openLink`.
- Calculated widgets: show live derived numbers with consistent units; percentages always sum to 100 (largest remainder); quiz answers are not marked before a click; timers count down accurately, persist, and clear intervals on stop/reset/re-render.
- Use `present_choices` (with small preview widgets per option) for visual picks.

## Bridge & sandbox

- Sandboxed iframe, no network, no external requests. Fonts injected: **Crimson Text, DM Sans, DM Mono**.
- Pages: `window.page.storage`, read-only `window.vault.notes.list/read`, `window.vault.tasks.list`, `window.vault.search`, `window.vault.image(path)` → data URL.
- Widgets: `window.widget.storage`, `window.sendPrompt`, `window.openLink`.
- Tokens: `--fr-ground/surface/surface-strong/panel/ink`, `--fr-bone-70/60/35/30`, `--fr-rule-15/12/10/06`, `--fr-brand-blue`, `--fr-on-blue`, `--fr-accent`, `--fr-success/warning/danger` (+`-soft`), `--fr-font-display/body/mono`, `--fr-radius-chip/control/card`; legacy aliases (`--surface`, `--surface-2`, `--border`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent`, `--danger`, `--success`, `--warning`, `--radius`, `--font-sans`, `--font-mono`, `--font-display`) also switch with theme. Status colours only for real status, never decoration.

## Efficiency rules

- Call `read_skill("interactive-pages")` once per chat; `page_kit` once for the initial page/rewrite. Page follow-ups: `read_page` once + targeted `update_page` edits; never call `read_skill`/`page_kit` again for small edits, never call `list_pages` unless the user asks to list pages, and never re-read/open the page again after a successful `update_page` unless the update failed or the user asks.
- **Widget requests are minimal:** for `render_widget`, read this skill once and call `render_widget` directly. Do NOT call `page_kit`, `list_pages`, `read_page`, `design_tokens`, `read_design_system`, `search_content`, `search_chats`/`read_chat`, profile tools or `web_search` for a widget. A widget follow-up is just one `render_widget` call — never call `read_skill` a second time in the same chat; preserve `surface`, `width` and root structure. All widget tokens are listed in this skill; don't search the repo for them.
- Pages: use the exact id/path returned by `create_page` (or `open_in_split`), never a guessed slug; don't call `list_pages` to rediscover it, and don't call `read_page` after create unless the user asks for a follow-up edit. Trust `create_page`/`update_page` success; at most one read/search after an edit. Don't call `open_in_split` again if the page is already open. Skip profile tools unless the user shares durable preferences.
- `web_search`: at most 1–2 queries, only when a real fact (hours, addresses, fresh prices) is needed and not known; never loop 5–8 searches for a page.
- No shell/PowerShell loops to verify characters/formatting; one focused edit call beats many micro-edits; keep reply text short.

## Common rationalizations
| Excuse | Reality |
|---|---|
| “A neon/brutalist look will be more exciting.” | Flowr pages use Flowr v7 unless the user explicitly asks for an alternate kit. |
| “I’ll add a short description under each section so it’s clear.” | Users can’t focus; labels and data are clear enough. Delete helper prose. |
| “I’ll add my own card inside the framed widget.” | The host already draws the single frame; a root card makes a double strip. |
| “Selected chip looks good with blue tint + blue outline.” | Selected pills are solid blue with white text — no tint, no outline-only. |
| “I’ll just edit the `.page.html` with edit_file.” | Use `update_page`; raw file tools refuse managed pages. |
| “I’ll run design_check/run_command to be safe.” | Both are wrong for pages; validation runs inside create/update_page. |
| “I can skip awaiting storage.” | Get/set return Promises; unawaited calls break persistence. |
| “I need to re-read the skill for a small follow-up.” | Follow-ups use read_page + update_page edits only. |

## Red flags

- Wrong fonts or colours, or a Flowr page missing Crimson/DM Sans/DM Mono or `--f-blue: #2A78D6`.
- Selected pills/filters using a translucent blue tint or blue outline instead of solid blue fill + white text.
- Helper paragraphs or subtitles under sections, cards, tables, buttons or controls.
- A framed widget whose root draws its own outer card, border or background (double frame).
- A widget follow-up that changes surface/width/root structure without being asked.
- Copy buttons with no visible success/failure; currency totals not converting; stale hardcoded numbers.
- Shell/PowerShell/page edits outside `update_page`; re-reading the skill on small follow-ups.

## Pitfalls seen in QA

- **Too much prose** — explanatory sentences under almost every section/table/button/control; pages read like tutorials. Use labels + data; one deck line max.
- **Translucent/outline active pills** — e.g. blue-soft fill + blue border instead of solid blue/white; inconsistent with other filters. Gate now rejects.
- **Double-framed widget** — adding `.card{background;border;padding}` inside a `framed` widget produced an outer strip on follow-up. Root must be flush; gate now rejects.
- **Currency toggle converted lines only** — hero/ledger totals kept base currency; convert all displays; test RUB→EUR→USD and edit in non-base currency.
- **Stale derived copy** — hardcoded “75%” kicker stayed after switching preset to 80%; wire to state or omit numbers.
- **Clipboard silent failure** — always catch + fallback + visible `Copied`/`Copy unavailable`.
- **Smooth-scroll anchor stalled** in sandbox — use real `<a href="#id">` or non-smooth block scroll.
- **Shell verification spiral** — 20+ PowerShell calls checking page source glyphs; trust update_page, use read_page/search_content at most once.
- **Follow-up edits bypassed gate** — swapping `--f-serif`/`--f-blue` kept `flowr-style`; now rejected; alternate styling goes through a kit with its own marker.
