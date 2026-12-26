---
name: design-document
description: Use when designing a printable document, report, one-pager, proposal, study plan or booklet (PDF craft) — page grid, margins, running headers, cover, reading typography, tables, callouts
bundle: design
source: bundled
version: 3
---

# Design Document — Print / PDF Craft

Print has different physics: fixed pages, pt/mm, no hover, black-and-white printing possible. Build the page with tokens (HTML/CSS for `document-pdf` mechanics) and export via `export_document`. Pair with `design-foundations` and `document-pdf`.

## When to Use

- Reports, one-pagers, proposals, resumes, study plans, guides, booklets, whitepapers delivered as PDF.
- Also print-friendly HTML handouts.
- Not for editable Word files (`document-office`) or slide decks (`design-slides`).

## Default look: Flowr light mono (system `flowr`)

Unless the user asks for something else (dark, another design system, a brand), documents/PDFs use **`design/flowr` — light mono**:

- Paper `#F2F2F0`, ink `#242423`, cards `#F7F7F5`, table header fill `#E9E9EC`, rules `rgba(0,0,0,0.12)`/`0.10`, accent `#E85A1F`, links `#2A78D6`; never pure `#FFF`/`#000`, no colored surfaces.
- **Headings: Crimson** (`'Crimson Pro', 'Crimson Text', Georgia, serif`) weight **600**: H1 `30px/1.18`, H2 `21px/1.26`, H3 `17px/1.34`, margin-bottom `6px`.
- **Body: DM Sans** weight **500** (light paper reads thinner — one weight heavier than dark), `16px/1.65`, letter-spacing `-0.01em`, strong `700`, paragraph gap `11px`.
- **Code: DM Mono** weight 500 — inline `0.86em` on 6% fill radius 5; block `13px/1.6`, surface fill, radius 12, padding `13px 16px`.
- Tables `14px/1.55`: wrapper `margin 18px 0 22px`, `1px solid rgba(0,0,0,0.12)` outer, radius 0, cells `padding 8px 12px`, cell rules `rgba(0,0,0,0.10)`, `th` fill `#E9E9EC` weight 600 `#3A3A38`, numerals right tabular.
- Lists `6px 0 12px` margin, `22px` padding, `4px` gap; blockquote `2px rgba(0,0,0,0.15)` rule `#5A5A58`; `hr` `28px` margin.

## The Iron Law

**Design the page grid first: margins, columns, baseline and running furniture — then content fits the grid.** No element floats off-grid; no page breaks through a heading, table row or callout.

## Rules

