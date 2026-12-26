---
name: Liquid Premium
description: "Premium minimal Apple-like look — #F5F5F7 field, frosted white panels, ink #1D1D1F, SF-style sans, big 18-22px radii, restrained #0071E3 blue and one spacious layout."
tags: [premium, minimal, apple, glass, sans]
source: bundled
version: 2
---

# Liquid Premium — Premium system

## Identity
Premium minimal: soft #F5F5F7 field, frosted near-white panels with a hairline inner edge, ink #1D1D1F, very restrained color, SF-style type with tight tracking, pill buttons and generous radius. Depth comes from layered translucent whites and one subtle shadow — never from borders everywhere. Mostly whitespace, big titles, small quiet captions.

## When to use
Pick this system when the user asks for this look or when a deliverable fits its character (premium, minimal, apple, glass, sans). Not the default — `flowr` stays default unless the user picks another. Pair with `design-foundations` and the medium skill (`design-document` for PDFs).

## Palette roles
- **ground** `#F5F5F7` — page field
- **surface** `rgba(255,255,255,0.86)` — frosted panels/cards (on #F5F5F7)
- **surface-solid** `#FFFFFF` — table/card solid fallback
- **sunken** `rgba(0,0,0,0.04)` — code, insets
- **ink** `#1D1D1F` — primary text
- **muted** `#6E6E73` — secondary text
- **hairline** `rgba(0,0,0,0.10)` — edges and rules
- **blue** `#0071E3` — links, primary action, focus
- **blue-soft** `rgba(0,113,227,0.08)` — selected fill
- **green** `#248A3D` — positive
- **orange** `#C93400` — warning text-safe
- **red** `#D70015` — danger only

## Typography
- Display/headings: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', Helvetica, 'Segoe UI', Arial, sans-serif — H1 38px/1.08, H2 24px/1.2, H3 18px/1.3, weight **600**, tracking -0.022em headings, -0.01em body
- Body: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Helvetica, 'Segoe UI', Arial, sans-serif — 16px/1.5, weight **400**, strong **600**; small 13px/1.4; label 12px/1.2
- Code: 'SF Mono', ui-monospace, Menlo, Consolas, monospace
- Scale: 12 · 13 · 14 · 16 · 18 · 20 · 24 · 28 · 34 · 38 · 48 — no off-scale sizes.

## Layout & spacing
A4 single column, 20mm side margins (premium air), measure ≤ 68ch. Section gap 32px, paragraph 11px. Cards: frosted `linear-gradient(180deg, rgba(255,255,255,0.92), rgba(255,255,255,0.74))`, radius 20px, 1px solid rgba(255,255,255,0.7) inner edge + 0.5px rgba(0,0,0,0.06) outer, shadow `0 1px 2px rgba(0,0,0,0.04)`. Title block: big H1 + one-line deck only, no kicker.
- Spacing steps: 4, 6, 8, 11, 12, 14, 16, 18, 22, 24, 28, 32
- Radii: {"pill": "999px", "card": 20, "panel": 16, "chip": 6}

## Components
- Primary button: #0071E3 fill (ink black alt), white text, radius 999px, height 36px, weight 500.
- Secondary: frosted white fill, hairline border, ink text, pill.
- Table: frosted wrapper radius 16px, no header band — header row sits on the panel with 1px hairline bottom, hairlines rgba(0,0,0,0.08), padding 11px 14px, numbers right.
- Callout: frosted panel radius 16px, no left bar; optional small #0071E3 label.
- Stat: 44px weight 600 tabular numeral, 13px muted label.
- Code inline: rgba(0,0,0,0.05) fill radius 6px; blocks frosted radius 16px.
- Focus ring: 3px rgba(0,113,227,0.35).
- Images/photos: full-bleed or 18px radius, no frames.

## Headers, titles, footers
Same discipline as every system: **no kicker/eyebrow above the H1**, no title repeated in header and footer, running header only on pages ≥ 2 when it splits parts (section name left, section number/topic right) or omitted entirely. Footer in normal flow (`.sheet-footer`), right-aligned `Page n / N` (or `Strana n / N`), 11px muted; one-pagers may omit it. Title + optional deck is enough on a cover.

## Do / Don't
- Do stick to this palette and type scale exactly; every value comes from `tokens.json`.
- Do load fonts correctly (system stacks render native; don't swap in serif/display fonts from other systems).
- Do keep one accent moment per page (see rules below) and use the action color only for links/buttons/focus.
- No heavy borders or grid lines everywhere — edges are hairlines or white fades.
- No pure #FFFFFF page (the field is #F5F5F7); white belongs only to frosted panels.
- No gradients beyond the frosted white panel; no neon, no multicolor icons.
- No bold 700 headings; 600 max.
- Do typeset math as HTML/CSS (never TeX/LaTeX source), keep sections separated by space (a single `hr` max between sections, never under a heading), and use this system's table recipe.

## Voice
Calm, precise, understated. Short declarative sentences. Title case headings allowed but sentence case preferred. No hype words.
