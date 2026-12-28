---
name: design-document
description: Use when designing a printable document, report, one-pager, proposal, study plan, menu or booklet (PDF craft) — layout, headers/footers, typography, tables, formulas, page fit and design_check
bundle: design
source: bundled
version: 9
---

# Design Document — Print / PDF Craft

Print has different physics: fixed pages, mm, no hover, no scroll. Build ONE self-contained HTML file from the chosen design system's tokens, run `design_check` until PASS, export with `export_document`, then open the PDF and look at it. Pair with `design-foundations` and `document-pdf`.

## When to Use

- Reports, one-pagers, proposals, resumes, study plans, menus, guides, booklets, whitepapers delivered as PDF.
- Also print-friendly HTML handouts.
- Not for editable Word files (`document-office`) or slide decks (`design-slides`).

## The Iron Law

**The page is a system: sheet frame, footer in flow, fonts loaded, content measured.** No element floats off-grid; no page breaks through a heading, table row or callout; **zero content may be clipped by `overflow:hidden`** — `design_check` must report zero overflow on every sheet before export.

- **Never use `run_command` for document work** — no `copy`/`dir`/`findstr`/`powershell`/`node` checks: `design_check` re-reads the HTML fresh on every call (no caching — never copy the file to "force a fresh check"), fonts ship inside `design/<slug>/tokens.css` + `assets/fonts` (never search the disk for fonts), and `write_file`/`edit_file` update the file in place, `export_document` overwrites the target. Any shell call stalls the chat on an approval card and is unnecessary — use `search_files` for `$`/raw-TeX scans (`design_check` already scans for raw TeX).
## Default look: Flowr dark mono (system `flowr`, v7)

Unless the user asks for another system (Slate Modern, Friendly Classic, Liquid Premium, Dev Dark, Ledger) or a light page, documents use **`design/flowr` — dark mono** (light variant via `.fr-light` on the page root):

- Ground `#141413`, surface `#181817`, surface-strong `#1F1F1E`, panel `#2A2A28`, ink `#eeeee8`, secondary `bone-70 rgba(233,233,226,0.70)`, muted `bone-60 rgba(233,233,226,0.60)` minimum, rules `rgba(233,233,226,0.12)`/`0.10`, fill `rgba(233,233,226,0.06)`, accent `#e48921`, brand blue `#2A78D6`. Light variant `.fr-light`: ground `#ebebeb`, surface `#e7e7e7`, ink `#242423`, rules `rgba(0,0,0,0.12)`. No pure `#FFF`/`#000` on dark, no colored surfaces, red only for danger.
- **Headings: Crimson Text** weight **500** (600 only for a rare emphasized word; never italic, never bold 700 headings): H1 `30px/1.2`, H2 `22px/1.3`, H3 `18px/1.35`, margin-bottom `8px`.
- **Body: DM Sans** weight **400**, `16px/1.55`, letter-spacing `-0.005em`, strong `600`, medium `500` only for buttons/labels/tabs/table heads, paragraph gap `11px`.
- **Code: DM Mono** 400/500 — inline `0.86em` on `rule-06` fill radius 4-5; block `13px/1.5`, surface fill, hairline `rule-10`, radius 12, padding `11px 14px`.
- Muted text minimum `bone-60`; `bone-30`/below are decoration only, never text.
- Lists `6px 0 10px` margin, `22px` padding, `line-height 1.5`, `li+li margin-top 6px`; blockquote `2px rule-12/15` left rule `bone-70`; `hr` `24px` margin between sections only.
- Tables `14px/1.5`: outer frame `1px rule-12`, radius 0; cells `padding 9px 12px`, horizontal `rule-06` hairlines only (no vertical lines); header band `bone-3/rgba(233,233,226,0.06)` fill, sentence-case DM Sans **600** `bone-90`/ink (no ALL CAPS); numeric `th.num` + `td.num` both right-aligned tabular.

**Fonts (offline, mandatory)**: `design/flowr/tokens.css` ships `@font-face` for Crimson Text (400/600/700 + italic, latin + latin-ext), DM Sans and DM Mono. In `<head>` include exactly:
```html
<link rel="stylesheet" href="../../../design/flowr/tokens.css">
```
(path relative to `assets/documents/<slug>/document.html`; adjust depth if saved elsewhere). Google Fonts links alone are not reliable — never ship with fallback Times/Arial/Segoe: `design_check` reports missing fonts.

