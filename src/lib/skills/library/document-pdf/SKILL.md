---
name: document-pdf
description: Use when the user wants a document, report, one-pager or printable file delivered as a PDF
bundle: core
source: bundled
version: 9
---

# PDF Documents

Use this skill when the deliverable is a printable file: a report, one-pager, resume, study handout, proposal, booklet or whitepaper. Write the content first, design the page, build one self-contained HTML file in the vault, export it with `export_document`, then prove the PDF exists before reporting it.

**Core principle:** a PDF is a rendered file, not a promise. Text is written before any layout exists, the HTML source stays in the vault as the editable original, and a PDF is reported only after a listing shows it, non-empty.

## When to Use

Use this skill when the user asks for:

- a document, report, one-pager, resume, handout, proposal, booklet or whitepaper "as a PDF", "printable", or "ready to print";
- a file that will be printed, emailed as an attachment, or shared as a fixed-layout page;
- an edit or second version of a document already under `assets/documents/<slug>/`.

## When Not to Use

- A note the user reads and edits in the vault: write it with `create_content` and stop.
- A slide deck, web page or spreadsheet the user edits in another app, or a file they will revise in a word processor: use that format's tool; a PDF is a fixed layout.
- A few lines of text: reply in chat.

## The Iron Law

```
NO PDF WITHOUT TEXT FIRST, ONE HTML SOURCE AND A FRESH FILE LISTING
```

- Inventing data, quotes, citations, statistics or references to fill a page is banned. A thin section is reported as thin or asked about — never padded.
- "The converter exited without an error" is not proof of a PDF. Only a listing that shows the file, non-empty, counts.

- **Never use `run_command` for document work** — no `copy`/`dir`/`findstr`/`powershell`/`node` checks: `design_check` re-reads the HTML fresh on every call (no caching — never copy the file to "force a fresh check"), fonts ship inside `design/<slug>/tokens.css` + `assets/fonts` (never search the disk for fonts), and `write_file`/`edit_file` update the file in place, `export_document` overwrites the target. Any shell call stalls the chat on an approval card and is unnecessary — use `search_files` for `$`/raw-TeX scans (`design_check` already scans for raw TeX).
## Steps

1. **Ask the brief in one call** — only what is missing: purpose and audience, length (pages), paper size (A4 default), language, brand or design system. Use `ask_user`, 2–5 options per question, no "Other" option; it ends the turn, so continue when the answers arrive.

   ```
   ask_user({ title: 'Brief for the document', questions: [
     { id: 'purpose', question: 'What is this document for, and who reads it?', type: 'text' },
     { id: 'pages', question: 'How long should it be?', type: 'single', options: [
       { label: '1–2 pages' }, { label: '4–6 pages' }, { label: '8–12 pages' }, { label: 'As long as the content needs' } ] },
     { id: 'paper', question: 'Paper size?', type: 'single', options: [
       { label: 'A4 (default)' }, { label: 'US Letter' }, { label: 'A5' } ] },
     { id: 'brand', question: 'Any brand or design system to follow?', type: 'single', options: [
       { label: 'My design system' }, { label: 'No brand, keep it clean' } ] },
   ]})
   ```

   Expected: every question answered, or an explicit default recorded: A4, the user's language, no brand means the fallback palette.

2. **Find the house style.** `list_files` on `assets/documents` and `search_files`/`list_content` for earlier reports and one-pagers; reuse their slug style, layout and design system rather than inventing a new look. Expected: an earlier document to match, or a stated decision to start fresh.

3. **Design the page.** Always read `design-foundations` + `design-document` before layout and use the chosen system's tokens (default: `flowr` light mono — Crimson headings 500, DM Sans body 400/strong 600, DM Mono 400, paper `#F2F2F0`; load the system's local `tokens.css` with `../../../design/<slug>/tokens.css` so fonts really load, never fallback Times/Arial/Segoe). When the design skills are installed: `read_skill({ name: 'design-document' })` for print layout rules, then `list_design_systems` and `read_design_system` for the user's colours and fonts. Use the design tokens as CSS custom properties, never random hex values. When those skills or tools are unavailable, use the fallback: off-white paper, near-black text, one accent colour — never pure `#000` or `#fff` — two local font families, generous margins, numbered pages. Expected: a written list of paper, ink, accent, fonts, margins and page numbering, each colour traced to a token or the fallback.

