---
name: Flowr
description: Flowr light mono — the default look for documents, PDFs and UI. Light paper, Crimson Text headings, DM Sans 400 body, DM Mono code, no decorative kickers or duplicate headers, footer in normal flow.
tags: [app, ui, flowr, document, default, light, mono]
source: bundled
default: true
version: 5
---

# Flowr — Light Mono (default)

## Identity
Flowr's light theme as a document: light paper ground, near-black ink, hairline rules at low black alpha, **Crimson headings at weight 500**, **DM Sans body at 400**, **DM Mono code**. This is the **default look for every PDF/document and any visual deliverable unless the user asks for something else**. Weights are the same as dark mode — never heavier: light paper already reads thinner and bold Crimson looks chunky. No gradients, no blur, no colored surfaces, no pure `#000`/`#FFF`.

## Palette roles (monochrome light)
- **ground / page** `#F2F2F0` — paper (never `#FFF`)
- **surface / card** `#F7F7F5` — cards, formula blocks, callouts, `pre`
- **header-fill** `rgba(36,36,35,0.06)` — table header band, inline code fill (warm neutral, NOT blue-grey)
- **ink** `#242423` — primary text (warm near-black)
- **bone-90** `#3A3A38` — table header text, strong labels
- **bone-70** `#5A5A58` — secondary text, deck, blockquotes
- **bone-60** `#6D6D6A` — captions/meta; **the lightest tone allowed for text** (contrast 4.5:1+)
- **rule-15** `rgba(0,0,0,0.15)` · **rule-12** `rgba(0,0,0,0.12)` · **rule-10** `rgba(0,0,0,0.10)` · **rule-06** `rgba(0,0,0,0.06)` — hairlines/fills (never text)
- **accent** `#E85A1F` — **one accent moment per page** (a single callout bar/label, a key numeral, or one rule). Not every box, not every heading number.
- **brand-blue** `#2A78D6` — **links, actions and focus only**; never static checkboxes or decoration
- **success / warning / danger** `#2E7D4F` / `#B26A00` / `#C0392B` — red is **danger only**
- Forbidden for text: `#9A9A97` or lighter (fails contrast) — use `#6D6D6A` minimum.

## Typography (same weights in light and dark — never bolder in light)
- **Headings — Crimson Text** (`'Crimson Text', Georgia, serif`), weight **500** (Crimson Text ships 400/600/700 faces — a 500 request resolves to the 400 regular; never request 600/700), color `ink`, margin-bottom `8px`, letter-spacing `-0.01em`
  - H1: `30px / 1.18` · H2: `21px / 1.26` · H3: `17px / 1.34`
  - Never bold 600/700 headings; bold Crimson reads chunky. No border-bottom under headings.
- **Body — DM Sans**, weight **400**, `16px / 1.5`, letter-spacing `-0.005em`, color `ink`
  - strong `600` (not 700), em italic, paragraph `margin: 0 0 10px`
  - links: `brand-blue`, underline offset `2.5px`
- **Code — DM Mono**, weight `400` (500 only in `pre` if needed)
  - inline `0.86em`, bg `rule-06`, border `1px rule-10`, radius `5px`, padding `1px 5px`
  - block: margin `12px 0`, padding `11px 14px`, bg `surface`, border `1px rule-12`, radius `12px`, `13px / 1.55`
- **Tables**: `14px / 1.5`, weight 400; header weight **500**, color `#3A3A38`
- Labels/meta (if used): `11px`, weight 500, letter-spacing `0.06em`, color `#6D6D6A` — labels only when they carry information (table headers, form labels, running header on later pages); **never an eyebrow/kicker above the main title**.
- Blockquote: margin `12px 0`, padding `2px 0 2px 14px`, left border `2px rule-15`, color `bone-70`
- Lists: margin `6px 0 10px`, padding-left `22px`; line-height `1.45`; `li + li { margin-top: 6px }`
- Horizontal rule: margin `24px 0`, `1px rule-12`

