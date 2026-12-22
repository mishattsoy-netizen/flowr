# Chat formatting & rich markdown — scope (Slice 5h, next)

> Goal: make Flowr's assistant answers read like Claude's chat formatting — calm hierarchy, useful
> breathing room, restrained weights/headings and clean rich blocks — while staying inside Flowr's
> existing design system (bone palette, DM Sans / DM Mono, radius scale, no new colours or heavy chrome).
> Reference: user screenshots of Claude answers (the "Report on b4ne.vfx" response, the vacation
> guidance answer with numbered steps + fenced commands + source pills, and the dense technical answer
> with inline code + numbered lists).

## 1. Visual principles (what makes the reference feel good)

- **One reading column, clear rhythm.** Body ~15–15.5px with ~1.65 line-height; paragraphs separated by
  11–14px, not walls of text. Lists have 7–8px between items and 10–12px around the list.
- **Restrained hierarchy.** Mostly body text; headings only when they help scanning. At most three
  heading sizes in chat (h1/h2/h3), medium/semibold weights (500–600), never all-caps except tiny
  metadata labels. Avoid bolding whole paragraphs.
- **Quiet accents.** Links use the existing blue accent + underline offset; inline code is a small
  neutral pill (bone surface + DM Mono); source pills are tiny neutral pills, not loud badges.
- **Breathing room in rich blocks.** Tables, code blocks, dividers and blockquotes get consistent
  vertical margins (12–16px) and internal padding; never cram two blocks together.
- **No layout jump while streaming.** Rich elements render progressively without collapsing or
  changing width; code copy controls appear only when complete.

## 2. Markdown features to support / polish (`src/components/chat/ChatMarkdown.tsx`)

- [x] **Paragraphs & typography** — body font, line-height, spacing between paragraphs; keep paragraphs
      left aligned (already), break long words/links cleanly; italics for emphasis.
- [x] **Headings** — explicit h1/h2/h3 styles (e.g. 20px/600, 17px/600, 15.5px/600) with top spacing
      larger than bottom (e.g. 20px/8px); first heading in a message has no top margin; no all-caps.
- [x] **Bullet lists** — custom markers (small muted dot), 7–8px item gap, indent guides for nested
      lists, 8–10px left padding; bold lead-ins (`**Label:** text`) stay inline.
- [x] **Numbered lists** — tabular numbers, muted markers, same spacing as bullets; nested ordered/
      unordered mixing; multi-paragraph list items keep indent.
- [x] **Task lists** — GFM checkboxes styled with design tokens (optional if cheap).
- [x] **Inline code** — DM Mono 13px, compact neutral pill (`bone-6` bg, radius 5px, 1–2px 5px padding),
      no heavy border; wraps safely.
- [x] **Code blocks** — rounded container (`surface-nested`, subtle 1px `bone-8` border, radius 12px),
      DM Mono 13px / 1.6, horizontal scroll, 12–14px padding; optional language label top-left; **copy
      button top-right** (Copy → Check feedback, same pattern as existing message copy); streaming-safe
      (button only once the fence closes or block stops changing); nested scroll never traps page scroll.
- [x] **Tables** — horizontal-scroll wrapper with max-width, subtle row dividers (`bone-8`), 8–10px
      cell padding, left-aligned text by default, header slightly muted/medium; rounded outer frame;
      keep streaming safe.
- [x] **Links** — inline links use blue accent + underline with offset; hover brightens; external
      link cards stay for standalone/block links if useful, but prose links should stay inline.
- [x] **Web source pills** — small neutral pills after claims/links (e.g. `instagram`, `payhip`,
      `tiktok`, `github` style), showing source name/domain with subtle favicon or dot; support from
      web_search/extract results and plain markdown links where appropriate. Clicking opens externally
      through the existing link safety path; avoid turning every link into a pill.
- [x] **Underline** — support underline markdown/HTML safely (`<u>…</u>` / `<ins>…</ins>`) with a
      restricted sanitizer (allow only inline formatting tags: `u`, `ins`, `br`, `sub`, `sup`), styled
      with `text-decoration` + offset; never allow arbitrary raw HTML/scripts.
- [x] **Math symbols** — add KaTeX (free, MIT) with `remark-math` + `rehype-katex` + KaTeX CSS for
      `$inline$` and `$$block$$` math; check single-dollar false positives; fallback to plain unicode
      symbols when KaTeX fails; style display formulas centered with vertical breathing room and
      inline formulas matching body size. Document new deps in `ARCHITECTURE.md`.
