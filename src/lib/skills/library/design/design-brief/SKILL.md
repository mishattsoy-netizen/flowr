---
name: design-brief
description: Use when the visual request is vague or the user supplies a reference (screenshot, site, brand) — turn it into an art direction and a saved design system
bundle: design
source: bundled
version: 6
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Brief — From Vague Ask or Reference to Art Direction

A brief is five decisions made on purpose: audience, medium, three tone adjectives, constraints, and one deliberate bold move. When the user provides a reference (image, URL, brand name, screenshot), the brief also produces a **design system** extracted by role.

## When to Use

- The user says "make it look like this", attaches a screenshot/moodboard, or names a brand/site.
- The ask is vague ("make a nice deck / a stylish poster / a cool page") with no direction.
- You need to create or replace a design system (`create_design_system`).
- Not when a system is already installed and the user gave clear direction.

## The Iron Law

**Extract roles, not pixels.** A reference becomes a palette by role (ground/surface/ink/muted/rule/accent/status), a type pairing, a spacing rhythm and a mood — never a copy of one hex code or one screenshot crop.

## Rules

1. Look before deciding: for a reference image/site, list what you actually see — ground tone, accent hue(s), type pairing (serif/sans/mono), density, radius family, signature move.
2. Name the mood in three adjectives ("warm editorial, precise, calm") and note what to avoid.
3. Build tokens by role with light/dark values, a type scale, spacing steps and radii.
4. Save the system with `create_design_system` (slug, name, description, tokens, rules, optional `preview_html`); keep `rules` short and operational (palette roles, typography, layout, components, do/don't, voice).
5. If the reference matches an existing system closely, reuse it and say so instead of creating a near-duplicate.
6. State the bold move: the one place the design spends its attention (a huge numeral, a full-bleed photo, one accent bar).

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I'll just eyeball a similar palette." | Eyeballing gives the generic centre. Write the tokens. |
| "The screenshot has a specific gradient — I'll copy it exactly." | Copy the role (accent wash) not the literal gradient; generic gradients are banned. |
| "No need to save a system, it's one poster." | A saved system makes the next deliverable consistent in one tool call. |
| "I'll ask the user for the brand hex codes." | Extract from the reference; ask only if the reference is unusable. |

## Red flags

- Reference ignored; output uses the model's default look.
- Hex codes in output that exist only in your head, not in tokens.
- "Vibrant, modern, sleek" adjectives with no concrete decisions.
- Three different reference styles blended together.
- System created without a `## Do / Don't` section or without light/dark values.

## Process

1. Inspect the reference (image/link/brand): note ground, accent, type, density, radius, signature move.
2. Write the brief: audience, medium, 3 adjectives, constraints, bold move.
3. Define tokens: color roles (incl. dark), fonts, type scale, spacing, radii, shadows, motion.
4. Call `create_design_system`; then `read_design_system` it back and confirm the files.
5. Hand the chosen system to `design-workflow` for the actual deliverable.