## Headers, titles, footers (strict)
- **No decorative kicker/eyebrow above the H1.** A document starts with its title (H1) and optionally one muted deck line. Never stack a small-caps meta row ("STUDENT EDITION · PERSONAL FINANCE") above the title.
- **No duplicate titles**: if the footer carries the document name, the running header must not repeat it. Same string in header and footer is forbidden.
- **Running header is optional and must earn its place**: use it only on pages ≥ 2 and only to split parts (left: short section name; right: section number or current topic). Never put "TITLE · DOC TYPE" plus a second "N-PAGE GUIDE" label on page 1. If nothing useful can go in the header, omit the header entirely.
- **Single-page documents**: no running header and no meta row; title (+ deck) is enough. Footer: only a page indicator if multi-page; a one-pager can omit the footer.
- **Footer (multi-page)**: single line, `11px`, `#6D6D6A`, right-aligned `Page n / N` (or Czech `Strana n / N`); left side optional short doc name only if the header doesn't already carry it. Cover page carries no footer/page number.
- **Footer is in normal flow, never `position:absolute`** (absolute footers collide with content and get clipped). Use the canonical sheet markup below.
- If the main title already says what the document is, don't add a subtitle, meta line or header repeating it.

## Page & footer recipe (canonical, avoids blank pages and clipped footers)
```css
@page { size: A4; margin: 0; }
html, body { margin: 0; background: #F2F2F0; color: #242423; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
body { font-family: 'DM Sans', system-ui, sans-serif; font-weight: 400; font-size: 16px; line-height: 1.5; letter-spacing: -0.005em; }
.sheet { width: 210mm; height: 297mm; padding: 18mm 18mm 12mm; box-sizing: border-box; background: #F2F2F0; overflow: hidden; display: flex; flex-direction: column; }
.sheet + .sheet { break-before: page; page-break-before: always; }   /* NEVER break-after: page */
.sheet-body { flex: 1 1 auto; min-height: 0; }                        /* all content lives here */
.sheet-footer { flex: 0 0 auto; margin-top: 10px; padding-top: 6px; border-top: 1px solid rgba(0,0,0,0.12); display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; color: #6D6D6A; }
```
The footer is the last flex child, so it always sits at the bottom inside the frame. `.sheet-body` must not overflow: `design_check` measures every sheet before export — zero overflow allowed (if it overflows, cut content or move a block to the next sheet; never let `overflow:hidden` swallow a paragraph, table row or the footer).

## Layout & spacing (tight, scannable, consistent)
- Spacing steps: 4 · 6 · 8 · 10 · 12 · 14 · 16 · 18 · 22 · 24 · 28. No pt/px mixing.
- Reading measure ≤ 75ch; body text column left-aligned; no forced centering of prose.
- Section rhythm (use one scheme, never additive): `h2 { margin: 22px 0 8px }`, `h3 { margin: 14px 0 6px }`, `p { margin: 0 0 10px }`. Because `.sheet-body` is a normal block (not the flex container), margins collapse naturally; if you put blocks in a flex/grid column, use `gap` and zero the margins so gaps don't double.
- **hr**: one hairline **between sections only** — `hr { margin: 24px 0 }`; never under a heading, never stacked within 24px of another full-width border (grid top border, another rule), and not as decoration on the cover/first block. When in doubt, omit the hr and separate with 24px space.
- Cards/callouts: `align-items: start` (never stretch empty space inside cards); padding `10px 14px`; surface `#F7F7F5`, border `1px rule-12`, radius `12px`; callout left bar `3px accent` **only if it is the page's single accent moment**.
- Formula block: surface `#F7F7F5`, border `1px rule-12`, radius `12px`, padding `10px 16px`, margin `10px 0 12px`, Crimson `20px`, centered, single weight; short equations stay on one line (`white-space: nowrap` on the equation or shrink to 18–19px); never split a symbol from its term onto an orphan line. Typeset math as HTML/CSS: italic serif variables, `·` `−` `∈` `ℕ` `…`, `<sup>`/`<sub>`, real stacked fractions — **never TeX/LaTeX source** (`$…$`, `\frac`, `\cdot`, `\in`, `\mathbb`, raw `^`), not even inside `.math`/`code` spans.
- Radii family: code/chip 5, callout/control 8, card 12, panel 16. No shadow on inline elements. Consistent paddings across sibling blocks.

