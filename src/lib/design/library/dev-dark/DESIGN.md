---
name: Dev Dark
description: "Technical dark documentation look — #0D1117 canvas, #161B22 panels, #30363D borders, blue links, mono-first labels and code — GitHub-like developer aesthetic."
tags: [dark, technical, github, blue, mono, code]
source: bundled
version: 2
---

# Dev Dark — Dark system

## Identity
Technical dark: deep #0D1117 canvas, #161B22 panels, 1px #30363D borders, blue links, green/red/purple only for status and syntax. Labels, section numbers and table metas in mono; headings in crisp sans 600. Compact but breathable; built for engineers reading specs, changelogs and API docs. Code blocks are first-class citizens.

## When to use
Pick this system when the user asks for this look or when a deliverable fits its character (dark, technical, github, blue, mono, code). Not the default — `flowr` stays default unless the user picks another. Pair with `design-foundations` and the medium skill (`design-document` for PDFs).

## Palette roles
- **ground** `#0D1117` — page canvas
- **surface** `#161B22` — panels, cards, code blocks
- **elevated** `#21262D` — hover/selected, table header band
- **border** `#30363D` — card borders, rules
- **border-muted** `#21262D` — inner hairlines, row lines
- **ink** `#E6EDF3` — primary text
- **muted** `#8B949E` — secondary text (min for text)
- **blue** `#2F81F7` — links, primary action, focus
- **green** `#3FB950` — positive / passed
- **yellow** `#D29922` — warning
- **red** `#F85149` — danger only
- **purple** `#BC8CFF` — optional accent for tags/notes

## Typography
- Display/headings: 'SF Pro Display', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif — H1 30px/1.2, H2 20px/1.3, H3 16px/1.4, weight **600**, tracking -0.01em headings, 0 body
- Body: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif — 15px/1.6, weight **400**, strong **600**; small 12.5px/1.45; label 11px/1.2 mono
- Code: 'SFMono-Regular', ui-monospace, 'Cascadia Mono', Consolas, 'Liberation Mono', Menlo, monospace
- Scale: 11 · 12 · 13 · 14 · 15 · 16 · 20 · 24 · 30 — no off-scale sizes.

## Layout & spacing
A4 single column, 16mm margins, measure ≤ 82ch. 4px-based density: paragraph 8px, lists 4px items, section gap 22px. Panels #161B22 with 1px #30363D border, radius 6px (crisp, not round). Headings preceded by mono section numbers `01` in #8B949E — not a kicker above the H1. Tables like a data grid with #21262D header band, #21262D row hairlines, no outer glossy effects.
- Spacing steps: 4, 8, 12, 16, 20, 24
- Radii: {"control": 6, "card": 6, "panel": 6, "pill": "999px"}

## Components
- Primary button: #238636 fill, white text, radius 6px, border 1px rgba(240,246,252,0.1), weight 500.
- Secondary: #21262D fill, #E6EDF3 text, 1px #30363D border, radius 6px.
- Links: #2F81F7, underline offset 2px.
- Table: header band #21262D, mono headers 12px #8B949E, rows 1px #21262D hairlines, padding 8px 12px, numeric right mono; wrapper 1px #30363D radius 6px.
- Callout: #161B22 panel, 1px #30363D border + 3px left bar #2F81F7 (notes) or #D29922 (warning), radius 6px, label mono uppercase 11px.
- Code: inline rgba(110,118,129,0.25) fill radius 6px #E6EDF3; blocks #161B22 1px #30363D radius 6px padding 12px 14px, 13px/1.6 mono.
- Status pills: green/red/blue text on rgba(bg,0.15) fill, radius 999px, mono 11px.
- Focus: 2px #2F81F7 ring.

## Headers, titles, footers
Same discipline as every system: **no kicker/eyebrow above the H1**, no title repeated in header and footer, running header only on pages ≥ 2 when it splits parts (section name left, section number/topic right) or omitted entirely. Footer in normal flow (`.sheet-footer`), right-aligned `Page n / N` (or `Strana n / N`), 11px muted; one-pagers may omit it. Title + optional deck is enough on a cover.

## Do / Don't
- Do stick to this palette and type scale exactly; every value comes from `tokens.json`.
- Do load fonts correctly (system stacks render native; don't swap in serif/display fonts from other systems).
- Do keep one accent moment per page (see rules below) and use the action color only for links/buttons/focus.
- No light backgrounds or pastel fills; dark theme only.
- No rounded "bubbly" cards (radius ≤ 8px).
- No multicolor headings; purple/blue are for links/status only, not decoration.
- No kicker above the title; section numbers in mono beside headings are fine.
- Do typeset math as HTML/CSS (never TeX/LaTeX source), keep sections separated by space (a single `hr` max between sections, never under a heading), and use this system's table recipe.

## Voice
Direct, factual, technical. Imperative steps. Sentence case. No slang, no marketing, no exclamation marks.
