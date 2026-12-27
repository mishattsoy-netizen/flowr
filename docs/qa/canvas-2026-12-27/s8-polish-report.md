# S8 polish — design pages: posters, app UI mockups, buttons with links (2026-12-27)

Follow-up to the S8 smoke report after owner feedback: *"designs look too raw and generic; want simple diagrams → complex posters and app UI designs and buttons with links; the last diagram image looked broken."*

## What the "broken" image was

The third image sent was the export of **QA Canvas 2** — the test board from the bug-hunt pass, full of overlapping shapes stacked by the repro steps (two rects on top of each other, three arrows crossing shapes, the old empty text block). It was exported correctly; the source board was junk. The flow diagram (second image) itself was fine. For the polish pass a clean diagram was rebuilt: `showcase-flow.png` (4 nodes, 3 bound elbow arrows with labels, amber gradient highlight, shadow).

## New board + export capabilities (S8 polish)

| Feature | Where | Notes |
|---|---|---|
| Linear **gradient** fills (`{from, to, angle}`) | board (`CanvasShapeLayer` `<defs>`), SVG/PNG/PDF export | same angle convention as CSS `linear-gradient` |
| **Drop shadows** (`shadow: true | {x,y,blur,color}`) | board (CSS `drop-shadow`), export (`feDropShadow`) | rgba colours split into flood-color + opacity |
| **Icons** (`kind: "icon"` + `icon` name, 30 stroke icons) | board, export | 24-unit grid scaled to the box, stroke colour/width follow the block |
| **Font weight & tracking** (`fontWeight`, `letterSpacing` on text blocks + bound labels) | board, export | text styles applied in `CanvasTextElement`, `BoundTextLabel`, renderer |
| **Shape label alignment** (`textAlign` left/center/right on bound labels) | `layoutLabelInShape` + pure mirror | inputs, cards, navbars get real left-aligned text |
| **Links** (`link` on shapes / buttons / text / cards) | board: ctrl/cmd-click opens; SVG: `<a href>`; PDF: clickable `/URI` annotation | verified: SVG has `<a href="https://flowr.local/launch">`, PDF has 2 `/URI` annotations |
| **Explicit corner radius** (`cornerRadius` px honoured over roundCorners presets) | board, export | needed for buttons/cards/phones |
| **Fixed-width text auto-wrap**: passing `width` on a text block makes it a wrapping box (also `fixedWidth` patch) | tools (`agentOps`) | this was the cause of the "raw" overflow paragraphs |
| **Image embedding in exports**: `mediaUrl` data-URIs and `assets/…` paths are inlined as base64 | export tool `resolveMedia` | placeholders remain for remote URLs |
| **UI kit** — new agent tool `add_components` (10 components, each a group of editable shapes) | `src/lib/canvas/uiKit.ts` | button (variants/sizes/link), input, card, navbar (brand + links + CTA), browser frame (returns `inner`), phone frame (returns `inner`), toggle, avatar, chip, tabs |

Board-side additions: gradient `<defs>`, shadow filters, icon rendering, label alignment/weights in the live canvas, ctrl/cmd-click on linked shapes. Style-panel controls were not extended for the new fields (they are agent/tools-level for now; text blocks already had a Link URL field).

## Demo built with the tools only (`notes/design-showcase.flowr.json`, "Design Showcase")

1. **Page 1 — Poster 1080×1350** (paper `#f4f1e8`): mono kicker + ink chip, 176 px tracked display headline, fixed-width body, amber gradient orb with arrow icon + shadow, dark info card with CTA pill (link) + mono footnote. 15 objects. Exported `showcase-poster.png` (1080×1350), `.svg`, `.pdf`.
2. **App UI — 1440×900**: browser frame (1280-ish dark chrome with dots + URL pill) containing a full landing hero — brand mark, nav links, "Open app" CTA, mono eyebrow, 3-line 76 px headline, wrapped paragraph, two check rows, primary + ghost buttons with links, and a 300×620 phone mockup (mini card, amber CTA, input, toggle, chips, tabs). 34+ editable shapes.
3. **Flow — 1480×560** (dark stage): title + subtitle, 4 rounded nodes (the 3rd amber gradient + shadow), 3 bound elbow arrows with labels (`sketch`, `lay out`, `ship`), mono footer.

Vision review loop: v1 had unwrapped paragraphs (text boxes ignored `width`) and colliding checklist/buttons — fixed by auto fixed-width text + corrected layout; v2 poster + flow approved, v3 app UI clean (no overlaps, balanced margins).

## Skill / prompt

- `design-pages` skill v2: "Polish toolkit" (type scale, tracking, gradients/shadows, icons, links, contrast locks), "Recipes" for Poster / App-web mockup / Diagram with concrete numbers, updated tool cheat sheet (`add_components`), new red flags.
- Prompt rule for design pages mentions the UI kit, gradients/shadows/icons, weights and wrapped paragraphs.

## Tests

- `renderPageSvg.test.ts` +4 (gradient defs, shadow filter, icon + weight/tracking/link, shape link + left-aligned label); `uiKit.test.ts` 5 cases; totals: canvas+agent+skills suites **911 passed**; `tsc` clean.
