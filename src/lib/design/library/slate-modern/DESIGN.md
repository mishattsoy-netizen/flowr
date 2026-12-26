---
name: Slate Modern
description: High-contrast modern AI-product look — near-white canvas, ink black type, sans headings, pill controls, 20px cards — in the spirit of contemporary AI chat interfaces.
tags: [modern, sans, minimal, high-contrast, pills]
source: bundled
version: 1
---

# Slate Modern — Modern system

## Identity
The modern AI-product look: almost-white canvas, near-black ink, big quiet type, black pill buttons, generous corner radii and almost no color. One blue lettermark accent at most. Confidence comes from scale and contrast, not decoration. Grid is airy but type is tight.

## When to use
Pick this system when the user asks for this look or when a deliverable fits its character (modern, sans, minimal, high-contrast, pills). Not the default — `flowr` stays default unless the user picks another. Pair with `design-foundations` and the medium skill (`design-document` for PDFs).

## Palette roles
- **ground** `#FAFAFA` — page canvas (never pure #FFF)
- **surface** `#FFFFFF` — cards, menus — crisp white allowed on #FAFAFA only
- **sunken** `#F2F2F2` — input fields, code fills, table header band
- **ink** `#0D0D0D` — primary text
- **muted** `#6B6B6B` — secondary text, captions (min for text)
- **hairline** `#E5E5E5` — rules, card borders, table hairlines
- **hairline-strong** `#D4D4D4` — strong dividers, table header bottom
- **accent** `#2563EB` — links only; primary buttons are ink black
- **success** `#16A34A` — positive delta / status only
- **warn** `#D97706` — warning status
- **danger** `#DC2626` — danger only

## Typography
- Display/headings: 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif — H1 36px/1.1, H2 24px/1.22, H3 18px/1.35, weight **600**, tracking -0.02em (headings), -0.01em (body)
- Body: 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif — 16px/1.55, weight **400**, strong **600**; small 13px/1.45; label 11px/1.2
- Code: 'SFMono-Regular', ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace
- Scale: 12 · 13 · 14 · 16 · 18 · 20 · 24 · 28 · 36 · 48 — no off-scale sizes.

## Layout & spacing
A4 single column, padding 18mm, measure ≤ 70ch, 12-col mental grid. Section gap 28px, paragraph gap 10px. Cards padding 16px 18px, radius 20px, 1px hairline border, no shadow. Pills: border-radius 999px, height 36px (UI) / 30px (document chips), padding 0 14px. Inputs: sunken fill, radius 12px, no border until focus.
- Spacing steps: 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32
- Radii: {"pill": "999px", "input": 12, "card": 20, "callout": 16, "code": 16, "chip": 6}

## Components
- Primary button: ink #0D0D0D fill, white text, radius 999px, weight 500.
- Secondary button: white fill, 1px hairline border, ink text, radius 999px.
- Table: header band #F2F2F2 (radius 12px top corners or full rounded wrapper 16px), 13px header weight 500 uppercase? NO — sentence case #6B6B6B; rows 1px #E5E5E5 hairlines; numeric right; padding 10px 14px.
- Callout: #F2F2F2 fill, radius 16px, no left bar; small ink label above body.
- Stat: 40px weight 600 tabular numeral, 12px muted sentence-case label.
- Code: inline on #F2F2F2 radius 6px; blocks #FAFAFA border #E5E5E5 radius 16px.
- Links: accent blue underlined 1px offset 3px.
- Focus: 2px #2563EB ring, 2px offset.

## Headers, titles, footers
Same discipline as every system: **no kicker/eyebrow above the H1**, no title repeated in header and footer, running header only on pages ≥ 2 when it splits parts (section name left, section number/topic right) or omitted entirely. Footer in normal flow (`.sheet-footer`), right-aligned `Page n / N` (or `Strana n / N`), 11px muted; one-pagers may omit it. Title + optional deck is enough on a cover.

## Do / Don't
- Do stick to this palette and type scale exactly; every value comes from `tokens.json`.
- Do load fonts correctly (system stacks render native; don't swap in serif/display fonts from other systems).
- Do keep one accent moment per page (see rules below) and use the action color only for links/buttons/focus.
- No gradients, no glow, no glass, no colored surfaces.
- No serif headings — the character is all sans.
- No borders + shadows together; one or the other.
- Never pure #000 text; use #0D0D0D. Accent blue only for links, never fills or headings.
- Do typeset math as HTML/CSS (never TeX/LaTeX source), keep sections separated by space (a single `hr` max between sections, never under a heading), and use this system's table recipe.

## Voice
Confident, concise, product-focused. Short sentences. No exclamation marks, no marketing adjectives. Labels sentence case.
