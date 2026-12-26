---
name: design-graphics
description: Use when designing posters, flyers, social posts, carousels, thumbnails, vertical poster sets or cover art — focal hierarchy, type as image, platform sizes, thumbnail legibility, series consistency
bundle: design
source: bundled
version: 6
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Graphics — Posters, Social, Thumbnails

A poster is read in 3 seconds from across a room; a social post at thumbnail size in a feed. Every element earns its place around ONE message. Pair with `design-foundations`. Output is usually a self-contained HTML → PDF/PNG via `export_document`, or an HTML/CSS artifact rendered at platform size; or an SVG.

## When to Use

- Posters, flyers, event cards, social posts (1:1, 4:5, 3:4, 9:16, 16:9), carousels, thumbnails, cover art, quote cards.
- Series of posts sharing one system.
- Not for multi-page documents (`design-document`) or slide decks (`design-slides`).

## The Iron Law

**One message, one focal point, legible at thumbnail.** If the headline can't be read at 25% zoom, the design failed regardless of taste.

## Rules

1. Start from the format: pick the real canvas (e.g. 1080×1350 4:5, 1080×1080 1:1, 1200×630 16:9, A3 poster).
2. Focal hierarchy: headline (display, 3–5 words) → supporting deck (≤ 2 lines) → action/metadata; one of them owns the page.
3. Type as image: headline sized to fill the width from the type scale extremes; tight display tracking, line breaks on meaning.
4. Layout skeletons: **Type-led** (giant headline, small meta), **Split** (image half / type half), **Frame** (heavy border band + inner field), **Grid of pieces** (carousel/contact-sheet).
5. One bold move: huge numeral, full-bleed photo, accent block, ripped band — exactly one.
6. Margins ≥ 6% of canvas; keep text out of the outer 8% safe zone for platform cropping.
7. Palette from tokens: ground + ink + single accent; contrast ≥ 4.5:1 headline, ≥ 3:1 large display.
8. Imagery: one photo/illustration style, cropped with purpose (subject on the dominant third); never generic blobs/stock collage.
9. Series: fixed grid, type positions, accent usage and caption slot across every piece; only content changes.
10. Metadata: date, handle, CTA as small caps muted; no emoji icons.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "Small text makes it feel editorial." | Thumbnail legibility is the rule (3-second test). |
| "Two focal points = dynamic." | It's noise; pick one and demote the other. |
| "Every post should feel fresh." | A series must feel like a series; vary content only. |
| "I'll use a gradient background because it's fast." | Banned; use ground field + accent move. |

## Red flags

- Headline unreadable at 25%; paragraphs on a poster.
- Content within 5% of the canvas edge; text clipped by platform safe zones.
- More than one accent block, mixed fonts, emoji icons.
- Generic stock collage / blob shapes; blurry or stretched images.
- Each carousel slide uses a different layout.

## Process

1. Read system + foundations; fix canvas size and safe zone.
2. Write the one-message brief: headline (3–5 words), deck, CTA, tone.
3. Pick skeleton + bold move; sketch in blocks (no color yet).
4. Build HTML at exact pixel size using tokens; crop/size images with intent.
5. Render/export (PDF/PNG) and inspect at full and thumbnail scale.
6. Audit red flags; fix; deliver with all sizes if a set.