## Tables (canonical)
- Wrapper: `margin: 14px 0; border: 1px solid rgba(0,0,0,0.12); border-radius: 0; overflow-x: auto;`
- `table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: 14px; line-height: 1.5; }`
- `th, td { padding: 8px 12px; vertical-align: top; text-align: left; border-bottom: 1px solid rgba(0,0,0,0.10); }` — horizontal hairlines only, **no vertical cell borders**, outer wrapper border only.
- `th { background: rgba(36,36,35,0.06); font-weight: 500; color: #3A3A38; }`; last row no bottom border.
- **Numeric columns**: add `class="num"` to BOTH `th` and `td` with `text-align: right; font-variant-numeric: tabular-nums;` — header must align with its numbers.
- Menu-style lists (prices/items): no grid box, no header fill — a single-column list with dotted leaders `Name ····· Price` (flex: name, dotted flex-1 border-bottom, price right, `white-space: nowrap`; use `&nbsp;` before `Kč`/units).

## Fonts (offline, always real Crimson/DM Sans/DM Mono)
This system ships the real font files in `design/flowr/assets/fonts/` and `design/flowr/tokens.css` declares `@font-face` for Crimson Text (400/600/700 upright + italic, latin + latin-ext), DM Sans and DM Mono plus all CSS variables. **Every HTML document must load them** — in `<head>`:
```html
<link rel="stylesheet" href="../../../design/flowr/tokens.css">
```
(relative path when the HTML is at `assets/documents/<slug>/document.html`; adjust `../` depth if saved elsewhere). Do not rely on Google Fonts links alone and never ship with fallback fonts: verify with `design_check` that Crimson Text and DM Sans loaded, and check the exported PDF embeds them.

## Component recipes
- **Table** — see above.
- **Callout**: surface, border `1px rule-12`, radius 8, padding `10px 14px`; label `12px` weight 500 accent sentence case (uppercase turns `0!` into `0I`); body `14.5px / 1.5` color `#3A3A38`.
- **Cards grid**: 2 columns, `gap: 12px`, `align-items: start`; card padding `10px 14px`; card title Crimson 17px (h3 `margin: 0 0 4px`), body 14px `#5A5A58`.
- **Metric/stat**: Crimson 26–30px numeral `line-height: 1`, label 11px 500 `#6D6D6A` sentence case, one line — don't split compound labels across two lines awkwardly.
- **Checklist**: 16–18px square radius 4, border `1.5px rule-15`; checked = ink fill with white tick (blue only if interactive in UI).

## Do / Don't
- Do default to this light mono system for PDFs; switch only when the user asks
- Do keep weights at 400 body / 500 headings / 600 strong (same as dark — never heavier in light)
- Do keep titles clean: H1 + optional deck, no kicker row, no duplicate title in header/footer
- Do put the footer in flow inside the sheet frame and prove zero overflow with `design_check`
- Do use Crimson for every heading, DM Sans for all non-code text, DM Mono for code only
- Do separate sections with space; one `hr` between sections at most; never underline headings
- Do typeset math as HTML/CSS — zero TeX commands or `$` in the output
- Don't use `#E9E9EC`/cool blue-greys for header fills, don't use red for anything but danger, don't use blue for non-interactive marks
- Don't use bold Crimson (600/700), don't use weights above 600, don't use `#9A9A97` for text

## Voice
Plain, direct, calm. Labels are nouns ("Plan & Tasks", "Terminal"); hints are one short sentence without exclamation marks. No filler adjectives, no meta intro that repeats the heading.