4. **Write the content before any layout.** Order: title, short summary, sections, tables for comparisons, conclusion or next steps. Create no HTML until the text exists. Expected: complete text with no placeholders ("TODO", "[insert data]", "Lorem ipsum") and nothing invented; a section with no material is flagged to the user, not filled.

5. **Build one self-contained HTML file** at `assets/documents/<slug>/document.html` (lowercase, hyphenated, from the title: `q3-sales-report`) with `write_file({ path: 'assets/documents/<slug>/document.html', content: html })` — the HTML is a plain file, NOT a note: `create_content` only writes notes and will not create this file. Inline CSS only; `@page { size: A4; margin: 20mm 18mm; }` with the brief's paper size; print rules and page numbers; no `<script>`; local fonts and local images only (copy images into the folder with `copy_asset` from the asset library, or reference an existing vault path). Read `references/print-css.md` with `read_skill({ name: 'document-pdf', file: 'references/print-css.md' })` before writing the first `<style>`. Expected: `list_files` on `assets/documents/<slug>` shows `document.html`, and the page needs nothing from the network to render.

6. **Write long documents chapter by chapter.** `write_file` the head, CSS and opening `<body><main>` ending with a `<!-- next-chapter -->` marker; then one `edit_file({ path: 'assets/documents/<slug>/document.html', old: '<!-- next-chapter -->', new: '…one complete section…\n<!-- next-chapter -->' })` per chapter; the last edit replaces the marker with the closing `</main></body></html>`. Never paste a long document into one call. Expected: `read_file` shows the last chapter heading in the file before exporting.

7. **Export the PDF with `export_document`.** `export_document({ format: 'pdf', html_path: 'assets/documents/<slug>/document.html', out: 'assets/documents/<slug>/document.pdf' })`. It renders the HTML locally with the browser already on the computer (Edge/Chrome) — NO converter commands, NO packages to install, NO python scripts. Never call `run_command` with `msedge`/`chrome --print-to-pdf`, `wkhtmltopdf`, `pandoc` or `libreoffice`, and never `pip install`/`npm install` anything for a PDF. Expected: the tool returns `Created assets/documents/<slug>/document.pdf (PDF, … KB)` plus a `flowr:file` pill. If it reports that no Chromium-based browser exists: do NOT install one — deliver the HTML path, say the PDF needs Edge or Chrome, and stop.

8. **Verify the PDF in the same turn.** `list_files({ path: 'assets/documents/<slug>' })` (or the size the export tool reported) to prove `document.pdf` exists with a size above zero; the export tool already failed loudly if it could not write the file. Expected: the listing shows both `document.html` and `document.pdf`. Missing or empty file: fix the HTML (missing local images, print rules), export again; do not write the report yet.

9. **Link from a note** when the user wants the document reachable from their notes: `create_content({ title: 'Q3 Sales Report', parent_path: '…', content: '[Q3 Sales Report (PDF)](assets/documents/q3-sales-report/document.pdf)' })`. Expected: the note exists and its link path matches the PDF on disk.

10. **Report.** Path and filename, size, one line on what is inside, and anything open: a defaulted brief item, a page count not measured. Open the PDF in the side pane with `open_in_split({ kind: 'vault_file', path: 'assets/documents/<slug>/document.pdf' })` so the user sees it at once.

## Rules

