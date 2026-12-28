---
name: design-audit
description: Use when a visual deliverable is built and must be checked before delivery — red-flag pass, token compliance, contrast, real-size check, then fix and re-audit
bundle: design
source: bundled
version: 9
---

# Design Audit — Would a Senior Designer Ship This?

A critique with teeth. You inspect the **actual output** (the HTML, the generated PDF/PPTX content, the image spec), not your memory of building it, against `design-foundations`' 100 rules and the red-flag list, fix what fails, and re-audit. The verdict is pass/fail per category, never "looks good".

## When to Use

- Before delivering any visual output, and whenever the user asks to critique, polish or "make it better".
- When asked to review an existing page/document/poster for quality.
- Not for functional code review without visual output (use `code-review`).

## The Iron Law

**Audit the artifact, not the intention.** Read the written file and check real values (hex, px, fonts, radii, spacing) against `tokens.json`; fix every red flag you find; then re-audit the fixed file before saying it is done.

- **Never use `run_command` for document work** — no `copy`/`dir`/`findstr`/`powershell`/`node` checks: `design_check` re-reads the HTML fresh on every call (no caching — never copy the file to "force a fresh check"), fonts ship inside `design/<slug>/tokens.css` + `assets/fonts` (never search the disk for fonts), and `write_file`/`edit_file` update the file in place, `export_document` overwrites the target. Any shell call stalls the chat on an approval card and is unnecessary — use `search_files` for `$`/raw-TeX scans (`design_check` already scans for raw TeX).
## Rules

1. Load the design system (`read_design_system`); keep `tokens.json` open as the reference.
1b. **Font pass**: webfonts really loaded (Crimson Text / DM Sans / DM Mono for Flowr; system stacks for the other systems) — `design_check` reports it; fallback Times/Arial/Segoe means a missing stylesheet link.
2. **Token compliance pass**: list every raw color, font-family, font-size, radius and spacing value in the output. Each must exist in the system tokens or be justified in one line. Any unexplained value → fix.
3. **Red-flag pass**: walk the full red-flag list from `design-foundations` category by category (hierarchy, layout/whitespace, typography, color, surfaces/components, motion, content/data, process). Record hits.
4. **Craft pass**: squint test (one focal point?), 3-tier hierarchy, reading measure 60–75ch, alignment axis, spacing rhythm, concentric radii, contrast ≥ 4.5:1 for body (compute for muted text too).
5. **Real-size pass**: check at the delivery size (print pt/mm, 16:9 slide, 3:4 social, 360px and 1280px widths for web); thumbnail legibility for social.
6. **Run `design_check({ html_path })` for every HTML/PDF deliverable** (deterministic pre-export QA in the app's headless browser). It measures per-sheet overflow/clipped content, blank sheets, clipped/absolute footers, footer-over-content overlap, fonts actually loaded (Crimson Text / DM Sans / DM Mono vs fallback), heading bottom-rules, hr under/too close to a heading or stacked, kicker above the title, header/footer repeating the title, numeric table-header alignment, clipped table cells, raw TeX/LaTeX source, heading/body weights and body line-height. **Export only after `RESULT: PASS`.** Fix every item and re-run.
7. **PDF/document pass** (every PDF export): (a) page count equals the number of `.sheet` blocks, **no blank trailing page** (`break-before: page`, never `break-after` on the last sheet / no `min-height` overflow); (b) **zero TeX/LaTeX source** in the HTML and the PDF; (c) **dividers**: no `hr`/border under headings, no stacked full-width rules; (d) default look is Flowr dark mono unless the user asked otherwise (Crimson Text headings **400**, DM Sans body **400**/medium 500/strong 600, DM Mono 400/500, ground `#141413`, surface `#181817`, header fill `rgba(233,233,226,0.06)`, light variant `.fr-light` `#ebebeb`), no white frame, full-bleed ground, embedded fonts cover the language; (e) **headers/titles**: no kicker above the H1, running header only with useful section info on pages ≥2, no title duplicated in header+footer, footer in flow on every page; (f) table header align = data align; accent ≤ 1 moment/page; blue only links/actions.
8. Fix all hits, then **re-audit** the changed parts (and re-run `design_check`). Report categories with pass/fix counts and any remaining risk plainly.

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
- PDF shipped without `design_check` PASS, with a blank page/clipped footer/content, raw LaTeX source, rules under headings, fallback fonts, a kicker above the title or duplicated header/footer, or the wrong look when the user didn't ask for it.
- Deliverable reported as done without opening it in the pane.

## Process

1. Read the artifact and the system's `tokens.json` + `DESIGN.md`.
2. Token compliance pass — list every raw value, map or fix.
3. Red-flag pass — walk all categories, collect hits.
4. Craft + contrast + real-size checks.
5. Fix, re-audit the changed areas, open the result, then report verdict per category.