## Rules

1. **Page frame**: `@page { size: A4; margin: 0 }`; ground on `html, body` with `print-color-adjust: exact`; sheet = `width:210mm; height:297mm; padding:18mm 18mm 12mm; box-sizing:border-box; background:var(--ground); overflow:hidden; display:flex; flex-direction:column`. Page breaks via **`.sheet + .sheet { break-before: page }`** — never `break-after: page` on any sheet, never `min-height` sheets (both create blank trailing pages).
2. **Footer in normal flow** (never `position:absolute`/`fixed`): `.sheet-body { flex:1 1 auto; min-height:0 }` holds all content; `.sheet-footer { flex:0 0 auto; margin-top:10px; padding-top:6px; border-top:1px solid rgba(0,0,0,0.12); display:flex; justify-content:space-between; font-size:11px; color:#6D6D6A }`. The footer is the last flex child, so it always prints inside the frame.
3. **Content budget**: `.sheet-body` must never overflow — `design_check` measures each sheet and fails if anything extends past the bottom padding. Cut copy, tighten spacing, or move a block to the next sheet. Never add `overflow:hidden` to hide overflow.
4. **Headers & titles (strict)**:
   - Start with the H1 title; optionally one muted deck line. **Never put a kicker/eyebrow/meta row above the title** ("PERSONAL FINANCE · STUDENT EDITION", "A 3-PAGE GUIDE" etc.).
   - **Never repeat the title in both header and footer**; when the title already says what it is, don't add a subtitle or meta line saying it again.
   - Running header is optional and only on pages ≥ 2, and must split useful parts: left = short section name, right = section number/topic (e.g. "Iteration 1 · Retry policy"). If nothing useful fits, omit the header entirely.
   - **Single-page docs**: no running header, no kicker; footer optional (a one-pager may omit it, or use a small page indicator only).
   - Footer: single line, right `Page n / N` (or `Strana n / N`); left optional short doc name only if the header doesn't carry it. Cover page has no footer/page number. Don't duplicate bylines/authors inside the title block.
