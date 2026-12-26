---
name: design-web
description: Use when building a coded page, landing page, app mockup or HTML invite — layout systems, responsive rules, CSS variables from design tokens, states, accessibility
bundle: design
source: bundled
version: 6
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Web — Coded Pages, Landings, App Mockups

You are building one self-contained HTML file (or repo code when asked) styled **only from the chosen design system's tokens** via CSS custom properties. Pair with `design-foundations`; run `design-audit` before delivery.

## When to Use

- Landing pages, marketing pages, app UI mockups, portfolios, HTML invites, documentation pages.
- Safe HTML email-style invitations that open locally.
- Not for data-heavy dashboards (`design-dashboard`) or printable PDFs (`design-document`).

## The Iron Law

**Tokens in `:root`, composition from a skeleton, states for every control.** No inline raw hex, no arbitrary px, no default browser styling left untouched. One primary action per view, one bold move per page.

## Rules

1. `:root { --… }` mirrors `tokens.css` (or tokens.json colors/fonts/scale); every rule uses `var(--…)`.
2. Layout skeleton (pick one, do not invent the default hero): **Split** (copy left, artifact/visual right), **Editorial stack** (label → display title → deck → rule → columns), **Bento** (2–3 sized tiles, one dominant), **Document** (nav rail + measure-capped column).
3. Type from the scale only; measure ≤ 75ch; display sizes at breakpoints via clamp() from scale steps.
4. Responsive: one breakpoint set (e.g. 720 / 1080), mobile-first single column, no horizontal scroll at 360px.
5. States: hover (paint only), focus-visible ring, active, disabled with reason; buttons at most 3 weights.
6. Semantic HTML (`header/main/section/footer`, real `button`, `a`, `label`); alt text on images; landmarks and headings in order.
7. Accessibility: contrast ≥ 4.5:1 text, visible focus, keyboard reachable, `prefers-reduced-motion` respected.
8. Performance/self-containment: inline CSS, system or embedded fonts, no external CDN dependencies; total file lean.
9. Images: one consistent style, sized boxes to avoid layout shift; no generic stock blobs.
10. After writing, open in the pane (`open_in_split`) and audit.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "Hardcoding a few colors is fine." | Then the system isn't followed and audit fails rule 94. |
| "Hero + three cards is standard." | It's the generic template; pick a skeleton and a bold move. |
| "I'll skip mobile, it's a desktop mock." | Rule 99: check at 360px; breakage shows immediately. |
| "Focus styles hurt the look." | Use `:focus-visible` accent ring; removing focus breaks a11y. |

## Red flags

- Raw hex/rgb values scattered in CSS; Tailwind default indigo or default fonts (Inter with no intent).
- Purple→blue gradient hero, glassmorphism, emoji icons, rounded-2xl on every card.
- No hover/focus states; two primary buttons; content touching page edges.
- Horizontal overflow at 360px; font-size < 12px UI text; lines > 75ch.

## Process

1. Read the design system + `design-foundations`; note palette roles, fonts, scale, radii.
2. Pick the skeleton and the bold move; sketch section order as a list (hierarchy tiers).
3. Write `:root` variables from `tokens.css`; build semantic layout HTML.
4. Style top-down: layout → type scale → spacing rhythm → surfaces/borders → color.
5. Add states, responsive breakpoints, reduced-motion guard.
6. Open in pane, run `design-audit`, fix, re-check at 360px and 1280px.


## Interactive widgets and pages (Flowr 5g)

- Inline visual in chat: `render_widget({ title, widget_code })` — SVG or HTML fragment, ≤ 100 000 chars.
- Saved interactive page: `create_page({ title, code })` (.page.html in the vault sidebar); edit with `update_page` find/replace edits, full rewrites need `base_version`; read with `read_page`.
- Both run in a sandboxed iframe with **no network**: use only CSS variables (`--text-primary`, `--text-secondary`, `--text-muted`, `--surface`, `--surface-2`, `--border`, `--accent`, `--danger`, `--success`, `--warning`, `--radius`, `--font-sans`, `--font-mono`) so light and dark both work; flat style, weights 400/500, sentence case, no emoji, no fixed positioning, no nested scrolling.
- Bridge: widgets get `sendPrompt(text)` + `openLink(url)`; pages get `page.storage.get/set/delete/list` and read-only `vault.notes.list/read`, `vault.tasks.list`, `vault.search`. Render bridge data with `textContent`, never `innerHTML`.
- Alternate short text, widget, text — never stack widgets back to back; the visual contains no prose answer.

- Images: load vault images with `const src = await vault.image('assets/photo.jpg'); img.src = src` — the sandbox has no network, so never use remote URLs. Design-system fonts are injected automatically; use the font-family names from `tokens.css`.
- Design options: render 2–3 options side by side in one widget/page and give each a button calling `sendPrompt('Use option A: <name>')`; then wait for the user's pick (pages: `sendPrompt` opens the chat and sends it).