1. Page system via `@page { size: A4; margin: 0 }`; inner padding ≥ 18mm; content column 60–75ch or 2-column with a wider margin column. **Full-bleed frame**: paint ground on `html, body` with `print-color-adjust: exact`; every sheet is `.sheet { width: 210mm; height: 297mm; padding: 18mm; box-sizing: border-box; background: var(--ground); overflow: hidden }`; page breaks via **`.sheet + .sheet { break-before: page }`** — never `break-after: page` on the last sheet and never `min-height` sheets (both cause an empty trailing page).
2. Running furniture: running header (document title · section) and footer (page number / total) in muted small caps; cover page carries no footer.
3. Cover: section label → display title → one-sentence deck → rule → date/author muted; one bold move allowed (oversized numeral or full-bleed band). **Dividers separate sections, never a heading from its text**: no `hr` between an H2/H3 and its first paragraph, no heading `border-bottom`, no rule under every heading — use space (`h2 { margin: 24px 0 7px }`); place one `hr` only between sections (after a section's content) and optionally once under the cover title block.
4. Reading typography: body 10–11pt with 1.45–1.6 line-height (serif or sans from tokens); headings in the display face; clear 3-level heading hierarchy on the scale.
5. Tables: header rule, right-aligned numerals, no vertical lines, avoid breaking rows across pages (`break-inside: avoid`).
6. Callouts: accent-soft wash + accent left border, label + short body; at most 2 per page.
7. Lists and steps: hanging indents, numbered processes with tight leading; no nested bullets deeper than 2.
8. Page breaks: `.sheet + .sheet { break-before: page }` (never `break-after: page` on the last sheet — blank trailing page), keep headings with next block (`break-after: avoid` inside content), no orphan headings at page bottoms.
9. Print safety: contrast works in grayscale; links show URL text or are described; images ≥ 150dpi equivalent, captioned.
10. Tone: one idea per section; summary/abstract at the top; closing "next steps" block on the last page.
11. Math: **never leave TeX/LaTeX source in the HTML or PDF** — no `$…$`, `\frac{}{}`, `\cdot`, `\in`, `\mathbb{}`, `\implies`, raw `^`/`_` exponents, and never inside `<span class="math">` or `<code>` either (that is how the previous PDFs failed). Typeset every formula: italic Crimson variables, `·` `−` `∈` `ℕ` `…` unicode operators, `<sup>`/`<sub>` for powers/indices, real stacked fractions (inline-flex column + 1.5px hairline rule + parentheses), formulas on a surface card (`#F7F7F5`, border `rgba(0,0,0,0.12)`, radius 12, padding `12px 18px`, Crimson 21px centered). Before export search the HTML for `\` and `$` — zero matches allowed.
12. Scripts & fonts: every font in the stack must cover the text's script — Cyrillic (Russian/Ukrainian) needs a Cyrillic face in the fallback chain (DM Sans/Libertinus are Latin-only; add `"PT Serif"`/`Georgia`/`"Segoe UI"` fallbacks), Czech diacritics need the Latin-extended face; verify in the exported PDF that nothing renders as boxes. Use real `<sub>`/`<sup>` in HTML, not Unicode subscript/superscript glyphs that fallback fonts may lack.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "Screen CSS is fine for print." | px/pt drift, breaks cut tables and headings; use page rules. |
| "More callout colors will guide the eye." | One callout voice; 2 per page max. |
| "The PDF is short, skip the cover." | A one-pager still needs a title block and clean top margin. |
| "I'll fix page breaks after export." | Breaks are designed with CSS before export. |

## Red flags

- Headings or table rows split across pages; orphan lines at page bottom.
- Body text < 10pt or line-height < 1.4; lines > 75 characters full-width.
- Vertical table lines / zebra + borders at once.
- Every paragraph boxed as a callout; accent colors used decoratively.
- No page numbers or running header; content touching page edges.
- White paper frame showing around a tinted/ground page (browser default page margin or background set only on an inner div) — the page ground must bleed to every edge.
- Missing glyphs/boxes for Cyrillic or Czech diacritics in the exported PDF.
- Raw LaTeX/TeX source visible in the PDF (`$n$`, `\frac{n!}{k!}`, `\cdot`, `\in`, `x^2` inside `.math`) — formulas must be typeset.
- A rule directly under a heading separating it from its paragraph, or a border-bottom on every heading — dividers separate sections only.
- A blank trailing page (from `break-after: page` on the last sheet, `min-height: 297mm` overflow, or content pushing past the sheet).
- Content clipped by `overflow: hidden` or a sheet running onto an extra blank page (fit not measured).

## Process

1. Read the design system + `design-foundations`; choose page size and grid.
2. Outline the document (sections, hierarchy, where the bold move goes).
3. Build ONE self-contained HTML file with `@page { margin: 0 }`, full-bleed `.sheet` frames (ground on html/body + sheet padding inside), page classes and tokens as CSS variables.
4. Fill content: cover → body sections → tables/callouts → closing block.
5. **Fit check** before export: measure every `.sheet` (height === printable height, `scrollHeight <= clientHeight`), ensure `.sheet + .sheet { break-before: page }` and no `break-after` on the last sheet, count sheets === promised page count, and verify the exported PDF has exactly that many pages with no blank trailing page.
6. Export with `export_document` (PDF); open the PDF in the pane and check 3 pages for breaks/contrast; verify embedded fonts cover the language and no formula shows source code.
6. Run `design-audit`; fix; re-export.
