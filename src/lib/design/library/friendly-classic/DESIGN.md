---
name: Friendly Classic
description: Bright, friendly, readable classic web look — light blue-grey surfaces, product blue accents, sans headings, 8/12px radii, very high legibility — in the spirit of Chrome/Google product design.
tags: [classic, friendly, readable, blue, sans]
source: bundled
version: 1
---

# Friendly Classic — Classic system

## Identity
Friendly, familiar, ultra-readable. Bright white cards on a soft blue-grey field, product blue for links and primary actions, gray ink, calm 8px grid. It should feel effortless for any reader — plain headings, plenty of line height, no cleverness. Less stark than Slate: soft surfaces, rounded 12px cards, clear section headers.

## When to use
Pick this system when the user asks for this look or when a deliverable fits its character (classic, friendly, readable, blue, sans). Not the default — `flowr` stays default unless the user picks another. Pair with `design-foundations` and the medium skill (`design-document` for PDFs).

## Palette roles
- **ground** `#F8F9FA` — page field
- **surface** `#FFFFFF` — cards and tables
- **sunken** `#F1F3F4` — code fills, header bands, inset rows
- **ink** `#202124` — primary text
- **muted** `#5F6368` — secondary text
- **hairline** `#DADCE0` — rules, borders
- **blue** `#1A73E8` — links, primary action, focus
- **blue-soft** `#E8F0FE` — selected rows, callout fills
- **success** `#188038` — positive status
- **warn** `#F9AB00` — warning status (use text-safe #B06000 for text)
- **danger** `#D93025` — danger only

## Typography
- Display/headings: 'Google Sans', Roboto, -apple-system, 'Segoe UI', Arial, sans-serif — H1 32px/1.18, H2 22px/1.28, H3 17px/1.35, weight **500**, tracking 0 (no negative tracking on sans)
- Body: Roboto, -apple-system, 'Segoe UI', Arial, sans-serif — 16px/1.6, weight **400**, strong **500**; small 13px/1.45; label 12px/1.25
- Code: 'Roboto Mono', ui-monospace, Consolas, 'Courier New', monospace
- Scale: 12 · 13 · 14 · 16 · 17 · 20 · 22 · 26 · 32 — no off-scale sizes.

## Layout & spacing
A4 single column, 18mm margins, measure ≤ 75ch. 8px spacing grid (8 · 12 · 16 · 24 · 32 · 40). Rounded 12px cards on #FFFFFF with 1px #DADCE0 border (no shadow in print); blue left-accent 3px only for a single key callout per page. Headings left aligned with clear 24px space above, 8px below. No kicker above the title.
- Spacing steps: 8, 12, 16, 24, 32, 40
- Radii: {"control": 8, "card": 12, "callout": 12, "chip": 4}

## Components
- Primary button: #1A73E8 fill, white text, radius 8px, height 36px, weight 500.
- Secondary: white fill, 1px #DADCE0 border, #1A73E8 text, radius 8px.
- Text link: #1A73E8, underline on hover only (print: always underline).
- Table: #F1F3F4 header band, 1px #DADCE0 bottom border only, rows 1px #DADCE0 hairlines, 14px, padding 10px 14px; numbers right.
- Callout: #E8F0FE fill, radius 12px, no border, ink thumb icon/label; one per page.
- Stat: 36px weight 500 numeral, 13px #5F6368 label.
- Code inline: #F1F3F4 fill, radius 4px; blocks white with 1px #DADCE0 border radius 8px.
- Checkbox: 18px, 2px #5F6368 border, radius 4px; checked #1A73E8 fill.
- Focus: 2px #1A73E8 ring 2px offset.

## Headers, titles, footers
Same discipline as every system: **no kicker/eyebrow above the H1**, no title repeated in header and footer, running header only on pages ≥ 2 when it splits parts (section name left, section number/topic right) or omitted entirely. Footer in normal flow (`.sheet-footer`), right-aligned `Page n / N` (or `Strana n / N`), 11px muted; one-pagers may omit it. Title + optional deck is enough on a cover.

## Do / Don't
- Do stick to this palette and type scale exactly; every value comes from `tokens.json`.
- Do load fonts correctly (system stacks render native; don't swap in serif/display fonts from other systems).
- Do keep one accent moment per page (see rules below) and use the action color only for links/buttons/focus.
- No all-caps headings or kickers above the title.
- No heavy bold (500 max for headings/strong — 600 only for emphasis in data).
- No pure black text (#202124) and no pure white page backgrounds — cards are white, page is #F8F9FA.
- No dark navy or neon; keep the blue link tone.
- Do typeset math as HTML/CSS (never TeX/LaTeX source), keep sections separated by space (a single `hr` max between sections, never under a heading), and use this system's table recipe.

## Voice
Helpful, plain, friendly. Short paragraphs, active verbs. Sentence-case headings. Explain jargon once.
