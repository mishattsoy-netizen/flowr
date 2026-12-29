---
name: Flowr
description: Flowr app design system (dark default) — the look of the running app. Dark #141413 ground, bone-ink #eeeee8, Crimson Text headings only, DM Sans for all bodies, DM Mono for code and labels, blue #2A78D6 action buttons, flat mono cards, orange #e48921 reserved for rare highlights.
tags: [app, ui, flowr, document, default, dark, mono]
source: bundled
default: true
version: 9
---

# Flowr — App System (dark default)

## Identity
This is the visual language of the running Flowr app, read off the live UI (notes, agent chat, settings, dashboard) and its primitive tokens in `src/app/globals.css`. Dark warm-neutral ground, bone-white ink, **Crimson Text only for headings and titles** (plus a rare special accent), **DM Sans for every body and every control**, **DM Mono for code and small meta labels**. Blue is the action colour; orange is a rare special highlight; cards are flat mono surfaces; buttons and pills are rounded squares (radius 6–8).

## Palette roles
- **ground / page** `#141413` — app background (never `#000`, never pure grey)
- **surface / card** `#181817` — cards (2 % ink over ground); **surface-strong** `#1F1F1E` — nested panels, inset blocks (5 %); **surface-hover** `#282826` (9 %)
- **panel** `#2A2A28` — popups, menus, dialog chrome; **app-dark** `#121212`; **card** `#363633` (raised chips on cards)
- **ink** `#eeeee8` — primary text; **bone-90** `rgba(233,233,226,.9)` strong labels/table heads; **bone-70** `.7` secondary text; **bone-60** `.6` captions/meta — the lightest tone allowed for text; **bone-30** `.3` placeholders/icons/checkbox borders only — never text
- **rule-15 / 12 / 10 / 06 / 05 / 03 / 02** `rgba(233,233,226,α)` — hairlines and fills (never text); **header-fill** `rgba(233,233,226,.06)`; **hover-fill** `rgba(233,233,226,.09)`
- **brand-blue** `#2A78D6` — **action buttons, links, selected state, toggles, focus**; selected pills/chips/tabs are a **solid brand-blue fill with white text** (never a translucent blue tint or outline-only active state); on-blue `#ffffff`
- **accent** `#e48921` — **rare special accent only** (one moment: a highlight, a tiny label, an active sparkle); on-accent `#242423`
- **success** `#22C55E` · **warning** `#D9A441` · **danger** `#CC3925` (red = danger only) · tones purple `#8B5CF6` cyan `#06B6D4` pink `#EC4899` orange `#F97316` gray `#7C8597` (status dots/tags only)
- Page-kind dots: note `#7ea6ff`, canvas `#b18cff`, interactive `#ffc46b`

## Typography
- **Headings & titles — Crimson Text** (`'Crimson Text', Georgia, serif`), weight **500** (600 for emphasis only — ships 400/600/700). Serif is allowed on headings/titles and rare editorial accents (a big numeral, a pull quote). Never set body text, buttons, labels or table cells in serif.
  - H1 `24px / 1.2` · H2 `20px / 1.3` · H3 `16px / 1.35` (documents/posters may scale the same family and weight up)
- **Everything else — DM Sans**, weight 400: body `16px / 1.55`, tracking `-0.005em`, colour `ink`; strong `600`; medium `500` used only for buttons, labels, tabs, table headers; secondary text `bone-70`, meta `bone-60`
- **DM Mono** 400/500: code, URLs, small meta; tracking `0`; inline code bg `rule-06`, radius 4–5; code block bg `surface`, hairline `rule-10`, radius 12, 13px
- **Small headers are never ALL CAPS**: section labels and table heads are sentence case, DM Sans 500 (11–12px meta labels may use mono + 0.06em tracking, still not uppercase hype)
- Links: `brand-blue`, underline on hover

## Controls
- **Action button (primary)** — fill `brand-blue`, text `#ffffff`, radius **8**, height 36, padding 16, DM Sans 14 / 500, no stroke; optional single inset highlight (no glow). Only one or two per view.
- **Secondary button** — fill `bone-10` (`rgba(233,233,226,.10)`), text `ink`, radius 8, **no stroke**; hover `bone-15`. This is the default "other" button.
- **Ghost** — transparent, text `bone-70`, hover `bone-05`. **Outline** (`1px bone-15`) only when it sits on a surface where a fill is not readable.
- **Danger** — fill `#CC3925`, text white (destructive confirms only). Hover states use `danger-soft`.
- **Accent button** — fill `accent`, text `on-accent`, radius 8, small (12px / 600). Rare: a single highlighted action.
- **Pills / chips / tabs** — rounded **squares**: radius **6** (chips, status pills, tags; height 22–26, DM Sans 12 / 500, fill `rule-06`, text `bone-90`) or radius **8–10** (tabs, sidebar pills, segmented controls: track `rule-06` radius 10 with 3px padding, active pill **solid brand-blue fill + white text** radius 8; inactive `bone-60`). Never fully round (avatars are the only circles). Selected choice pill/filter button: **solid `#2A78D6` fill, white text, no translucent blue and no blue outline-only state**.
- **Inputs** — height 36, radius 8, `1px rule-15` stroke, transparent fill, DM Sans 14, placeholder `bone-30`; focus ring `1px bone-30`. Search fields: fill `rule-02`, stroke `rule-10`, focus ring `brand-blue`.
- **Toggle** — 38×22 pill-shaped track (radius 34 is fine for the switch), off `rule-15`, on `brand-blue`, white 16px knob at 2px inset.

