---
name: Flowr
description: Flowr's own app look — ink-black canvas, bone text scale, terracotta brand, brand blue for interaction, serif display, radii 8/12/16/24.
tags: [app, ui, flowr]
source: bundled
---

# Flowr

## Identity
Quiet, dense, instrument-like. Near-black surfaces with a warm bone text ramp, one warm brand terracotta for identity moments and one cool blue for interaction. Borders are thin and low-contrast; hierarchy comes from type weight, spacing and surface steps, not shadows. No translucency or backdrop blur anywhere.

## Palette roles
- **app** `#141413` — app background (never pure `#000`)
- **surface / card** `#1C1B1A` — panels, cards, menus
- **bone-100** `#E9E9E2` — primary text (warm off-white, never `#FFF`)
- **bone-70** `#9B9A93` — secondary text, labels
- **bone-35** `#5E5D59` — captions, metadata, placeholder
- **bone-10** `#2A2927` — borders, dividers
- **bone-6** `#222120` — subtle fills, hover wash
- **brand** `#CC3925` — terracotta: identity, primary action, active marks
- **brand-deep** `#692D21` — pressed states, warm washes (14 % alpha fills)
- **brand-blue** `#4DA3FF` — interactive focus, links, drag indicators, selection
- **success / warning / danger** `#5BB974` / `#E0A44B` / `#E5484D`

## Typography
- Display: "Iowan Old Style", Georgia, serif — titles, big numerals, empty-state headlines
- UI: "Inter", system-ui, sans-serif — 13–14px body, 12px labels, 11px metadata; weights 400/500/600 only
- Mono: "JetBrains Mono", ui-monospace — paths, commands, code
- Scale (px): 11 · 12 · 13 · 14 · 15 · 18 · 22 · 28 · 36

## Layout & radii
- Spacing steps: 4 · 6 · 8 · 12 · 16 · 24 · 32
- Radii: **8** (buttons, chips, inputs) · **12** (cards, dock panels) · **16** (large panels) · **24** (sheets, modals); `rounded-full` only for dots and avatars
- Panels sit edge-to-edge with 8px gaps; resizer gutters are 8px with a 2px line that appears on hover and turns blue (4px) while dragging

## Component recipes
- **Header controls**: 32×32, radius 8, icon 18px, `opacity 70 → 100` on hover
- **In-tab buttons**: 22px tall, radius 5, 16px icons
- **Sidebar chips**: 24×24, radius 8
- **Hover rule**: hover only changes background/border/opacity — never layout or size; use `--color-hover` / `bone-6` wash
- **Status dot**: 6px circle, pulse while running, emerald when live
- **Menus/popups over light pages**: opaque `--color-panel`, never `--bone-4`
- **Focus**: 1px `brand-blue` ring, 2px offset

## Do / Don't
- Do keep all text on the bone ramp; avoid `#FFFFFF` strokes (dim to `bone-60` at most)
- Do use brand terracotta for identity / primary actions and blue only for interaction & focus
- Don't use backdrop-blur, glass, neon gradients or pure black/white
- Don't animate layout properties; transitions are 140–200ms ease-out
- Don't mix radii families (e.g. 6 and 8 on sibling controls)

## Voice
Plain, direct, lowercase-calm. Labels are nouns ("Settings", "Plan & Tasks"); hints are one short sentence without exclamation marks.
