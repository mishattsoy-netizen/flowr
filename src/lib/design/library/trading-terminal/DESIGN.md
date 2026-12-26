---
name: Trading Terminal
description: "Dark market-terminal look — TradingView-style #131722 canvas, #1E222D panels, teal/red up-down, dense tabular numerals, chart-first finance reports."
tags: [trading, stocks, crypto, charts, dark, terminal, finance, green-red]
source: bundled
version: 2
---

# Trading Terminal — Dark Charts & Markets

## Identity
A market terminal turned into a document: deep blue-black `#131722` canvas, `#1E222D` panels with `#2A2E39` hairlines, cool grey text, **teal `#26A69A` for up / red `#EF5350` for down**, and electric blue `#2962FF` only for links, focus and the primary action. Dense, precise, tabular. Built for stocks, crypto, P&L reports, watchlists, strategy notes and anything chart-driven — the numbers are the hero, decoration is zero.

## Palette roles
- **ground** `#131722` — terminal canvas
- **surface** `#1E222D` — panels, tables, code blocks
- **elevated** `#2A2E39` — table header band, hover/inset
- **border** `#2A2E39` — card borders, rules; **border-muted** `#1F2430` — row hairlines
- **ink** `#D1D4DC` — primary text (soft grey-white, never pure white)
- **muted** `#787B86` — secondary text (minimum text tone)
- **up / profit** `#26A69A` · **down / loss** `#EF5350` — numbers, deltas and chart series only
- **blue** `#2962FF` — links, focus rings, primary action only
- **amber** `#FF9800` — warning status / highlights
- Optional chart series colors: `#2962FF`, `#26A69A`, `#EF5350`, `#FF9800`, `#AB47BC`

## Typography
- Headings: `-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif` — weight **600**, tracking `-0.01em`: H1 `28px/1.2`, H2 `19px/1.3`, H3 `15px/1.38`, margin-bottom `6px`
- Body: same sans, weight **400**, `14px/1.5`; strong **600**; paragraph gap `9px`
- Numbers, tickers, prices, labels: `'SFMono-Regular', ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace` — `font-variant-numeric: tabular-nums`; table cells 12.5px/1.4
- Labels / table headers: `11px`, weight 500, letter-spacing `0.06em`, uppercase allowed for table headers and tickers only (never above the title)
- Scale: 10 · 11 · 12 · 12.5 · 13 · 14 · 15 · 19 · 24 · 28

## Layout & spacing
- A4 single column, 16mm margins, measure ≤ 84ch; compact density steps 4·6·8·10·12·16·20·24
- Body 14/1.5; paragraph gap 9px; h2 `20px 0 6px`, h3 `12px 0 5px`; section gap ~20px; `hr { margin: 20px 0 }` between sections only (never under a heading)
- Panels: `#1E222D`, 1px `#2A2E39`, radius 6px, padding 10px 14px, `align-items: start`
- Ticker strip / stat row: big mono numeral (26–30px, weight 600, tabular) with a colored delta `+2.41%` (up/down) and 11px muted uppercase label; 2–4 stats per strip, separated by 1px hairlines
- Buttons: primary `#2962FF` fill white text radius 4px; secondary `#2A2E39` fill `#D1D4DC` text radius 4px
- Focus: 2px `#2962FF` ring

## Tables & data
- Wrapper: 1px `#2A2E39`, radius 6px, `margin: 12px 0`, `overflow-x: auto`
- Table `width:100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: 12.5px; line-height: 1.45`
- `th { background: #2A2E39; font-family: mono; font-size: 11px; font-weight: 500; letter-spacing: 0.06em; text-transform: uppercase; color: #787B86; padding: 6px 10px; text-align: left }`
- `td { padding: 6px 10px; border-bottom: 1px solid #1F2430; vertical-align: top }`; last row no border; horizontal lines only; numeric cells mono, right-aligned `class="num"` on both `th` and `td`
- Deltas: ▲ green / ▼ red + value and sign; never color alone
- Charts (document representation): plot area on `#131722` inside a `#1E222D` panel, series in `#2962FF`/`#26A69A`/`#EF5350`, hairline grid `#1F2430`, no 3D, no rainbow, direct labels, units on axes; candlesticks green/red only for up/down
- Code: inline `#2A2E39` fill radius 4, `#D1D4DC` text; blocks `#1E222D` 1px `#2A2E39` radius 6, padding 10px 12px, 12.5px/1.55 mono
- Callout: panel `#1E222D`, 1px `#2A2E39`, left bar 3px `#2962FF` (note) or `#FF9800` (risk), radius 6px; label 11px uppercase muted

## Headers, titles, footers
No kicker/eyebrow above the H1; title + optional one-line deck (e.g. ticker and date: "NVDA · 2026-12-26"). Running header only pages ≥ 2 if it splits useful parts (section name / ticker), otherwise omit; never repeat the title in header and footer; footer in normal flow (`.sheet-footer`), right `Page n / N`, 11px `#787B86`. One-pagers may omit the footer.

## Do / Don't
- Do keep dark: `#131722` ground, `#1E222D` panels, hairline `#2A2E39`; no light backgrounds
- Do use teal/red only for up/down/profit/loss and chart series; blue only links/focus/primary action
- Do set every number in tabular mono and align right
- Don't use gold, gradients, glows, neon or pure white; don't round cards past 8px
- Don't underline headings or put rules under them; no kicker above the title
- Don't use rainbow pies or 3D charts; no decorative icons

## Voice
Terse, data-first trader tone. Numbers with units and signs; no hype, no exclamation marks, no emoji. Labels are nouns ("Position", "P&L", "Exposure").
