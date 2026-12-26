---
name: Ledger
description: Modern neobank / office look — stark black and white, off-white surfaces, bold sans headings, black pill actions with one electric blue link accent, tabular numerals.
tags: [banking, office, black-white, minimal, sans, fintech]
source: bundled
version: 2
---

# Ledger — Black & White Banking

## Identity
Modern neobank and office documents: **black, white and one electric blue**. Off-white page, crisp white cards, near-black ink, bold tight sans headings (Revolut-style confidence), black pill primary actions, blue only for links and focus. Big contrast moments come from solid black summary bands with white numerals — no navy, no gold, no gradients. Precision matters: every number is tabular and lines up.

## Palette roles
- **ground** `#FCFCFC` — page canvas (near-white, never pure `#FFF`)
- **surface** `#FFFFFF` — cards, tables
- **sunken** `#F3F3F3` — code fills, table header band, inset rows
- **ink** `#0B0B0C` — primary text and black bands
- **inverse** `#FFFFFF` — text on black bands/buttons
- **muted** `#6B6B6B` — secondary text, captions (minimum tone for text)
- **hairline** `#E6E6E6` — borders and rules; **hairline-strong** `#D0D0D0`
- **blue** `#1F6BFF` — links, focus rings, selected marks only
- **success** `#0E9F6E` · **warn** `#B45309` · **danger** `#E02424` — numbers/status only

## Typography
- Headings: `'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif` — **weight 600/650**, tight tracking `-0.03em`: H1 `34px/1.12`, H2 `22px/1.22`, H3 `17px/1.3`, margin-bottom `8px`
- Body: same sans, weight **400**, `16px/1.5`, letter-spacing `-0.01em`; strong **600**; paragraph gap `10px`
- Display numerals / stats: weight 600, `font-variant-numeric: tabular-nums`, tight tracking
- Labels / table headers: `11px`, weight 600, letter-spacing `0.07em`, uppercase allowed for table headers/labels only (never above the title)
- Code: `'SF Mono', ui-monospace, Consolas, monospace` 400
- Scale: 11 · 12 · 13 · 14 · 16 · 17 · 20 · 22 · 26 · 34

## Layout & spacing
- A4 single column, 18mm margins, measure ≤ 78ch; spacing steps 4·6·8·10·12·14·16·18·22·24·28
- Body 16/1.5; paragraph gap 10px; h2 `22px 0 8px`, h3 `14px 0 6px`; section gap ~24px; `hr { margin: 24px 0 }` between sections only (never under a heading)
- Cards: white, 1px `#E6E6E6`, radius 16px, padding 12px 16px, `align-items: start` (no dead stretched space)
- **Black summary band**: `#0B0B0C` fill, white numbers (weight 600, 30–34px tabular), muted white labels (`rgba(255,255,255,0.65)`), radius 16px, padding 16px 18px — the single big-contrast moment per page
- Buttons: primary black pill (`#0B0B0C` fill, white text, radius 999px); secondary white pill with 1px `#D0D0D0` border; height 36px
- Focus: 2px `#1F6BFF` ring

## Tables & data
- Wrapper: 1px `#E6E6E6`, radius 0, `margin: 14px 0`, no fill
- Table `width:100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: 14px; line-height: 1.5`
- `th { background: #F3F3F3; font-size: 11px; font-weight: 600; letter-spacing: 0.07em; text-transform: uppercase; color: #6B6B6B; padding: 8px 12px; text-align: left; border-bottom: 1px solid #E6E6E6 }`
- `td { padding: 8px 12px; vertical-align: top; border-bottom: 1px solid #E6E6E6 }`; last row no border; horizontal lines only
- Numeric columns: `class="num"` on **both** `th` and `td`, right-aligned, `font-variant-numeric: tabular-nums`
- Deltas: `+6.4%` success, `−1.1%` danger, with an arrow/label — never color alone
- Code: inline `#F3F3F3` radius 5; blocks white with 1px `#E6E6E6` radius 12
- Callout: white card 1px `#E6E6E6` radius 12, optional 3px `#0B0B0C` left bar; blue only as a link inside text

## Headers, titles, footers
No kicker/eyebrow above the H1; title + optional one-line deck. Running header only pages ≥ 2 if it splits useful parts (section name / section number), otherwise omit; never repeat the title in header and footer; footer in normal flow (`.sheet-footer`), right `Page n / N`, 11px muted. One-pagers may omit the footer.

## Do / Don't
- Do keep it black/white: black summary bands and black pill buttons are the accent; blue only links/focus
- Do align every figure with tabular numerals
- Do use sans headings at 600 (never serif, never 700+)
- Don't use navy, gold, gradients, glows or pastel fills; no pure white page
- Don't underline headings or put rules under them; no kicker above the title
- Don't use blue for non-interactive marks; red/green only for negative/positive numbers or status

## Voice
Direct, confident, modern fintech. Short sentences, concrete nouns and numbers with units. No hype, no exclamation marks, no emoji.
