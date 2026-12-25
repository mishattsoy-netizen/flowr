---
name: document-office
description: Use when the user wants a Word document (.docx) or a slide deck (.pptx) delivered as a file
bundle: core
source: bundled
version: 1
---

# Word Documents and Slide Decks

Use this skill when the deliverable is an editable Word file (`.docx`) or a presentation (`.pptx`): a report to edit further, a letter, a proposal, a lecture deck, a pitch. Write the content as Markdown, export it with `export_document`, then prove the file exists before reporting it.

## When to Use

- The user asks for a Word document, `.docx`, "editable document", "in Word format".
- The user asks for slides, a presentation, a deck, `.pptx`, PowerPoint.
- The user wants a document they will keep editing in Word or PowerPoint.
- NOT for a fixed printable PDF — use `document-pdf` for that.

## The Iron Law

`export_document` is the ONLY way to make a `.docx` or `.pptx`. No `run_command`, no `pandoc`, no `libreoffice --convert-to`, no `python-docx`, no `pip install`, no `npm install`, no templates downloaded from the web. The tool builds the file in-process from Markdown with bundled libraries — nothing is installed on the user's computer.

## Process

1. **Get the content right first.** Write the full text before any formatting: title, short summary, sections in a sensible order, tables for comparisons, next steps. No placeholders ("TODO", "Lorem ipsum", "[insert data]") and nothing invented. If a section has no material, say so to the user instead of padding it.
2. **Write the Markdown source.**
   - `.docx`: `write_file({ path: 'assets/documents/<slug>/<name>.md', content: md })` — headings `#` `##` `###`, paragraphs, `- ` bullets, `1. ` numbered lists, `**bold**`, `*italic*`, `` `code` ``, `> quotes`, fenced code blocks, pipe tables (`| A | B |` with a `---` separator row), `---` rules.
   - `.pptx`: the same Markdown, read as slides — the first `# ` heading is the title slide (the next paragraph becomes its subtitle), every `## ` heading starts a new slide, `- ` lines are bullets on that slide, other lines are body text, a table becomes text rows. Keep 3–6 bullets per slide, each under ~12 words.
3. **Export with `export_document`.**
   - Word: `export_document({ format: 'docx', md_path: 'assets/documents/<slug>/<name>.md', out: 'assets/documents/<slug>/<name>.docx' })`.
   - Slides: `export_document({ format: 'pptx', md_path: 'assets/documents/<slug>/<name>.md', out: 'assets/documents/<slug>/<name>.pptx' })`.
   - Short content may go inline as `markdown: '…'` instead of `md_path`. `out` is vault-relative; the right extension is added when missing and an existing file is replaced.
   - Expected: the tool returns `Created assets/documents/<slug>/<name>.docx (DOCX, … KB)` (or `PPTX`) plus a `flowr:file` pill.
4. **Verify in the same turn.** `list_files({ path: 'assets/documents/<slug>' })` shows the source `.md` and the exported file with a non-zero size; the export tool already fails loudly when it cannot write the file. If it failed, read the error, fix the input and export again — never reach for a shell command.
5. **Show and cite.** Open the file beside the chat with `open_in_split({ kind: 'vault_file', path: 'assets/documents/<slug>/<name>.docx' })` (viewers that cannot preview Office files offer Open externally), and cite it in the answer as `[<name>.docx](flowr:file/assets/documents/<slug>/<name>.docx)`.
6. **Report.** File name and path, format, size, one line on what is inside, and anything open (a defaulted assumption, a slide that needs a figure).

## Rules

- Content first, formatting second — no export until the text is complete.
- One source `.md` per document, kept next to the export so later edits re-export cleanly.
- The `.md` source is a plain file under `assets/` (or `documents/`), not a note — `write_file` writes it; notes are for the user's own writing.
- Re-exporting replaces the old file; tell the user when you regenerated an existing document.
- Never promise Word styles the export does not set (custom themes, columns, track changes) — the export produces clean headings, body text, lists, tables and code.
- For a `.pptx`, a slide without bullets is fine (section title), a slide with a wall of text is not — split it.

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "Word needs a library — I'll `pip install python-docx`" | `export_document` builds `.docx` natively with bundled code. No installs, ever. |
| "Slides are easier with a converter" | `export_document({ format: 'pptx', … })` reads Markdown as slides. No converter, no `pandoc`, no LibreOffice. |
| "I'll skip the Markdown source and pass a huge inline string" | Inline works for short text; a file source survives edits and re-exports. Write the file. |
| "The export failed, I'll try a shell command instead" | Shell converters are not a fallback. Read the error, fix the input, export again. |
| "A few placeholder bullets are fine for now" | Placeholders ship as real gaps. Write real content or ask the user. |

## Red flags

- A `run_command` for `pandoc`, `libreoffice`, `python-docx`, `soffice` or any converter.
- Any `pip install` / `npm install` / download while making a document.
- "Created" with no file size from this turn and no file in `list_files`.
- The `.docx`/`.pptx` path not cited as a `flowr:file` pill.
- A deck slide with more than ~6 bullets or a paragraph pasted as bullets.
- The source `.md` deleted after export.

## When stuck

| Problem | Move |
| --- | --- |
| `export_document` returned an error | Read the message: wrong `format`, missing `md_path`/`markdown`, output inside a Flowr-managed folder (`notes/`, `tasks/`, …), or an unreadable source file. Fix that input and call it again. |
| The user wants a PDF instead | Use `document-pdf` (HTML → `export_document({ format: 'pdf', html_path, out })`). |
| Tables or code blocks render plain | The export keeps tables as tables and code as monospace lines; nested formatting inside cells is flattened — simplify the cell. |
| Output outside the vault was denied | The approval card was declined. Export inside the vault (`assets/documents/…`) or ask the user. |
