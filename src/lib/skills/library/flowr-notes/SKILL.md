---
name: flowr-notes
description: Use when writing or editing a Flowr note, formatting Markdown or LaTeX, or linking vault items
bundle: core
source: bundled
version: 1
---

# Writing Flowr notes

Use this skill whenever you create or edit a note in the vault (`create_content`, `update_content`) or format Markdown meant for a note. Flowr renders a fixed Markdown subset — use only what is listed here.

## How notes are written

- `create_content` takes `title`, optional `parent_path` (e.g. `notes/Projects`), `tags` and `content`.
- `update_content` takes the note path or id; `append: true` adds to the end, otherwise it replaces the body. Read the note first (`read_content`).
- `content` is the note **body only** — never include YAML frontmatter. Flowr writes id, title, tags and dates itself and strips pasted frontmatter.
- Write raw Markdown. Never backslash-escape Markdown or LaTeX characters.

## Supported syntax

- Headings: `#`, `##`, `###` only (H4–H6 are not separate styles — they render as subheadings).
- Text: `**bold**`, `*italic*`, `**bold and *italic* together**`, `~~strikethrough~~`, `` `inline code` ``, `<u>underline</u>`, `<s>strike</s>`.
- Colours: `<span style="color:#…;background-color:…">text</span>`.
- Lists: bullets, numbered, dashed and checklists (`- [ ]` / `- [x]`).
- Blocks: blockquotes (`>`), dividers (`---`), pipe tables, fenced code blocks.
- Code blocks: the language label is kept, but the editor renders plain monospace — never promise syntax highlighting.
- Math: `$…$` inline for short symbols; `$$ … $$` on its own lines for formulas, fractions and multi-step calculations.
- Links: `[label](https://…)` for the web; `![alt](assets/…)` for images; video embeds; Flowr links (below).

## Not supported

`==highlight==`, sub/superscript `H~2~O` / `x^2^`, footnotes `[^1]`, callout markers `[!NOTE]` / `[!TIP]` / `[!WARNING]`, `<details>`, raw HTML blocks, H4–H6 as separate heading sizes, syntax highlighting.
If the user asks for one of these, say plainly that Flowr notes do not support it and show the closest supported alternative.

## Vault links (chips)

Link vault objects with the `flowr:` scheme — the link text is the human title, never a path:

- note: `[Title](flowr:note/<vault path>)` · canvas: `[Title](flowr:canvas/<vault path>)`
- folder: `[Title](flowr:folder/<vault path>)` · task: `[Title](flowr:task/<task title>)`
- brain graph: `[Title](flowr:brain/<path>)` · chat: `[Title](flowr:chat/<chat path>)`

Print a path as plain text only when the user explicitly asks for it.

## Images and files

- Check that an asset exists with `list_vault_assets` before referencing it; copy a chat upload into `assets/` with `copy_asset`.
- Use the real path in the note: `![alt](assets/name.png)`.

## Rules

- Keep one idea per section; headings for structure, tables for comparisons, bullets for lists.
- When editing, keep the parts of the note you were not asked to change (including unknown frontmatter fields).
- After saving, confirm the outcome and cite the note path; if the content is long, summarize instead of repeating it.
