---
name: document-pdf
description: Use when the user wants a document, report, one-pager or printable file delivered as a PDF
bundle: core
source: bundled
version: 2
---

# PDF Documents

Use this skill when the deliverable is a printable file: a report, one-pager, resume, study handout, proposal, booklet or whitepaper. Write the content first, design the page, build one self-contained HTML file in the vault, convert it locally, then prove the PDF exists with a file listing before reporting it.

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

3. **Design the page.** When the design skills are installed: `read_skill({ name: 'design-document' })` for print layout rules, then `list_design_systems` and `read_design_system` for the user's colours and fonts. Use the design tokens as CSS custom properties, never random hex values. When those skills or tools are unavailable, use the fallback: off-white paper, near-black text, one accent colour — never pure `#000` or `#fff` — two local font families, generous margins, numbered pages. Expected: a written list of paper, ink, accent, fonts, margins and page numbering, each colour traced to a token or the fallback.

4. **Write the content before any layout.** Order: title, short summary, sections, tables for comparisons, conclusion or next steps. Create no HTML until the text exists. Expected: complete text with no placeholders ("TODO", "[insert data]", "Lorem ipsum") and nothing invented; a section with no material is flagged to the user, not filled.

5. **Build one self-contained HTML file** at `assets/documents/<slug>/document.html` (lowercase, hyphenated, from the title: `q3-sales-report`) with `write_file({ path: 'assets/documents/<slug>/document.html', content: html })` — the HTML is a plain file, NOT a note: `create_content` only writes notes and will not create this file. Inline CSS only; `@page { size: A4; margin: 20mm 18mm; }` with the brief's paper size; print rules and page numbers; no `<script>`; local fonts and local images only (copy images into the folder with `copy_asset` from the asset library, or reference an existing vault path). Read `references/print-css.md` with `read_skill({ name: 'document-pdf', file: 'references/print-css.md' })` before writing the first `<style>`. Expected: `list_content` on `assets/documents/<slug>` shows `document.html`, and the page needs nothing from the network to render.

6. **Write long documents chapter by chapter.** `write_file` the head, CSS and opening `<body><main>` ending with a `<!-- next-chapter -->` marker; then one `edit_file({ path: 'assets/documents/<slug>/document.html', old: '<!-- next-chapter -->', new: '…one complete section…\n<!-- next-chapter -->' })` per chapter; the last edit replaces the marker with the closing `</main></body></html>`. Never paste a long document into one call. Expected: `read_content` shows the last chapter heading in the file before converting.