## Surfaces & data display
- **Cards** — flat mono: fill `surface` `#181817`, hairline `1px rule-10`, radius **12**, **no shadow**; nested blocks use `surface-strong`; optional header band `header-fill`.
- **Popups / menus** — fill `panel` `#2A2A28`, hairline `1px rule-12`, radius 12, shadow `0 4px 12px rgba(0,0,0,.3)`; dialogs radius 24, shadow `0 24px 60px rgba(0,0,0,.5)`. Only floating layers carry shadows.
- **Tables** — header cells are **sentence case, semibold (600), `bone-90`/ink — no header band, no ALL CAPS**. Chat tables: bottom hairline `1px rule-10` only, header 13px, cells 14px `bone-90`, no outer frame. Notes tables: `1px rule-12` outer frame, `bone-3` header fill, `rule-06` cell hairlines, cells `14px`, padding `9px 12px`. Numbers right-aligned; no radius.
- **Checklists** — notes: 18px square radius 5, `1.7px bone-30` border; checked = `brand-blue` fill + white tick, checked text `bone-60` struck through. Chat: 16px square radius 4 on `app-dark`; checked = `bone-100` tick, no fill, text stays ink.
- **Chat text** (for reference) — DM Sans `15px / 1.68`, max 650px column; headings inside chat replies are DM Sans semibold (21/17.5/16/15/14.5/14) — Crimson Text headings live in notes (H1 28 / H2 22 / H3 18, weight 500), page titles (38–40px) and documents.
- **Callouts / quotes** — blockquote: left border `2px rule-12/rule-15`, text `bone-70`; callout card: `surface`, hairline `rule-10`, radius 12, optional 3px blue or accent left bar (that bar may be the page's one accent moment); code blocks: `surface-strong`/`surface-nested` fill, `rule-06` hairline, radius 12, DM Mono 13px.
- **Status dots/tags** — 6px dots in tone colours (`success`, `warning`, `danger`, `brand-blue`, `purple`) before 12–13px medium labels.

## Headers, titles, footers (strict)
- **No decorative kicker/eyebrow above the title.** Start with the title (+ optional one muted deck line).
- **No duplicate titles** in header and footer. Running headers only on multi-page documents, single line, 11px `bone-60`, sentence case.
- Footer: normal flow (never absolute), 11px `bone-60`, one line, right-aligned `Page n / N`.
- Single-page pieces (posters, one-pagers): title + deck is enough; footer optional meta only.

## Do not
- No cream/paper light palettes, amber gradient orbs, glow shadows, neon, glassmorphism or gradient text for Flowr pieces.
- No serif bodies, no serif buttons/labels/tables; no DM Sans headings.
- No neutral buttons with black fills or visible strokes; no blue for decoration; no orange as a paint colour (accent is rare).
- No ALL-CAPS small headers or hype kickers; no fully-rounded pill buttons; no shadows on cards.
- No colour outside the token sheet; text lighter than `bone-60`.

## Document CSS recipe
```css
@page { size: A4; margin: 0; }
html, body { margin: 0; background: #141413; color: #eeeee8; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
body { font-family: 'DM Sans', system-ui, sans-serif; font-weight: 400; font-size: 16px; line-height: 1.55; letter-spacing: -0.005em; }
h1, h2, h3 { font-family: 'Crimson Text', Georgia, serif; font-weight: 500; letter-spacing: 0; }
h1 { font-size: 30px; line-height: 1.2; } h2 { font-size: 22px; line-height: 1.3; } h3 { font-size: 18px; }
.card { background: #181817; border: 1px solid rgba(233,233,226,.10); border-radius: 12px; padding: 16px 20px; }
.btn-primary { background: #2A78D6; color: #fff; border-radius: 8px; padding: 8px 16px; font-weight: 500; }
.btn-secondary { background: rgba(233,233,226,.10); color: #eeeee8; border-radius: 8px; padding: 8px 16px; font-weight: 500; border: 0; }
.sheet { width: 210mm; height: 297mm; padding: 18mm 18mm 12mm; box-sizing: border-box; background: #141413; overflow: hidden; display: flex; flex-direction: column; }
.sheet + .sheet { break-before: page; page-break-before: always; }
```

## Design pages (board) mapping
Same roles, canvas fontFamily mapping: display → `"serif"`, body → `"sans"`, mono → `"mono"`. `design_tokens` returns the live values; `add_components` is themed (primary button blue, secondary bone-10 no stroke, cards flat surface + hairline radius 12, pills radius 6–8, inputs radius 8 with rule-15 hairline). Backgrounds are a `ground` `#141413` rect covering the frame.