- Content before layout. No HTML file exists before the document text does.
- One HTML file per document inside `assets/documents/<slug>/`; inline CSS; no `<script>`; local fonts and images only.
- `@page { size: A4; margin: … }` with the brief's paper size; A4 when the brief is silent.
- Colours and fonts come from the design system tokens, or from the fallback palette when the design skills are unavailable. No random hex values; never pure `#000` or `#fff` for paper or ink.
- Never print TeX/LaTeX source (`$...$`, `\frac`, `\cdot`, `\in`, `\mathbb`, raw `^`) — not even inside `.math`/`code` spans: typeset formulas as HTML/CSS (italic Crimson variables, `·`/`−`/`∈`, `<sup>`/`<sub>`, real stacked fractions). Before export grep the HTML for `\` and `$` — 0 matches; check the PDF too.
- **Run `design_check({ html_path })` and get `RESULT: PASS` before every `export_document`** (and again after fixes): it measures sheet overflow/clipping, blank pages, footer clipping/overlap, fonts loaded, heading rules, hr placement, kicker above title, duplicate header/footer, table header alignment, LaTeX source, weights and line-height. Export only after PASS; after export verify page count and the last page bottom in the PDF.
- Fit has a concrete recipe: sheet flex column with `.sheet-body { flex:1 1 auto; min-height:0 }` + `.sheet-footer { flex:0 0 auto }`, `.sheet + .sheet { break-before: page }`, never `break-after` on the last sheet, never `min-height`, never absolute footer; sheet count === page count === promised pages.
- Dividers separate sections only: never an `hr` or border under a heading; space between sections 22–24px; never stack an `hr` next to another full-width border.
- Headers/titles: no kicker/eyebrow row above the H1; title + optional deck only; running header only on pages ≥2 if it splits useful parts (section name / section number), otherwise omit; never repeat the title in header and footer; footer in flow right-aligned `Page n / N` (or `Strana n / N`), no footer on a one-pager/cover.
- Weights: same as dark — body 400, headings 500, strong 600; never bolder in light; bold serif headings read chunky.
- Tables: 8px 12px padding, warm header fill `rgba(36,36,35,0.06)`, horizontal hairlines only, numeric `th.num` + `td.num` right-aligned tabular; no cool `#E9E9EC`; no triple framing.
- Accent: one accent moment per page; blue only for links/actions; red only danger.
- Light mono default: unless the user asks otherwise, use the `flowr` system (light paper `#F2F2F0`, Crimson Text headings 500, DM Sans body 400/strong 600, DM Mono code 400). Read `design-foundations` + `design-document` when installed and run the red-flag pass before export.
- Never invent data, quotes, citations, statistics or references. Never shrink type below about 9.5pt or inflate margins to hit a page count — report the real length.
- Long documents go chapter by chapter with `update_content({ path, append })`, never one giant call.
- Every `run_command` call carries a plain-language `description` and `workdir` `assets/documents/<slug>`, with absolute paths for the HTML and PDF inside the command. Non-interactive only.
- A denied command is not retried. A missing converter does not cancel delivery: hand over the HTML and say exactly what is missing.
- No PDF claim without a fresh listing: exists, non-empty, size read. "The command ran" is not evidence.
- The HTML stays in the vault as the editable source. After an edit, convert the same file again and verify again.
- Page count is reported only when measured; otherwise "not measured".
- Brief in one `ask_user` call: 1–6 questions, 2–5 options each, no "Other"; defaults only for what the user leaves open.
- Track a long build with `update_plan`; without it, keep the checklist in the reply.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "The user wants a PDF, so the layout matters most" | Half-written text laid out gives empty boxes. Write the text first; design styles finished content. |
| "export_document failed, I will run the browser/pip install myself" | Never: no converter commands and no installs for documents. Report the tool error (e.g. no Edge/Chrome) and deliver the HTML. |
| "No Chrome here, so I will pip install a PDF library" | `export_document` uses the browser already installed; if it reports none, deliver the HTML and name Edge/Chrome. Installing packages for a PDF is wrong. |
| "I will add plausible numbers so the page is not empty" | Invented figures read as facts. Report the thin section or ask; never pad. |
| "The design skills are not in my tool list, so no design step" | The fallback palette, two local fonts, margins and page numbers are still a design step. |
| "I will add a tiny script to number the pages" | No scripts, no remote fonts: the file prints offline from disk. Number pages with CSS `@page` rules. |
| "I will write the whole document in one big call" | Long calls fail or truncate with no recovery point. Chapter by chapter. |
| "The export failed, I will try a close variant with run_command" | Converter commands are not a fallback. Fix the HTML or report the export error. |
| "The HTML is only a build artefact, I will delete it" | It is the editable source; deleting it restarts the next change from the PDF. |

