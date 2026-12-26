---
name: design-system-builder
description: Use when authoring or updating a design system in design/<slug>/ — tokens.json schema, tokens.css, typography pairing, component recipes, preview tile, light/dark
bundle: design
source: bundled
version: 6
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design System Builder — Authoring `design/<slug>/`

A design system is what things look like: tokens + rules. It lives in the vault at `design/<slug>/` (`DESIGN.md`, `tokens.json`, optional `tokens.css`, `preview.html`, `assets/`). This skill is the authoring standard; `design-brief` decides *what* the system should feel like.

## When to Use

- Creating a new system with `create_design_system` or editing one with `update_design_system`.
- Reviewing an existing system before using it (missing roles, vague rules).
- Not for one-off styling inside a deliverable — fix the system or add a note instead.

## The Iron Law

**Tokens by role, rules you can check.** Every color has a role (ground, surface, ink, muted, rule, accent, status), every size has a scale step, every radius belongs to one family — and the DESIGN.md rules must be specific enough that `design-audit` can verify them.

## Rules

1. `tokens.json` shape: `colors` (roles, warm/neutral ground, never pure white/black), `dark` overrides, `fonts` (display/body/mono stacks with fallbacks), `type_scale` (6–8 steps), `spacing` (4–8 steps from 4px), `radii` (one family), `shadows` (at most 2 steps), `motion` (duration + easing).
2. `tokens.css` mirrors the tokens as CSS custom properties with a short prefix and a `prefers-color-scheme: dark` block when dark values exist.
3. `DESIGN.md` body: Identity · Palette roles · Typography · Layout & grid · Component recipes · Do / Don't · Voice. Mention the one bold move.
4. Palette: 60/30/10 — neutral ground, one accent hue, semantic status colors; contrast-safe ink/muted on ground.
5. Radii: one family (e.g. 5/8/12/16/24); full-round only for dots/pills/avatars; state the concentric nesting rule.
6. `preview.html`: one self-contained file showing swatches, type samples, buttons, a card, a table row — the tile Plugins → Design renders.
7. Shipped systems (`editorial`, `flowr`) are read-only: save a copy under a new slug to change them (`create_design_system`).

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I'll put the six hex codes directly in the page." | Then nothing is reusable and the audit fails. Roles in tokens. |
| "A 40-step type scale is flexible." | More options = no scale. Six to eight steps. |
| "Dark mode is just inverted colors." | Dark needs warmer surfaces and lower accent chroma (rule 54). |
| "Rules can be short — the model will figure it out." | Write operational rules (recipes + do/don't) or the system is decoration. |

## Red flags

- Colors without role names; raw hexes inside rules.
- More than one accent hue or a banned gradient in the palette.
- No `tokens.css` or `preview.html` when the system is intended for HTML outputs.
- Three or more font families; type scale with arbitrary values.
- Do/Don't section absent or containing only adjectives ("modern, clean").

## Process

1. Read the brief / reference; pick ground tone, accent hue, type pairing, density, radius family.
2. Draft `tokens.json` and check each color by role, light + dark.
3. Write `tokens.css` from the tokens (same names, prefixed).
4. Write DESIGN.md sections with concrete recipes (callout, button, card, stat, table).
5. Build `preview.html` from the tokens only; render it, look at it, fix contrast/spacing.
6. Call `create_design_system`, read it back, and tell the user where the files live.
