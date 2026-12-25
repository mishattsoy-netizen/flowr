---
name: import-to-note
description: Use when the user wants to turn an Obsidian note, markdown/txt file, web article, HTML page, PDF or screenshot into a clean Flowr note
bundle: core
source: bundled
version: 1
---

# Import to Note

Use this skill when the user brings outside material into the vault: an Obsidian note, another markdown export, a `.txt` file, a web article, an HTML page, a PDF, or a screenshot they want saved as a readable note they can edit in Flowr.

**Core principle:** import means convert + clean + save as a real note — not a raw dump of the source markup. The clean note is the deliverable; the source format never leaks into it.

## When to Use

- "Import this Obsidian note", "turn this into a note", "save this article to my notes", "make a note from this PDF/screenshot".
- The user pastes raw markdown/HTML/text with wiki links, callouts, highlights, dataview or frontmatter and wants it in the vault.
- The user shares a `.md`, `.txt`, `.html` or `.pdf` file and asks to keep it in Flowr.

## When Not to Use

- The user just asks a question about the material — answer in chat, no note needed.
- The user wants a PDF, Word file or slides as the deliverable — use `document-pdf` or `document-office`.
- The material is already a Flowr note and the user wants small edits — use `update_content` or `edit_file` directly.

## The Iron Law

Every imported piece of content becomes ONE note in `notes/` created with `create_content` — never `write_file` under `notes/` (Flowr owns notes and rejects that), never a stray file in the vault root. The conversion is done by `convert_markdown` for markdown/Obsidian/HTML/plain text; the model's job is to gather the source, pick the right `from` dialect, create the note, then open it.

## Steps

1. **Get the source text.**
   - Obsidian note / other markdown / `.txt` pasted in chat: use the pasted text directly.
   - File already in the vault or an allowed folder (`assets/…`, absolute path): `read_file({ path })`. Markdown, HTML and text come back as text. Never read PDFs with `read_file` — it refuses binary files.
   - Web article or HTML page from the user's URL: `web_extract({ url })` returns readable Markdown/HTML; use that as the source.
   - PDF: if the user attached it in chat, the extracted text is already in the attachment manifest (and `read_attachment({ id | path })` re-reads it). If the PDF gives no text layer (scanned or image-only), say OCR is not available yet and ask for a text version — do not guess or invent contents.
   - Screenshot / image: if the active model can see images, read the content from the attachment and transcribe it. If the active model has no vision, say so plainly and ask for the text instead. Never invent what a screenshot shows.
2. **Convert with `convert_markdown`.** Call `convert_markdown({ content: <source text>, from: 'obsidian' | 'html' | 'plain' })` — `obsidian` for any markdown/Obsidian note (default), `html` for HTML markup, `plain` for `.txt`. The tool returns JSON `{ markdown, title?, tags, changes }`:
   - `[[Note|alias]]` becomes a Flowr note link when that note exists in the vault (plain text otherwise) — no dead wiki links left.
   - `![[img.png]]` becomes an image/asset link when the asset exists under `assets/`, otherwise plain text (tell the user about missing embeds listed in `changes`).
   - Callouts become blockquotes with a bold lead, `==highlight==` becomes bold, frontmatter becomes `title`/`tags` (never body text), inline `#tags` are collected as tags, dataview blocks are removed, H4–H6 are flattened to H3, `~sub~`/`^sup^` become plain text, footnotes become a numbered list.
   - Read `changes` — it lists what was converted and what could not be resolved; mention unresolved links/embeds to the user in one line.
3. **Keep the title and tags tidy.** Use `result.title` when present; otherwise a clear human title from the content (the first heading or the user's file name, without `.md`). Pass `result.tags` as the note tags (add an obvious one only if the user asked for it).
4. **Create the note with `create_content`.** `create_content({ title, content: result.markdown, tags })` (optionally `parent_path: 'notes/<Folder>'` when the user named a folder). Do not paste frontmatter into `content` — metadata goes through `title`/`tags`.
5. **Show it.** Open the new note in the pane with `open_in_split({ kind: 'note', path: <note path from the create result> })` so the user sees the result immediately, then reply with a short summary: what was imported, the note title as a `flowr:note/…` pill, how many links/embeds resolved, and anything dropped (dataview, missing embeds, OCR unavailable).
6. **Do not modify the source.** The original file, attachment or URL stays untouched; only the new note is written.

## Rules

- `convert_markdown` is deterministic text processing — the model never hand-rewrites links, embeds or markup it could have converted.
- Never put raw Obsidian/HTML syntax (walls of frontmatter, dataview, `[!note]` callouts, `[[Wiki]]` links, H4+ headings) into a note — Flowr notes support only H1–H3, bold/italic, lists, blockquotes, tables, code, `$…$` math and `flowr:` links.
- Scanned PDFs and image-only pages: say OCR is unavailable yet, do not fabricate text.
- Models without vision: say the screenshot can't be read by this model; ask for text or switch to a vision-capable model.
- One note per import; if the material is a multi-chapter document, ask whether to split or keep one long note.
- Keep the original title's meaning; don't rename it to something the user won't recognise.

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "I'll paste the raw markdown into create_content" | Raw Obsidian syntax (wikilinks, callouts, dataview, frontmatter) renders broken in Flowr. Run `convert_markdown` first. |
| "The PDF read failed, I'll guess the contents" | Never invent content. Say the PDF has no text layer (OCR unavailable) and ask for text. |
| "I'll write the note with write_file in notes/" | Flowr owns notes; `write_file` refuses `notes/`. Use `create_content`. |
| "The wiki links won't resolve, I'll leave them" | The converter already keeps them as plain text and reports them — mention the unresolved ones to the user in one line. |
| "I'll save the HTML source as a note" | HTML is not a note. Convert it with `from: 'html'` and create a Markdown note. |

## Red flags

- A note created from raw unconverted source text (visible `[[…]]`, `[!note]`, `TABLE file.mtime`, `===` or `---title:` lines).
- `write_file` called on a path under `notes/`.
- Text in the note that is not in the source (invented summaries are only allowed if clearly marked as an added summary and the user asked for it).
- An OCR claim for a scanned PDF or a described screenshot the model cannot see.
- No `open_in_split` after creating the note (the user wants to see it without asking).
