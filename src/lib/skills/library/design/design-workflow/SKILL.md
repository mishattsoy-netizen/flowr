---
name: design-workflow
description: Use when the user asks for any visual deliverable (page, dashboard, document, slide, poster, social image, diagram, mockup) — routes through system, brief, medium skill and audit
bundle: design
source: bundled
version: 10
vital: true
---

# Design Workflow — Router and Gates

Any visual deliverable goes through four gates — **system → brief → medium skill → audit** — and closes with a **learning gate** (feedback becomes taste memory via `design-curator`). Skipping a gate is how generic AI output happens. This skill is the router; read it first, then the named skills.

## When to Use

- The deliverable is visual: HTML page/mockup, dashboard, PDF/document, slide deck, poster/social image/carousel/thumbnail, diagram/architecture map, styled document.
- NOT for plain text answers, code-only tasks, data extraction or simple notes with no visual intent.

## The Iron Law

**No layout before system, no pixels before brief, no delivery before audit.** If a gate is skipped, stop and go back.

- **Never use `run_command` for document work** — no `copy`/`dir`/`findstr`/`powershell`/`node` checks: `design_check` re-reads the HTML fresh on every call (no caching — never copy the file to "force a fresh check"), fonts ship inside `design/<slug>/tokens.css` + `assets/fonts` (never search the disk for fonts), and `write_file`/`edit_file` update the file in place, `export_document` overwrites the target. Any shell call stalls the chat on an approval card and is unnecessary — use `search_files` for `$`/raw-TeX scans (`design_check` already scans for raw TeX).
## Rules

1. Pick a design system first: `list_design_systems` → `read_design_system`. Default is `flowr` (dark mono, v7: Crimson Text 500 headings, DM Sans 400 body/controls, DM Mono code/meta; local fonts in `tokens.css`; light variant via `.fr-light`); other shipped looks: `slate-modern` (OpenAI/Grok-style high-contrast sans + pills), `friendly-classic` (Chrome/Google-style friendly blue), `liquid-premium` (Apple-style frosted minimal), `dev-dark` (GitHub-style technical dark), `ledger` (Revolut-style black-and-white neobank/office), `trading-terminal` (TradingView-style dark market terminal for stocks/crypto/charts/P&L). Use the user's or default unless they ask for another. If the user supplies or points at a reference, run `design-brief` instead to extract a system.
2. Read `design-foundations` (100 golden rules + red-flag list) before making decisions; read the medium skill below.
3. Write the brief (`design-brief`): audience, medium, three tone adjectives, one deliberate bold move, reference.
4. Build with token values only; no raw hex/size/radius that isn't in `tokens.json`.
5. For any printable HTML/PDF output run `design_check({ html_path })` until `RESULT: PASS` (interactive pages are validated by `create_page` / `update_page` themselves — do NOT run design_check, run_command or edit_file on them), then run `design-audit` (red-flag pass, token compliance, contrast, real-size check) and fix every hit before delivering.
6. Open the result in the pane (`open_in_split`) and cite the file; report audit pass/fail honestly.
7. **Learning gate** (`design-curator`): after the user reacts — praise, correction, repeated edit, dissatisfaction — save/patch one durable taste note automatically (never wait for "remember this"); promote repeated corrections to hard preferences in the system Do/Don't.

Medium skills (read exactly the matching one, plus `design-foundations`):

| Deliverable | Skill |
|---|---|
| Every visual deliverable including PDFs | `design-foundations` (100 golden rules + red flags) |
| Interactive Page / inline chat widget (Flowr default) | `interactive-pages` first, then `design-web` / `design-dashboard` |
| Coded page, landing page, app mockup, HTML invite | `design-web` |
| Dashboard, KPI cards, charts, tables, interactive widget | `design-dashboard` |
| PDF/document/report/one-pager/study plan (print craft; mechanics in `document-pdf`) | `design-document` |
| Slide deck (`.pptx` mechanics in `document-office` / `export_document`) | `design-slides` |
| Editable Flowr design page / board: poster, mockup, UI board, wireframe the user keeps editing (canvas tools, `export_design_page`) | `design-pages` |
| Poster, flyer, social post, carousel, thumbnail as HTML/PDF | `design-graphics` |
| Diagram, flowchart, architecture, mind map | `design-diagram` |
| New/updated system, brand tokens, “make it look like this” | `design-system-builder`, `design-brief` |
| Feedback / corrections / tidying own content (taste memory, skills, systems, memories) | `design-curator` |

## Common rationalizations

| Excuse | Reality |
|---|---|
| "It's small, I'll skip the brief." | A poster has less room, not more tolerance. The brief is 3 lines. |
| "I know the system already." | Read it; defaults drift between turns. |
| "I'll audit after the user reacts." | Audit is part of building, not a follow-up. |
| "I'll remember their feedback next time." | Next time is a new context. Write the taste note now (`design-curator`). |
| "The user gave a screenshot, I'll just copy it." | Copy the structure via a saved system (palette by role, type pairing, spacing), not one-off values. |

## Red flags

- No `read_design_system` call before writing HTML/CSS/markdown-for-export.
- No brief sentence describing tone and focal point.
- First draft delivered without an audit pass.
- Output uses fonts/colors/sizes absent from the chosen system and unexplained.
- Final answer claims "designed" without opening or verifying the rendered result.

## Process

1. Route the ask: classify the medium and load the matching skill + `design-foundations`.
2. System gate: choose or extract the design system; note the default marker.
3. Brief gate: write audience, medium, 3 tone adjectives, one bold move.
4. Build gate: follow the medium skill's layout skeletons and component recipes; tokens only.
5. Audit gate: run `design_check` until PASS (HTML/PDF), then `design-audit`, fix hits, re-check at real size, then open and deliver.
6. Learning gate: capture the user's reaction as a durable taste note (`design-curator`); repeated correction → hard preference.
