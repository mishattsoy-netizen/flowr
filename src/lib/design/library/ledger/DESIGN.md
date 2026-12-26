---
name: Ledger
description: Serious wealth/banking look — deep navy ground, ivory ink, restrained gold accent, precise blue action, tabular numerals, disciplined 10/14px radii — in the spirit of premium fintech.
tags: [dark, navy, banking, wealth, gold, serious, tabular]
source: bundled
version: 1
---

# Ledger — Dark system

## Identity
Serious, precise, wealth-oriented. Deep navy field, ivory text, a restrained antique-gold accent used once or twice, a single clear blue for actions/links, and rigorous tabular numerals. Thin navy-blue borders, 10–14px radii, no gradients, no glow. Every number lines up; every section reads like a term sheet.

## When to use
Pick this system when the user asks for this look or when a deliverable fits its character (dark, navy, banking, wealth, gold, serious, tabular). Not the default — `flowr` stays default unless the user picks another. Pair with `design-foundations` and the medium skill (`design-document` for PDFs).

## Palette roles
- **ground** `#0A111F` — deep navy canvas
- **surface** `#101B2E` — panels, cards, table body
- **elevated** `#16243C` — headers, hover, inset
- **border** `#233350` — card borders, rules
- **border-muted** `#1B2A44` — inner row lines
- **ink** `#F2EFE6` — ivory primary text
- **muted** `#9AA7BC` — secondary text
- **gold** `#C8A96A` — single luxury accent: key figures, one rule, one label — never body text
- **blue** `#3C7BFF` — links, primary actions, focus
- **green** `#3DD68C` — positive delta
- **amber** `#E0A94A` — warning
- **red** `#F26D6D` — negative/danger only

## Typography
- Display/headings: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Helvetica, Arial, sans-serif — H1 32px/1.14, H2 20px/1.3, H3 16px/1.38, weight **600**, tracking -0.012em headings; labels 0.08em
- Body: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Helvetica, Arial, sans-serif — 15px/1.55, weight **400**, strong **600**; small 12.5px/1.45; label 11px/1.2 uppercase
- Code: 'SF Mono', ui-monospace, Menlo, Consolas, monospace
- Scale: 11 · 12 · 12.5 · 13 · 14 · 15 · 16 · 18 · 20 · 24 · 32 — no off-scale sizes.

## Layout & spacing
A4 single column, 18mm margins, measure ≤ 78ch. Section gap 24px; paragraph 9px; dense, disciplined. Cards surface #101B2E, 1px #233350 border, radius 12px, padding 12px 16px — no shadow. Key figure strips: thin gold top rule 2px, big numeral 34px tabular, 11px muted uppercase label beneath. Cover: small gold rule (only accent) above title? NO — title first, gold rule under title block is the one accent.
- Spacing steps: 4, 6, 8, 9, 12, 14, 16, 18, 22, 24, 28
- Radii: {"control": 8, "card": 12, "panel": 10, "chip": 6}

## Components
- Primary button: #3C7BFF fill, #0A111F text, radius 8px, weight 600, height 34px.
- Secondary: transparent fill, 1px #3C7BFF border, #F2EFE6 text, radius 8px.
- Links: #3C7BFF, underline 1px offset 2px.
- Table: #16243C header band, header 11px uppercase muted (tracking .08em), rows 1px #1B2A44 hairlines, padding 9px 12px, numbers right tabular-nums, positive green, negative red; wrapper 1px #233350 radius 10px.
- Callout: #101B2E, 1px #233350 border, radius 10px; optional 2px gold top rule for a key insight.
- Delta: ▲/▼ + green/red + value and unit; never color alone.
- Code: mono #16243C fill, radius 6px, #F2EFE6 text.
- Focus: 2px #3C7BFF ring.
- Charts: single gold or blue series on navy, muted gridlines #1B2A44.

## Headers, titles, footers
Same discipline as every system: **no kicker/eyebrow above the H1**, no title repeated in header and footer, running header only on pages ≥ 2 when it splits parts (section name left, section number/topic right) or omitted entirely. Footer in normal flow (`.sheet-footer`), right-aligned `Page n / N` (or `Strana n / N`), 11px muted; one-pagers may omit it. Title + optional deck is enough on a cover.

## Do / Don't
- Do stick to this palette and type scale exactly; every value comes from `tokens.json`.
- Do load fonts correctly (system stacks render native; don't swap in serif/display fonts from other systems).
- Do keep one accent moment per page (see rules below) and use the action color only for links/buttons/focus.
- No bright multi-color accents; gold is a single accent, blue is for action/links, red/green for numbers only.
- No light backgrounds or pastel fills; dark navy only. No pure black.
- No serif headings and no bold 700.
- No gradient fills or neon glows; flat navy + hairline borders.
- Do typeset math as HTML/CSS (never TeX/LaTeX source), keep sections separated by space (a single `hr` max between sections, never under a heading), and use this system's table recipe.

## Voice
Assured, precise, discreet. Numbers with units and signs. No hype, no exclamation marks, no emoji. Labels are nouns ("Net position", "Runway").
