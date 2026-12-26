---
name: Flowr
description: Flowr light mono — the default look for documents, PDFs and UI. Monochrome light paper, Crimson serif headings, DM Sans body (heavier weights for light), DM Mono code, hr only between sections.
tags: [app, ui, flowr, document, default, light, mono]
source: bundled
default: true
version: 3
---

# Flowr — Light Mono (default)

## Identity
Flowr's light theme as a document: monochrome light paper ground, near-black ink, hairlines at low black alpha, **Crimson serif headings**, **DM Sans body**, **DM Mono code**. This is the **default look for every PDF/document and any visual deliverable unless the user asks for something else** (a dark version, another design system, a brand). Fonts read thinner on light paper, so this system runs **one weight heavier than dark**: body 500, strong 700, table headers 600, headings 600. No pure `#000`/`#FFF`, no gradients, no blur, no colored surfaces beyond hairlines and one small accent.

## Palette roles (monochrome light)
- **ground / page** `#F2F2F0` — light paper (painterly neutral, never `#FFF`)
- **surface / card** `#F7F7F5` — cards, formula blocks, callouts, `pre` fills
- **surface-strong** `#E9E9EC` — table header fill, inset fields
- **ink / bone-100** `#242423` — primary text (warm near-black)
- **bone-90** `rgba(0,0,0,0.90)` / `#3A3A38` — table headers, emphasis
- **bone-70** `rgba(0,0,0,0.70)` — secondary text, subtitles, blockquotes
- **bone-60** `rgba(0,0,0,0.60)` — captions, meta
- **bone-35** `rgba(0,0,0,0.35)` — kicker labels, placeholders
- **rule-12** `rgba(0,0,0,0.12)` — section rules (`hr`), card borders
- **rule-10** `rgba(0,0,0,0.10)` — table cell dividers
- **rule-06** `rgba(0,0,0,0.06)` — subtle fills, inline code background
- **accent** `#E85A1F` (Flowr orange) — section numerals, one accent moment; `#FA6A2B` hover/pressed
- **brand-blue** `#2A78D6` — links, focus rings, checked boxes
- **success / warning / danger** `#2E7D4F` / `#B26A00` / `#C0392B`

## Typography (exact values)
- **Headings — Crimson** (`'Crimson Pro', 'Crimson Text', Georgia, serif`), weight **600**, color `ink`, margin-bottom `6px`, letter-spacing `-0.01em`
  - H1: `30px`, line-height `1.18`
  - H2: `21px`, line-height `1.26`
  - H3: `17px`, line-height `1.34`
- **Body — DM Sans**, weight **500** (light-mode compensation), `16px`, line-height `1.65`, letter-spacing `-0.01em`, color `ink`
  - Strong: weight `700`; em italic; paragraphs `margin: 0 0 11px`
  - Links: `brand-blue`, underline offset `2.5px`, decoration low alpha
- **Code — DM Mono**, weight `500`
  - Inline: `0.86em`, background `rule-06`, border `1px rule-10`, radius `5px`, padding `1px 5px`, color `ink`
  - Block (`pre`): margin `14px 0`, padding `13px 16px`, background `surface`, border `1px rule-12`, radius `12px`, `13px / 1.6`
- **Tables**: `14px / 1.55`, weight `500`; headers weight `600`
- Blockquote: margin `14px 0`, padding `2px 0 2px 14px`, left border `2px rule-15`, color `bone-70`
- Horizontal rule: margin `28px 0`, `1px rule-12`
- Lists: margin `6px 0 12px`, padding-left `22px`, item gap `4px`
- Kicker labels: `11px`, weight `600`, letter-spacing `0.09em`, uppercase, `bone-35`

