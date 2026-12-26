---
name: design-slides
description: Use when designing a presentation or slide deck — story arc, one idea per slide, slide layouts (title, statement, compare, data, quote), big type, speaker notes, PPTX/HTML export
bundle: design
source: bundled
version: 6
---

- **Never use `run_command` for design/document work** — no `findstr`/`dir`/`copy`/`powershell`/`node` checks. To scan generated HTML for leftover `$`/raw TeX, fonts or text, use `search_files` (or `read_file`); `design_check` already scans HTML/PDF source for raw TeX and reports it, re-reads the file fresh every call (never copy the file to "force a fresh check"), and fonts ship in `design/<slug>/tokens.css` + `assets/fonts` (never search the disk). `write_file`/`edit_file` update in place and `export_document` overwrites the target. Shell calls stall the chat on an approval card.

# Design Slides — Decks That Read From the Back Row

Slides are a projection medium: big type, one idea, strong contrast. Pair with `design-foundations`; mechanics: Markdown → `export_document({format:'pptx'})` or an HTML deck when visuals matter more than editability. Give each slide a layout archetype and a story arc.

## When to Use

- Presentations, pitches, talk decks, teaching decks, `.pptx` deliverables.
- HTML-only visually ambitious decks (when the user doesn't need PowerPoint editing).
- Not for documents (`design-document`) or social carousels (`design-graphics`).

## The Iron Law

**One idea per slide, stated as a sentence; the slide proves it visually.** Bullet walls and paragraphs are a failed deck — move detail into speaker notes.

## Rules

1. Story arc: Hook → Context → Problem → Idea → Proof (1–3 data slides) → Plan → Ask/Close; 1–2 slides per beat.
2. Layout archetypes: **Title** (big title + one-line subtitle), **Statement** (one sentence, 2/3 page), **Compare** (two columns with a divider), **Data** (one chart + headline takeaway), **Quote** (display italic + attribution), **Agenda** (numbered, sparse).
3. Titles are sentences ("Revenue doubled after the redesign"), not labels ("Revenue").
4. Type: display 32–54pt, body ≥ 18pt, ≤ 6 lines per slide; one type scale step per level.
5. Whitespace: ≥ 15% margin on every edge; max 2 content blocks per slide.
6. Color: ground + ink + one accent per deck; data slides use the chart palette rules (`design-foundations`).
7. Speaker notes carry the detail (what to say, timing, sources).
8. Icons/images: one consistent style; full-bleed image only on statement/quote slides, with a readable text overlay.
9. Consistency: same title position, same page number slot, same accent use across all slides.
10. Export: `.pptx` via `export_document` (editable); check text doesn't overflow placeholders; or HTML deck opened in pane.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "The deck needs all details on the slide." | Then it's a document. Notes carry detail. |
| "Bullets are quicker to write." | A statement slide is one line; rewrite the bullet. |
| "Every slide should look different." | Consistency is the system; vary only layout archetype. |
| "18pt is too big, I have more content." | Cut content. Projection legibility is a rule. |

## Red flags

- Bullet walls (≥ 7 bullets, sub-bullets), paragraphs on slides.
- Titles as bare labels; no takeaway sentence.
- Different fonts/colors/sizes per slide; accent color everywhere.
- Charts a back row can't read; 3+ charts on one slide.
- No story arc — topics ordered without a through-line.
- `.pptx` exported without checking overflow.

## Process

1. Read the design system + foundations; set pptx dimensions (16:9) or HTML deck grid.
2. Write the story arc as beats; turn each beat into one sentence-slide with an archetype label.
3. Draft all slides as outline (title sentence + block plan + speaker note).
4. Build: pptx markdown per slide or HTML sections; big type, one idea each.
5. Export/open, check 3 random slides at real 16:9 size for overflow and contrast.
6. Run `design-audit`; fix; deliver.
