---
name: design-audit
description: Use when a visual deliverable is built and must be checked before delivery — red-flag pass, token compliance, contrast, real-size check, then fix and re-audit
bundle: design
source: bundled
version: 3
---

# Design Audit — Would a Senior Designer Ship This?

A critique with teeth. You inspect the **actual output** (the HTML, the generated PDF/PPTX content, the image spec), not your memory of building it, against `design-foundations`' 100 rules and the red-flag list, fix what fails, and re-audit. The verdict is pass/fail per category, never "looks good".

## When to Use

- Before delivering any visual output, and whenever the user asks to critique, polish or "make it better".
- When asked to review an existing page/document/poster for quality.
- Not for functional code review without visual output (use `code-review`).

## The Iron Law

**Audit the artifact, not the intention.** Read the written file and check real values (hex, px, fonts, radii, spacing) against `tokens.json`; fix every red flag you find; then re-audit the fixed file before saying it is done.

## Rules

1. Load the design system (`read_design_system`); keep `tokens.json` open as the reference.
2. **Token compliance pass**: list every raw color, font-family, font-size, radius and spacing value in the output. Each must exist in the system tokens or be justified in one line. Any unexplained value → fix.
3. **Red-flag pass**: walk the full red-flag list from `design-foundations` category by category (hierarchy, layout/whitespace, typography, color, surfaces/components, motion, content/data, process). Record hits.
4. **Craft pass**: squint test (one focal point?), 3-tier hierarchy, reading measure 60–75ch, alignment axis, spacing rhythm, concentric radii, contrast ≥ 4.5:1 for body (compute for muted text too).
5. **Real-size pass**: check at the delivery size (print pt/mm, 16:9 slide, 3:4 social, 360px and 1280px widths for web); thumbnail legibility for social.
6. **PDF/document pass** (every PDF export): (a) page count equals the number of `.sheet` blocks, **no blank trailing page** (`break-before: page`, never `break-after` on the last sheet / no `min-height` overflow); (b) **zero TeX/LaTeX source** in the HTML and the PDF — search the source for `\` and `$` (`\frac`, `\cdot`, `\in`, `\mathbb`, `$...$`) and confirm 0 matches; (c) **dividers**: no `hr` / border under headings — rules separate sections only; (d) default look is Flowr light mono unless the user asked otherwise (Crimson headings 600, DM Sans body 500/strong 700, DM Mono code 500, paper `#F2F2F0`), no white frame, full-bleed ground, embedded fonts cover the language.
7. Fix all hits, then **re-audit** the changed parts. Report categories with pass/fix counts and any remaining risk plainly.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "It renders, so it's fine." | Rendering is step zero; the audit is about decisions. |
| "Tokens are close enough." | "Close" values are drift; replace with the token or update the system. |
| "I'll fix the contrast later." | Contrast is a rule, not a nice-to-have; fix now. |
| "The model sees the page." | You must read the file and measure values; do not trust impressions. |
| "Audit passed on first look." | Re-audit after fixes and check every category explicitly. |

## Red flags

- Audit performed without reading the output file.
- No design system loaded — nothing to compare against.
- Every category marked "good" with no concrete checks listed.
- Red flags found but left unfixed ("minor").
- No real-size check for print/social/slide outputs.
- PDF shipped with a blank page, raw LaTeX source, rules under headings, or the dark/wrong look when the user didn't ask for it.
- Deliverable reported as done without opening it in the pane.

## Process

1. Read the artifact and the system's `tokens.json` + `DESIGN.md`.
2. Token compliance pass — list every raw value, map or fix.
3. Red-flag pass — walk all categories, collect hits.
4. Craft + contrast + real-size checks.
5. Fix, re-audit the changed areas, open the result, then report verdict per category.