7. **Convert to PDF locally.** Get the folder's absolute path with `pwd` (`workdir` `assets/documents/<slug>`, `description`: "Show the full path of the document folder"). Expected: a path ending in the document folder. Then call `run_command` with that `workdir`, a plain-language `description` ("Convert the report HTML into a PDF file") and absolute paths for the HTML and PDF:

   - Windows, Edge: `"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless --disable-gpu --print-to-pdf="<abs>.pdf" --no-pdf-header-footer "file:///<abs>.html"`
   - Windows, Chrome when Edge is missing: `"C:\Program Files\Google\Chrome\Application\chrome.exe"` with the same flags
   - macOS: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` with the same flags
   - Linux: `chromium` or `google-chrome` with the same flags, or `wkhtmltopdf input.html output.pdf`

   Expected: exit code 0 and no error line; read any error before trying another converter. No converter installed or command denied by the approval policy: do not retry a denied command; deliver the HTML path, name the missing program and give the exact command the user can run. Never claim a PDF exists.

8. **Verify the PDF in the same turn.** `ls -l document.pdf` with `run_command` and `workdir` `assets/documents/<slug>` (`description`: "Check the PDF file exists and show its size"). Headless browsers can return before the file is written: list again before concluding anything. Measure pages only with a tool: `pdfinfo document.pdf` prints `Pages:`. Expected: a listing line with a size above zero, and a page count read or reported as "not measured". Missing or empty file: fix the command, convert again; do not write the report yet.

9. **Link from a note** when the user wants the document reachable from their notes: `create_content({ title: 'Q3 Sales Report', parent_path: '…', content: '[Q3 Sales Report (PDF)](assets/documents/q3-sales-report/document.pdf)' })`. Expected: the note exists and its link path matches the PDF on disk.

10. **Report.** Path and filename, page count if measured, size, one line on what is inside, and anything open: a defaulted brief item, a missing converter, a page count not measured.

## Rules

- Content before layout. No HTML file exists before the document text does.
- One HTML file per document inside `assets/documents/<slug>/`; inline CSS; no `<script>`; local fonts and images only.
- `@page { size: A4; margin: … }` with the brief's paper size; A4 when the brief is silent.
- Colours and fonts come from the design system tokens, or from the fallback palette when the design skills are unavailable. No random hex values; never pure `#000` or `#fff` for paper or ink.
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
| "The converter exited 0, so the PDF is there" | Exit 0 describes the process, not the file. List the folder and read the size. |
| "No Chrome here, so nothing can be done" | Deliver the HTML, name the missing program with the exact command. The user converts in one step. |
| "I will add plausible numbers so the page is not empty" | Invented figures read as facts. Report the thin section or ask; never pad. |
| "The design skills are not in my tool list, so no design step" | The fallback palette, two local fonts, margins and page numbers are still a design step. |
| "I will add a tiny script to number the pages" | No scripts, no remote fonts: the file prints offline from disk. Number pages with CSS `@page` rules. |
| "I will write the whole document in one big call" | Long calls fail or truncate with no recovery point. Chapter by chapter. |
| "The command was denied, I will try a close variant" | A denied command is not retried. Deliver the HTML and give the user the exact command. |
| "The HTML is only a build artefact, I will delete it" | It is the editable source; deleting it restarts the next change from the PDF. |

## Red flags

- An HTML or CSS line written before the text exists.
- "PDF created" with no listing and size from this turn.
- "TODO", "[insert data]" or "Lorem ipsum" in the HTML, or a figure, quote or citation that came from nowhere.
- `<script>`, a remote stylesheet or an `https://` image in the HTML.
- Random hex colours for a user who has a design system; pure `#000` or `#fff` for paper or ink.
- A long document pasted into one `write_file` call.
- "About six pages" with no `Pages:` line behind it.
- The HTML deleted after conversion.

## When stuck

| Problem | Move |
|---|---|
| No converter (Edge, Chrome, chromium, wkhtmltopdf) or `run_command` denied | Deliver the HTML, name the missing program and the exact one-line command. Never retry a denied command. |
| PDF is blank or nearly empty | `read_content` the HTML: text inside `<body>`? `@page` margins larger than the sheet? A `display: none` or `@media print` hide rule? Fix, convert, list. |
| Pages break through a table row, figure or heading | `break-inside: avoid` on the row or figure; `break-after: avoid` on headings; `thead { display: table-header-group; }`. |
| Background colours do not print | `print-color-adjust: exact` on the element that carries the background. |
| Page numbers missing in the PDF | `@page` margin boxes vary by engine. If the first PDF lacks them, drop that rule, navigate by section numbers, and say so in the report. |
| Design skills or design-system tools are not in the tool list | Use the fallback design and say plainly that it was used. |
| The brief contradicts itself (two pages, twelve sections) | One `ask_user` question: cut sections or run longer. Never drop content silently or shrink type. |

## Verification checklist

- [ ] Brief answered or defaulted: purpose and audience, pages, paper size (A4 default), language, brand or design system.
- [ ] Design decided before layout: design system tokens or the fallback palette, plus fonts, margins and page numbering.
- [ ] Text complete before layout: title, summary, sections, tables where things are compared, conclusion or next steps; no placeholders; nothing invented.
- [ ] One HTML file at `assets/documents/<slug>/document.html`: inline CSS, `@page` size and margins, print rules, no scripts, local fonts and images only.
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