- [x] **Dividers** — `hr` with 16–20px vertical margin, `bone-10` hairline.
- [x] **Blockquotes** — muted left rule (`bone-15`), 10–12px inner padding, muted text; no italic wall.
- [x] **Footnotes / definition lists** (nice-to-have) — only if cheap.

## 3. Source pills & link handling

- Research: current `ExternalLinkCard` vs inline links; define when a link renders as a source pill
  (e.g. links inside lists/sentences with a short label/domain from web tools, or explicit `flowr:`
  references stay vault pills).
- Pill anatomy: ~11.5px label, 4–6px horizontal padding, 4px radius, `bone-6` bg, muted text,
  favicon/dot optional, gap ~5px after sentence/item; never full white, no heavy borders.
- Keep vault object pills distinct from web source pills (icon + name + interaction).
- Security: external URLs go through existing safe-open logic; no `javascript:` links; sanitize raw
  HTML; add tests for link protocols and underline sanitization.

## 4. Implementation shape

- Split `ChatMarkdown.tsx` into focused renderers/components (paragraphs/lists, heading, inline code,
  code block with copy, table, hr, blockquote, link/source pill, math) while keeping one exported
  `ChatMarkdown({ text, className, streaming })`.
- Add deps (free, MIT): `remark-math`, `rehype-katex`, `katex` (CSS import), and either `rehype-raw` +
  `rehype-sanitize` with a strict allowlist or a tiny remark transform for `<u>`/`<ins>`.
- Keep streaming markdown preparation stable; avoid reflow of completed blocks; copy buttons mount
  after completion. Memoize heavy blocks if needed.
- Check all rendering uses existing tokens (`bone-*`, `surface-*`, `brand-blue`, `accent`); only DM
  Sans / DM Mono; no gradients, no bright white strokes, no new palette colours; nested radius rules.

## 5. Prompt guidance (so models format for this surface)

- Short headings only when they aid scanning (2–3 max for normal answers); no all-caps headings.
- Prefer short paragraphs + bullets for scannable facts; numbered lists for steps; tables for
  comparisons; inline code for commands/identifiers; fenced code with language for snippets.
- Cite web claims with links (source pills) and keep bold to short lead-ins, not whole paragraphs.
- Use LaTeX `$…$` / `$$…$$` for math; keep prose plain.

## 6. Tests & QA

- Component tests with fixtures: headings/paragraph rhythm, nested bullet/numbered lists, inline code,
  fenced code + copy button (copy state), language label, tables, links external/vault, source pills,
  underline/ins sanitization, KaTeX inline/block + failure fallback, hr/blockquote, streaming partial
  markdown.
- DOM/class assertions for typography/spacing and no raw HTML injection; verify copy writes clipboard
  and toggles feedback.
- Live visual QA against the reference screenshots at 1440 and narrow widths (sidebar open/closed):
  compare hierarchy, spacing, source pills, table scroll, code container copy button, math rendering.
- Confirm no flash/layout jump while streaming a long formatted answer (including tables/code/math).

## 7. Out of scope for Slice 5h

- Inline HTML/SVG widgets and interactive pages (Slice 5g).
- Syntax highlighting themes for code blocks (optional follow-up; copy container first).
- Editing artifacts/exporting markdown; Mermaid diagrams; LaTeX package management beyond KaTeX.


## 8. Implementation notes (landed)

- `ChatMarkdown.tsx` keeps the public surface; new `markdown/CodeBlock.tsx` (copy + fallback, streaming hides button) and `markdown/SourcePill.tsx` (bare source-name links → neutral pill) hold the rich blocks.
- Pipeline: `remarkGfm` + `remarkMath` → `rehypeRaw` → `rehypeSanitize` (strict tag allowlist, `flowr` href protocol added) → `rehypeKatex`; KaTeX CSS imported in `layout.tsx` with small `.flowr-md` overrides in `globals.css`.
- Source pills trigger only when link text has no spaces/dots and matches the hostname's base (`github`, `huggingface`, `instagram`); descriptive links stay underlined with the hover card; vault links remain `VaultRefPill`.
- Code copy uses clipboard API with an `execCommand('copy')` fallback; live verified copied state under granted clipboard permission.
- Live showcase verified: heading hierarchy, nested bullets/numbered list, table scroll wrapper, bash code block + copy button, source pill + underlined link, `<u>` underline, inline KaTeX, divider and blockquote at 684px reading column.