5. **Dividers separate sections, never a heading from its text**: no `hr` directly under a heading, no heading `border-bottom`, no rule under every heading. Use space: `h2 { margin: 22px 0 8px }`, `h3 { margin: 14px 0 6px }`. Place at most one `hr { margin: 24px 0 }` between major sections; never stack an `hr` within 24px of another full-width border, and don't add a decorative rule on the cover/first block.
6. **Spacing (tight, scannable)**: spacing steps 4·6·8·10·12·14·16·18·22·24·28; no pt/px mixing. Sections ~22–24px apart, headings 8px above content, paragraphs 10px; cards `padding 10px 14px`, radius 12, `align-items:start` (never stretched with dead space); callouts `padding 10px 14px`, radius 8; formula block `padding 10px 16px`, `margin 10px 0 12px`, Crimson Text 20px single line (`white-space:nowrap` or shrink to 18–19px — never leave an orphan symbol line).
7. **Type hierarchy**: body 16px/1.5; display sizes per system; h3 visibly different from body; no 3+ heading sizes in a section; keep line length ≤ 75ch; fix runt/orphan last lines by rewording a word (`text-wrap: pretty` where supported).
8. **Tables**: canonical recipe above. Numbers right-aligned with `class="num"` on **both** `th` and `td`; columns sized by content (`colgroup` percentages) — short label/number columns narrow, text columns wide; no triple framing (outer border + fill + row hairlines is fine; outer + fill + hairlines + vertical lines is not). Menu-style lists: no grid box — single-column rows `Name ····· Price` (dotted leader, price right, `&nbsp;` before currency).
9. **Accent & status**: one accent moment per page (e.g. the single callout bar/label OR one key numeral — not every callout + every section number). Blue only for links/buttons/focus; static checkboxes are ink/rule tone. Red only for danger/negative numbers.
10. **Math**: never leave TeX/LaTeX source in HTML or PDF — no `$…$`, `\frac{}{}`, `\cdot`, `\in`, `\mathbb{}`, `\implies`, raw `^`/`_`, and not inside `<span class="math">` or `<code>`. Typeset: italic Crimson Text variables, `·` `−` `∈` `ℕ` `…`, `<sup>`/`<sub>`, real stacked fractions (inline-flex column + 1.5px hairline + parentheses), formulas on a surface card. Grep the HTML for `\` and `$` — 0 matches.
11. **Scripts & fonts**: font stack must cover the script — Cyrillic needs a Cyrillic face in the fallback (DM Sans/Crimson Text are Latin-only; add `'PT Serif'`/`Georgia`/`'Segoe UI'` for Cyrillic, `'Segoe UI'` covers Cyrillic on Windows); Czech diacritics need latin-ext (tokens.css includes it). Use real `<sup>`/`<sub>`, not Unicode sub/superscript characters.
12. **Self-containment**: one HTML file, inline `<style>`, no scripts, no CDN dependencies except the design system's `tokens.css` link (local) — images local to the vault.

## Verification gate (mandatory)

Run `design_check({ html_path })` after writing the HTML and again after every fix. It renders the file in the same headless browser as PDF export and reports:
- per-sheet overflow px + the text that runs off (or gets clipped), blank sheets, clipped or absolute footer, footer overlapping content;
- whether Crimson Text / DM Sans / DM Mono really loaded, heading/body weights, body line-height;
- heading border rules, hr under/too close to a heading, stacked rules;
- kicker above the title, header/footer repeating the title;
- table issues (numeric header not right-aligned, clipped cells);
- raw TeX/LaTeX source.

**Export only after `RESULT: PASS`.** After exporting, open the PDF in the pane, check the page count equals the sheet count, footer lands on every page, fonts are the real faces and nothing is clipped — a PDF that fails visual review is not done.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "Screen CSS is fine for print." | px/pt drift and clipped footers; use the page recipe and `design_check`. |
| "The fonts probably loaded." | 4 of 6 test PDFs silently fell back to Times/Segoe because no font link was included. verify. |
| "A tiny kicker/meta line looks designed." | It's clutter; title + deck is enough. Never above the H1. |
| "The footer is important, keep it on every page." | Only page indicator/section must survive; never absolute, never clipped, never duplicate title. |
| "More callout colors guide the eye." | One accent moment per page; one callout voice. |
| "The PDF is short, skip the cover." | A one-pager still needs a title block and clean margins. |
| "I'll fix page breaks after export." | Breaks are designed before export; blank/clipped pages fail QA. |

## Red flags

- Headings or table rows split across pages; orphan lines at page bottom.
- Content clipped by `overflow:hidden` (text, card borders, footer missing); blank trailing page; footer in `position:absolute`.
- White paper frame around a tinted page; fallback fonts (Times/Arial/Segoe) instead of the system faces.
- Raw LaTeX/TeX source or literal `$`; formulas wrapped into orphan symbol lines.
- A rule directly under a heading, heading `border-bottom`, two full-width rules stacked, or `hr` on a cover.
- Kicker/eyebrow row above the title; title repeated in header and footer; byline duplicated.
- Bold 600/700 serif headings; body weight > 400; `#9A9A97` text.
- Table: numeric header left while data right; vertical/bordered spreadsheet grid; cool `#E9E9EC` header fill; cells clipped.
- Accent on every box; blue used for non-interactive marks; red used for emphasis.

## Process

1. Read the design system + `design-foundations`; pick page size and grid; list the sections.
2. Outline content per sheet; put all content inside `.sheet-body` and the footer in `.sheet-footer`.
3. Build ONE self-contained HTML file with `@page { margin: 0 }`, the sheet flex recipe, the local `tokens.css` link and tokens as CSS variables.
4. Fill the content: title block (H1 + optional deck, no kicker) → sections → tables/callouts → footer.
5. Run `design_check({ html_path })`; fix every listed issue; re-run until `PASS` (sheets fit, fonts loaded, no rules under headings, no LaTeX, headers/footers clean).
6. Export with `export_document` (PDF); open the PDF and verify page count, footers, fonts and the last page bottom visually.
7. Tell the user what was delivered + one-line verification result.
