---
name: design-document
description: Use when designing a printable document, report, one-pager, proposal, study plan or booklet (PDF craft) — page grid, margins, running headers, cover, reading typography, tables, callouts
bundle: design
source: bundled
version: 2
---

# Design Document — Print / PDF Craft

Print has different physics: fixed pages, pt/mm, no hover, black-and-white printing possible. Build the page with tokens (HTML/CSS for `document-pdf` mechanics) and export via `export_document`. Pair with `design-foundations` and `document-pdf`.

## When to Use

- Reports, one-pagers, proposals, resumes, study plans, guides, booklets, whitepapers delivered as PDF.
- Also print-friendly HTML handouts.
- Not for editable Word files (`document-office`) or slide decks (`design-slides`).

## Default look: export of a Flowr note (system `flowr`)

Unless the user picks another system, documents/PDFs use **`design/flowr` — the note editor's own look**, and every number below is the editor's real value (full CSS in the system's `tokens.css` / `DESIGN.md`):

- Ground `#141413`, text `#E9E9E2` (warm bone, never `#FFF`); muted `#9B9A93`; rules `#2E2D2B` (outer/`hr`), `#2A2927` (cell dividers); brand `#CC3925`, links/checks `#4DA3FF`.
- Body **DM Sans 16px / 1.65**, letter-spacing `-0.005em`; paragraphs `margin-bottom: 11px`.
- Headings **Libertinus Serif, weight 500**, margin-bottom `6px`: H1 `28px/1.22`, H2 `22px/1.28`, H3 `18px/1.35`.
- Lists `margin: 6px 0 12px`, padding-left `22px`, item gap `4px`; blockquote `margin 14px`, `padding-left 14px`, `2px` left rule `#3A3936`, color `#9B9A93`; `hr` margin `24px`.
- Inline code DM Mono `0.88em`, bg `#222120`, radius `5px`, padding `1px 5px`; code block bg `#1B1A19`, border `#222120`, radius `12px`, padding `13px 16px`, `13px/1.6`.
- Tables: wrapper `margin: 18px 0 22px`, `1px solid #2E2D2B`, radius `0`, overflow-x auto; table `fixed` layout, `14px/1.55`; cells `padding: 9px 12px`, `border-right/bottom: 1px solid #2A2927`, last column/row no border; `th` bg `#1B1A19`, weight `600`, color `#C9C9C1`; numerals right-aligned tabular.

Do not use `editorial` for defaults; documents must look like they were exported straight from a Flowr note (same fonts, tables and gaps).

## The Iron Law

**Design the page grid first: margins, columns, baseline and running furniture — then content fits the grid.** No element floats off-grid; no page breaks through a heading, table row or callout.

## Rules

1. Page system via `@page` (A4/Letter), inner padding ≥ 18mm (0.7in); content column 60–75ch or 2-column with a wider margin column. **Full-bleed frame**: `@page { margin: 0 }`; paint the ground on `html, body` (`print-color-adjust: exact`) and give each `.sheet` `width: 210mm; min-height: 297mm; padding: 18mm; box-sizing: border-box; background: var(--ground); break-after: page` — the sheet must reach every paper edge, with padding only inside; never leave a white browser margin frame around a tinted block or set the background only on an inner div.
2. Running furniture: running header (document title · section) and footer (page number / total) in muted small caps; cover page carries no footer.
3. Cover: section label → display title → one-sentence deck → rule → date/author muted; one bold move allowed (oversized numeral or full-bleed band).
4. Reading typography: body 10–11pt with 1.45–1.6 line-height (serif or sans from tokens); headings in the display face; clear 3-level heading hierarchy on the scale.
5. Tables: header rule, right-aligned numerals, no vertical lines, avoid breaking rows across pages (`break-inside: avoid`).
6. Callouts: accent-soft wash + accent left border, label + short body; at most 2 per page.
7. Lists and steps: hanging indents, numbered processes with tight leading; no nested bullets deeper than 2.
8. Page breaks: `.page { break-after: page }`, keep headings with next block (`break-after: avoid`), no orphan headings at page bottoms.
9. Print safety: contrast works in grayscale; links show URL text or are described; images ≥ 150dpi equivalent, captioned.
10. Tone: one idea per section; summary/abstract at the top; closing "next steps" block on the last page.
11. Math: never print TeX/LaTeX source (`$...$`, `\frac`, `\cdot`, `\sum`). Typeset formulas as real HTML/CSS — italic serif variables, `·` `−` `…` operators, true stacked fractions (flex column with a hairline rule between numerator and denominator), stacked sum/product if needed; for heavy math inline a local math renderer (KaTeX CSS/fonts, no scripts) and verify glyphs. Every formula must read like the note editor: serif, centered on a surface card, same radius/padding as code blocks.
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
- Raw LaTeX/TeX source visible in the PDF (`$n$`, `\frac{n!}{k!}`, `\cdot`) — formulas must be typeset.
- Content clipped by `overflow: hidden` or a sheet running onto an extra blank page (fit not measured).

## Process

1. Read the design system + `design-foundations`; choose page size and grid.
2. Outline the document (sections, hierarchy, where the bold move goes).
3. Build ONE self-contained HTML file with `@page { margin: 0 }`, full-bleed `.sheet` frames (ground on html/body + sheet padding inside), page classes and tokens as CSS variables.
4. Fill content: cover → body sections → tables/callouts → closing block.
5. **Fit check** before export: measure every `.sheet` (height === printable height, `scrollHeight <= clientHeight`), trim/tighten content or move a block to the next sheet so nothing is clipped and the page count is exactly what was asked (2 pages means 2, not 3 with an empty tail).
6. Export with `export_document` (PDF); open the PDF in the pane and check 3 pages for breaks/contrast; verify embedded fonts cover the language and no formula shows source code.
6. Run `design-audit`; fix; re-export.
