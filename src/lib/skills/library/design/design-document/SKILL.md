---
name: design-document
description: Use when designing a printable document, report, one-pager, proposal, study plan or booklet (PDF craft) — page grid, margins, running headers, cover, reading typography, tables, callouts
bundle: design
source: bundled
version: 1
---

# Design Document — Print / PDF Craft

Print has different physics: fixed pages, pt/mm, no hover, black-and-white printing possible. Build the page with tokens (HTML/CSS for `document-pdf` mechanics) and export via `export_document`. Pair with `design-foundations` and `document-pdf`.

## When to Use

- Reports, one-pagers, proposals, resumes, study plans, guides, booklets, whitepapers delivered as PDF.
- Also print-friendly HTML handouts.
- Not for editable Word files (`document-office`) or slide decks (`design-slides`).

## The Iron Law

**Design the page grid first: margins, columns, baseline and running furniture — then content fits the grid.** No element floats off-grid; no page breaks through a heading, table row or callout.

## Rules

1. Page system via `@page` (A4/Letter), margins ≥ 18mm (0.7in); content column 60–75ch or 2-column with a wider margin column.
2. Running furniture: running header (document title · section) and footer (page number / total) in muted small caps; cover page carries no footer.
3. Cover: section label → display title → one-sentence deck → rule → date/author muted; one bold move allowed (oversized numeral or full-bleed band).
4. Reading typography: body 10–11pt with 1.45–1.6 line-height (serif or sans from tokens); headings in the display face; clear 3-level heading hierarchy on the scale.
5. Tables: header rule, right-aligned numerals, no vertical lines, avoid breaking rows across pages (`break-inside: avoid`).
6. Callouts: accent-soft wash + accent left border, label + short body; at most 2 per page.
7. Lists and steps: hanging indents, numbered processes with tight leading; no nested bullets deeper than 2.
8. Page breaks: `.page { break-after: page }`, keep headings with next block (`break-after: avoid`), no orphan headings at page bottoms.
9. Print safety: contrast works in grayscale; links show URL text or are described; images ≥ 150dpi equivalent, captioned.
10. Tone: one idea per section; summary/abstract at the top; closing "next steps" block on the last page.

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

## Process

1. Read the design system + `design-foundations`; choose page size and grid.
2. Outline the document (sections, hierarchy, where the bold move goes).
3. Build ONE self-contained HTML file with `@page`, page classes and tokens as CSS variables.
4. Fill content: cover → body sections → tables/callouts → closing block.
5. Export with `export_document` (PDF); open the PDF in the pane and check 3 pages for breaks/contrast.
6. Run `design-audit`; fix; re-export.