## Red flags

- An HTML or CSS line written before the text exists.
- "PDF created" with no size from this turn / no `document.pdf` in the `list_files` listing.
- "TODO", "[insert data]" or "Lorem ipsum" in the HTML, or a figure, quote or citation that came from nowhere.
- `<script>`, a remote stylesheet or an `https://` image in the HTML.
- Random hex colours for a user who has a design system; pure `#000` or `#fff` for paper or ink.
- A long document pasted into one `write_file` call.
- "About six pages" with no `Pages:` line behind it.
- The HTML deleted after conversion.
- A converter command (`msedge --print-to-pdf`, `wkhtmltopdf`, `pandoc`, `libreoffice`) or a `pip install` for a document.

## When stuck

| Problem | Move |
|---|---|
| `export_document` reports no Chromium-based browser | Do not install anything. Deliver the HTML path, tell the user PDF export needs Edge or Chrome, and stop. |
| PDF is blank or nearly empty | `read_file` the HTML: text inside `<body>`? `@page` margins larger than the sheet? A `display: none` or `@media print` hide rule? Fix and export again. |
| Pages break through a table row, figure or heading | `break-inside: avoid` on the row or figure; `break-after: avoid` on headings; `thead { display: table-header-group; }`. |
| Background colours do not print | `print-color-adjust: exact` on the element that carries the background. |
| Page numbers missing in the PDF | `@page` margin boxes vary by engine. If the first PDF lacks them, drop that rule, navigate by section numbers, and say so in the report. |
| Design skills or design-system tools are not in the tool list | Use the fallback design and say plainly that it was used. |
| The brief contradicts itself (two pages, twelve sections) | One `ask_user` question: cut sections or run longer. Never drop content silently or shrink type. |

## Verification checklist

- [ ] Brief answered or defaulted: purpose and audience, pages, paper size (A4 default), language, brand or design system.
- [ ] `design_check` returned PASS; sections separated by space/one hr — no rule under headings, no stacked rules; formulas typeset (no LaTeX); no blank/clipped pages or footers; fonts really loaded; no kicker above title, no duplicated header/footer; light mono default unless asked.
- [ ] Design decided before layout: design system tokens or the fallback palette, plus fonts, margins and page numbering.
- [ ] Text complete before layout: title, summary, sections, tables where things are compared, conclusion or next steps; no placeholders; nothing invented.
- [ ] One HTML file at `assets/documents/<slug>/document.html`: inline CSS, `@page` size and margins, print rules, no scripts, local fonts and images only.
- [ ] Exported with `export_document({ format: 'pdf', html_path, out })` — no converter command, no package install — and `document.pdf` appears in `list_files` with a non-zero size.
- [ ] Long document written chapter by chapter, closing tags appended last.
- [ ] Conversion run with `run_command`: absolute paths, plain-language `description`, `workdir` `assets/documents/<slug>`.
- [ ] Listing read in this turn: PDF exists, non-empty, size known.
- [ ] Page count measured with a tool, or reported as "not measured".
- [ ] HTML still in the vault, unchanged since conversion.
- [ ] Note link created if asked, its path matching the PDF; the report names the file, the page count and one line of contents.

If you cannot tick every box, the step was skipped. Go back to it before replying.

## Related skills

- `verification` — the listing and size check are the evidence behind every claim in the report.
- `design-document` — print layout rules, read before the design step when the design skills are installed.
- `writing-plans` and `executing-plans` — a long report planned and built chapter by chapter.
- `brainstorming` — when the user only knows they need "a document" and purpose is still open.