## Layout & spacing
- Spacing steps: 4 · 6 · 8 · 11 · 12 · 14 · 16 · 18 · 22 · 24 · 28
- Page: single column; inner padding ≥ 18mm; reading measure ≤ 75ch; heading margin-bottom 6px; paragraph 11px
- **Full-bleed page frame (mandatory, no white border)**: `@page { size: A4; margin: 0 }`; `html, body { margin: 0; background: #F2F2F0; print-color-adjust: exact; -webkit-print-color-adjust: exact }`; every sheet is `.sheet { width: 210mm; height: 297mm; padding: 18mm; box-sizing: border-box; background: #F2F2F0; overflow: hidden }` and **`.sheet + .sheet { break-before: page; page-break-before: always }`** — never `break-after: page` on the last sheet (that is what produces a blank extra page), and never use `min-height` on sheets (content drift creates blank pages). Fit-check every sheet before export.
- **Dividers**: an `hr` **separates sections** (place it after a section's content / before the next section, optionally once under the cover title block). **Never draw a rule directly under a heading to separate the heading from its own paragraph, never give H1/H2/H3 a border-bottom, never rule under every heading.** If two blocks belong together, use space (`h2 margin-top 24px`, `margin-bottom 7px`), not a line.
- Radii: chip/code 5, control 8, card 12, panel 16, sheet 24; `rounded-full` only dots/avatars
- Hover: paint only, never layout; 140–200ms ease-out

## Component recipes
- **Table** (light grid): wrapper margin `18px 0 22px`, `border: 1px solid rgba(0,0,0,0.12)`, radius `0`, `overflow-x: auto`; table `width:100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size:14px; line-height:1.55`; `th, td { padding: 8px 12px; vertical-align: top; text-align: left; border-right: 1px solid rgba(0,0,0,0.10); border-bottom: 1px solid rgba(0,0,0,0.10) }`; last column/row no border; `th { background: #E9E9EC; font-weight: 600; color: #3A3A38 }`; numerals right-aligned tabular
- **Formula block (math)**: surface `#F7F7F5`, border `1px rgba(0,0,0,0.12)`, radius `12px`, padding `12px 18px`, Crimson `21px` centered; variables italic serif; `·` multiplication, `−` minus; fractions = real HTML (flex column + 1.5px rule between numerator/denominator). **Never print TeX/LaTeX source — no `$…$`, `\frac{}`, `\cdot`, `\in`, `\mathbb{}`, `^` exponents: typeset them** (HTML sup/sub, CSS fractions, serif italics, `∈` `ℕ` unicode). Audit the HTML for backslash commands before export.
- **Callout**: surface `#F7F7F5`, border `1px rgba(0,0,0,0.12)`, left border `3px accent`, radius `8px`, padding `11px 14px 11px 16px`; label sentence case `12px` accent weight 600 (not uppercase — uppercase mangles math like `0!` into `0I`)
- **Kicker / running line**: flex between, `11px` uppercase `bone-35`, muted right label; footer `11px` with page number (`Strana 1 / 2`), hairline top `rule-12`
- **Header controls / buttons** (UI use): 32×32 r8 icon 18; in-tab 22px r5 icon 16; status dot 6px
- **Focus**: 2px `brand-blue` ring, 2px offset
- **Popups**: opaque panel `#E9E9EC`, never near-white translucency

## Do / Don't
- Do treat this light mono system as the default for PDFs; switch to dark or another system only when the user asks
- Do keep body weight 500 / strong 700 / headings 600 in light mode — light paper makes type look thinner
- Do use Crimson for every heading and DM Sans for all non-code text, DM Mono for code only
- Do separate sections with space (and at most one `hr` between sections); never underline headings
- Do typeset math as HTML/CSS — never leave TeX commands or `$` in the output
- Don't use Libertinus/Inter/system default fonts for documents, pure black/white, gradient or colored fills, or heading border-bottom dividers

## Voice
Plain, direct, calm. Labels are nouns ("Plan & Tasks", "Terminal"); hints are one short sentence without exclamation marks. No filler adjectives.
