---
name: Editorial
description: Warm paper neutrals, serif display + sans body, one terracotta accent, strong typographic grid — for documents, decks and posters.
tags: [editorial, print, presentation]
source: bundled
default: true
---

# Editorial

## Identity
A calm printed-magazine voice: generous margins, a strict baseline grid, a serif display face doing the headline work and a quiet sans doing the reading. One warm accent is used sparingly as a pointer, never as decoration. Paper is never pure white and ink is never pure black.

## Palette roles
- **paper** `#F7F2EA` — page background (warm off-white)
- **surface** `#FFFDF8` — cards, inset panels
- **ink** `#1E1A16` — headlines and body (warm near-black, never `#000`)
- **muted** `#6B6259` — captions, captions, metadata
- **rule** `#E3D8C8` — hairlines, table borders
- **accent** `#C4482C` — links, key numbers, one highlight per view
- **accent-soft** `#F3D9D0` — callout washes only
- **success / warning / danger** `#3F7D4E` / `#B07A1E` / `#B03A2E`

## Typography
- Display: Georgia, "Iowan Old Style", "Times New Roman", serif — 600/700 for titles, tight tracking (-0.01em)
- Body: "Inter", "Segoe UI", system-ui, sans-serif — 400/500, line-height 1.6
- Scale (px): 12 · 14 · 16 · 20 · 26 · 34 · 46 · 64 — jump in pairs, never more than two sizes between levels
- Numbers and tables: tabular figures; small caps allowed only for section labels (tracking 0.08em)

## Layout & grid
- 12-column grid, 24px gutter, 32–64px page margins
- Reading measure capped at 70–76 characters; sidebars and margins can hold notes
- Everything aligns to one left edge; avoid centered body copy
- Section spacing steps: 8 · 16 · 24 · 40 · 64

## Component recipes
- **Cover**: small section label, display title, one-sentence deck, thin rule, date/author in muted
- **Callout**: accent-soft background, 1px accent left border (0 radius), 14px muted label + 16px ink body
- **Table**: no vertical lines; rule below the header; zebra off; right-align numbers
- **Stat**: display numeral in ink, label small caps in muted, optional accent underline for the primary stat
- **Quote**: serif italic, hanging accent quotation mark, attribution in muted

## Do / Don't
- Do keep one accent moment per page; repeat the same numeral treatment everywhere
- Do use rules, spacing and type scale for hierarchy — not shadows or extra colors
- Don't use gradients, glassmorphism, emoji icons, or rounded-full pills
- Don't use pure #FFFFFF backgrounds or #000000 text
- Don't add more than three weights in one deliverable

## Voice
Precise, dry, confident. Short declarative headlines. No exclamation marks, no filler ("Elevate your workflow"), no buzzwords.
