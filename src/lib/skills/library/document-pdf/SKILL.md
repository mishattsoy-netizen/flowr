---
name: document-pdf
description: Use when the user wants a document, report, one-pager or printable file delivered as a PDF
bundle: core
source: bundled
version: 1
---

# PDF documents

Use this skill when the deliverable is a printable document: report, one-pager, resume, study handout, proposal, booklet. You build a print-ready HTML file, convert it locally to PDF and save it under `assets/`.

## Steps

1. **Clarify the brief** (only what is missing): purpose and audience, length (pages), paper size (A4 default), language, and whether there is a brand/style the user wants — a design system, see step 3.
2. **Content first.** Write the actual document text before layout. Structure: title, short summary, sections, tables for comparisons, conclusion or next steps.
3. **Design, if the design skills are available.** `read_skill('design-document')` for print layout rules, and `list_design_systems` / `read_design_system` for the user's colours and fonts (use tokens, never random hex values). If they are not available, keep it clean: one accent colour, two fonts, generous margins, numbered pages.
4. **Build one self-contained HTML file** in a folder inside the vault (e.g. `assets/documents/<slug>/document.html`): inline CSS, `@page { size: A4; margin: … }`, print styles, `page-break-*` where needed, no scripts, local images only. Keep the file in the vault so the user can edit or re-generate it later.
5. **Convert to PDF** with `run_command` (include a plain-language `description`):
   - Windows — Edge or Chrome, whichever exists, with absolute paths:
     `"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless --disable-gpu --print-to-pdf="<abs>.pdf" --no-pdf-header-footer "file:///<abs>.html"`
     (Chrome: `C:\Program Files\Google\Chrome\Application\chrome.exe`)
   - macOS — `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` with the same flags.
   - Linux — `chromium`, `google-chrome` or `wkhtmltopdf input.html output.pdf`.
   If a converter is missing or the command is blocked, deliver the HTML and say exactly what is missing — never claim a PDF exists without checking.
6. **Verify.** Confirm the PDF file exists and is non-empty (e.g. `ls -l`), then link it from a note if the user wants one: `[Title (PDF)](assets/…)` in a note created with `create_content`.
7. **Report.** Give the filename, page count if known, and one line on what is inside.

## Rules

- One HTML file per document; inline CSS; no JavaScript in print output.
- Without a design system: off-white paper, near-black text, one accent colour — never a wall of pure #000 or #fff.
- Long documents: write chapter by chapter into the HTML, not in one giant tool call.
- Never invent data, quotes or citations to fill a page.
