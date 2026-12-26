---
name: Flowr
description: Flowr's own look — the note editor made printable. Ink canvas #141413, bone text ramp, DM Sans body + Libertinus Serif headings, exact editor spacing and table grid.
tags: [app, ui, flowr, document, default]
source: bundled
default: true
version: 2
---

# Flowr

## Identity
Flowr's note editor, taken to print/PDF and HTML: the dark ink canvas (`#141413`), the warm bone text ramp, DM Sans body at 16px/1.65 with −0.005em tracking, Libertinus Serif headings at 500 weight, hairline bone borders, and one cool blue for interaction. Gaps, paddings and table rules are the editor's real values — a document in this system should look like it was exported straight out of a Flowr note. No translucency, no blur, no pure white or pure black.

## Palette roles
- **ground / app** `#141413` — page and canvas background (never pure `#000`)
- **surface** `#1C1B1A` — inset cards, callouts, pre blocks (`bone-3` `#1B1A19` for code fills)
- **bone-100** `#E9E9E2` — primary text (warm off-white, never `#FFF`)
- **bone-90** `#C9C9C1` — table headers, preformatted text
- **bone-70** `#9B9A93` — secondary text, blockquotes, captions
- **bone-60** `#84837D` — done/checked text, meta
- **bone-35** `#5E5D59` — metadata, placeholders, table chrome labels
- **bone-15** `#3A3936` — blockquote rule, stronger dividers
- **bone-12** `#2E2D2B` — table outer border, horizontal rules (`hr`)
- **bone-10** `#2A2927` — table cell dividers (right + bottom of each cell)
- **bone-6** `#222120` — subtle fills, inline code fill
- **brand** `#CC3925` — identity, primary action, active marks
- **brand-deep** `#692D21` — pressed states, warm washes (14 % alpha fills)
- **brand-blue** `#4DA3FF` — links, focus, checked task boxes, drag indicators
- **success / warning / danger** `#5BB974` / `#E0A44B` / `#E5484D`

## Typography (exact note-editor values)
- Body: **DM Sans**, system-ui, sans-serif — `16px`, line-height `1.65`, letter-spacing `-0.005em`, color `bone-100`
- Headings: **Libertinus Serif** (`--font-display`), weight `500`, color `bone-100`, margin-bottom `6px`
  - H1: `28px`, line-height `1.22`
  - H2: `22px`, line-height `1.28`
  - H3: `18px`, line-height `1.35`
- Paragraphs: `margin: 0 0 11px` (last child 0)
- Strong: weight `650`; em italic; links underlined with `bone-30` decoration, `2.5px` offset, ink color (`bone-100`)
- Inline code: **DM Mono**, `0.88em`, background `bone-6`, border `1px bone-6`, radius `5px`, padding `1px 5px`, color `bone-90`
- Code blocks (`pre`): margin `14px 0`, padding `13px 16px`, background `bone-3`, border `1px bone-6`, radius `12px`, DM Mono `13px / 1.6`, color `bone-90`
- Blockquote: margin `14px 0`, padding `2px 0 2px 14px`, left border `2px bone-15`, color `bone-70`
- Horizontal rule: margin `24px 0`, `1px bone-12`
- Lists: margin `6px 0 12px`, padding-left `22px`; item margin `4px 0`; nested markers `•` → `◦`
- Task lists: checkbox `18px`, border `1.7px bone-30`, radius `5px`; checked background `brand-blue` with white tick; checked text `bone-60` with line-through `bone-30`
- Table type: `14px`, line-height `1.55`

## Layout & spacing
- Spacing steps (editor values): 4 · 6 · 8 · 11 · 12 · 14 · 16 · 18 · 22 · 24 · 28
- Page (PDF/print): single column, inner padding ≥ 18mm; heading margin-bottom 6px; paragraph 11px; block spacing 24px (`hr`) — keep the editor's rhythm, do not substitute 8px-grid defaults inside prose
- **Full-bleed page (no white frame)**: `@page { size: A4; margin: 0 }`, `html, body { margin: 0; background: #141413; print-color-adjust: exact }`, and every sheet is `.sheet { width: 210mm; min-height: 297mm; padding: 18mm; box-sizing: border-box; background: #141413; break-after: page }`. Never leave the browser's default white page margin visible around a tinted block; never put the background only on an inner div.
- Radii: inline code & chips **5**, cards & pre **12**, panels **16**, sheets **24**; `rounded-full` only dots/avatars
- Hover rule: paint only (background/border/opacity), never layout or size; 140–200ms ease-out

## Component recipes
- **Table** (editor grid): wrapper margin `18px 0 22px`, `border: 1px solid bone-12`, radius `0`, `overflow-x: auto`; table `width:100%`, `table-layout: fixed`, `border-collapse: separate`, `border-spacing: 0`, font `14px/1.55`; `th, td { padding: 9px 12px; vertical-align: top; text-align: left; border-right: 1px solid bone-10; border-bottom: 1px solid bone-10; min-width: 80px; }`; last column no right border; last row no bottom border; `th { background: bone-3; font-weight: 600; color: bone-90; }`; numbers right-aligned + tabular; horizontal-only variant drops the right border
- **Callout / note card**: surface `#1C1B1A`, border `1px bone-10`, radius `12px`, padding `12px 16px`, label in small caps `bone-35`
- **Inline stat**: display numeral in Libertinus, label in DM Sans `12px` `bone-35`
- **Header controls**: 32×32, radius 8, icon 18px, opacity 70 → 100 on hover
- **In-tab buttons**: 22px tall, radius 5, 16px icons
- **Status dot**: 6px circle, pulse while running, emerald when live
- **Focus**: 1px `brand-blue` ring, 2px offset
- **Formulas (math)**: display block = surface `#1C1B1A`, border `1px bone-10`, radius `12px`, padding `12px 18px`, Libertinus Serif `20px` centered; variables italic serif, `·` for multiplication, `−` minus, real HTML fractions (`.frac` flex column with hairline numerator/denominator rule) — never print TeX/LaTeX source (`$...$`, `\frac`, `\cdot`)
- **Popups/menus**: opaque panel color, never near-white translucency

## Do / Don't
- Do reproduce the editor's real numbers for prose, headings and tables — a Flowr document should read like the note editor
- Do keep all text on the bone ramp; warm ink, never `#FFFFFF` strokes
- Do use brand terracotta for identity / primary actions and blue only for links, focus and checked tasks
- Don't use backdrop-blur, glass, neon gradients or pure black/white
- Don't swap DM Sans/Libertinus for Inter or other defaults
- Don't replace the table grid with borderless/zebra styles; the bone rule grid is the look
- Don't print raw LaTeX (`$n! = \\frac{...}$`); typeset formulas as HTML, and let the page ground bleed to every edge (no white frame)

## Voice
Plain, direct, lowercase-calm. Labels are nouns ("Plan & Tasks", "Terminal"); hints are one short sentence without exclamation marks. No filler adjectives.
