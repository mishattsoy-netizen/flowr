# S8 — design-system consistency on design pages (2026-12-27)

Owner feedback on the first polish showcase: *"design style must be consistent in PDFs, interactive pages and canvases, must use design systems (default flowr); layouts look too AI generated, inconsistent and generic."* The showcase was hand-paletted (cream/amber/800-weight display) instead of using the vault's `flowr` system. Fixed:

## Root cause
- The UI kit + demo hardcoded their own palette (amber `#D9A441`, paper `#f4f1e8`, weights 700/800, glow shadows, gradient orb, mono kicker) → exactly the generic look `design/flowr/DESIGN.md` forbids. Canvas code never read the design system.

## What changed
1. **`src/lib/canvas/designTheme.ts`** — bridges `design/<slug>/tokens.json` (vault, fallback to bundled library, default from `design.default` = flowr) to a `CanvasTheme`: colour roles, font role → canvas family (display serif / body sans / mono), weights, type scale, radii, shadows, rules; plus `designTokensSheet()` (compact sheet for the agent).
2. **New agent tool `design_tokens`** (parallel-safe) — returns that sheet. `add_components` now takes `system?` and is themed by the active system (result echoes `system` + `palette` for reuse in `add_shapes`). Builtin tools 87 → 88, chat route 89 → 90.
3. **UI kit re-themed to flowr conventions**: primary button = ink fill + surface text (`accent` variant for the one accent CTA), input = ground + rule-15 border + control radius, card = surface + rule-12 hairline + card radius, **flat by default** (no shadows; `shadow: true` opt-in for device frames only), navbar = ground + hairline + ink CTA, browser = surface/strong chrome + mono URL pill, phone = ink bezel + ground screen, chip = rule border + chip radius, tabs = surface-strong track + bordered pill, toggle/avatar neutral.
4. **Renderer fix**: arrow labels drew a chip filled with the canvas background (dark) — unreadable on light pages. Chip now uses the page's background rect colour when one exists (heuristic: first big opaque rect), else canvas bg.
5. **`connect_shapes` gains `labelColor`** (default stays light for dark pages; pass system ink-60 on light pages).
6. **`design-pages` skill v3**: call `design_tokens` first; tokens only; weights 400/500/600; no kickers; one accent moment; flat cards; "Anti-AI-look checklist"; flowr recipes (poster / app mockup / diagram / A4 one-pager) using real flowr numbers; consistency rule across PDFs, interactive pages and canvases.
7. **Prompt rule** updated to match (design_tokens + themed kit + no outside palette).

## Demo rebuilt (flowr tokens only) — `notes/design-showcase.flowr.json` "Design Showcase"
- **Poster 1080×1350**: ground `#F2F2F0`; Crimson-serif 500 "Launch Night" 108 px; sans deck 22 px `#5A5A58`; serif date "12·12"; hairline; callout card (surface, rule-12 border, radius 8, 4 px accent bar + accent 12 px label — the single accent moment) with ink primary button (link) + secondary button (link); hairline footer meta row 11 px `#6D6D6A`.
- **App UI 1440×900**: ground page; flat browser frame (surface chrome, mono URL pill); navbar (ink square mark, serif brand, sans links, ink CTA); serif H1 64 px; wrapped body; ink + secondary buttons with links; blue text link; two flat feature cards; right preview card with mono label "TODAY'S BOARD", serif title, hairline rows, Draft chip, accent CTA (one accent), metric card.
- **Flow 1280×720**: title serif 34 + deck; 4 flat surface nodes radius 12 with hairline, node 3 accent-filled with on-accent text; bound elbow arrows in ink 1.5 px with `#6D6D6A` labels on ground chips; mono footer.
- Exports overwritten: `assets/exports/showcase-{poster,app-ui,flow}.png` (+ poster `.svg`/`.pdf`), copies in `docs/qa/canvas-2026-12-27/screenshots/`.

## Verified
- Vision review: poster v1 good; app UI v1 had dark frame margin (missing bg rect) and flow v1 had black label chips — both fixed, v2 clean.
- Tests: `designTheme.test.ts` (4), `uiKit.test.ts` (6, themed), renderer +4 polish tests; tsc clean.

## Limits
- The board renders the 3 canvas stacks (serif→Georgia, sans→app font, mono) — exact webfonts (Crimson/DM Sans/DM Mono) render in HTML/PDF via tokens.css; roles, colours, weights, radii match 1:1.
- Style-panel controls for gradient/shadow/weights/icons still absent (agent-level).
