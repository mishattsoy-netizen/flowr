---
name: flowr-notes
description: Use when writing or editing a Flowr note, formatting Markdown or LaTeX, or linking vault items
bundle: core
source: bundled
version: 2
---

# Flowr notes

Use this skill when you create or edit a note in the vault, when you format Markdown or LaTeX for a note, or when a note or reply links to something in the vault. Flowr renders a fixed Markdown subset: only what this skill lists renders as intended.

**Core principle:** the note is the body you send plus the metadata Flowr writes. Your job is the body, in raw Markdown, from the supported list — anything outside it renders as literal text the user sees.

## When to Use

Use this skill when:

- creating a note with `create_content` — a summary, a plan, meeting notes, a research write-up, a checklist, a reference page;
- editing or extending an existing note with `update_content`;
- formatting Markdown or LaTeX that will live in a note — headings, lists, tables, code blocks, math;
- linking vault items (notes, canvases, folders, tasks, chats, brain files) from a note or from a chat reply;
- embedding an image, a video or another asset in a note.

## When Not to Use

- The deliverable is a PDF or Word file, not a note: use `document-pdf`.
- The request defines the note's shape: `study-plan` for a learning plan, `weekly-review` for the weekly review. Write their note bodies with this skill.
- You only need to read or answer from a note: use `read_content` and reply; this skill is for writing.
- The user wants a vault item removed: `delete_vault_items` takes the item and shows a confirmation card; there is nothing to format.
- The user did not ask for a note and the answer fits in a short reply: do not create a note nobody asked for.

## The Iron Law

```
THE BODY ONLY — RAW MARKDOWN FROM THE SUPPORTED LIST
```

- **Body only.** `content` is the note body. Never include YAML frontmatter — no `---` block, no `id:`, `title:` or `tags:` lines. Flowr writes id, title, tags and dates itself and strips pasted frontmatter, so a pasted block changes nothing and makes the note wrong at the source. Pass metadata through the tool's own arguments: `title`, `tags`, and `parent_path` (optional).
- **Supported list only.** Anything in the Not supported list below does not render. Do not use it and hope; use the closest supported form and tell the user what you used instead.

## Steps

1. **Find the destination.** If the user named an existing note, locate it with `search_content({query})` or `list_content({path, kind})`. If they named a folder, list it to see what is there. Expected: the exact vault path of the note you will edit, or the folder for the new note.
2. **Read before editing.** For an existing note, call `read_content({path})` and read the whole body. Change only the parts you were asked to change; keep every other part exactly as it was. Expected: you can name the section you will change and the sections you will leave untouched.
3. **Place a new note.** Pick the parent folder from what actually exists (`list_content({path: 'notes'})`, then a subfolder such as `notes/Projects`). Choose a title a person would search for. If two placements are equally plausible and it matters, ask one focused question with `ask_user` (2-5 options, never an "Other" option).
4. **Write the body in the supported subset.** Headings H1-H3 for structure, short paragraphs, bullets for lists, a pipe table only for a real comparison, fenced code blocks with a language label, math as `$…$` or on its own lines as `$$ … $$`. One idea per section. The title lives in `title`; the body does not need to repeat it as an H1. Expected: every construct you used appears in the Supported syntax section.
5. **Link the other items.** A web link is `[label](https://…)`. A vault item is a Flowr link whose text is the human title and never a path (table below). An image is `![alt](assets/name.png)`. Link instead of pasting a bare URL.
6. **Check every asset before you reference it.** Call `list_vault_assets({query})` for the file and confirm it exists. For a chat upload, find it with `list_assets` or `search_assets`, copy it into `assets/` with `copy_asset({id, dest})`, and reference the copied path. Expected: the exact path you will write in the note is what `list_vault_assets` returned; if it is not, do not reference it — say it is missing or ask the user.
7. **Save the note, then show it.** New note: `create_content({title, parent_path, tags, content})`. Existing note: `update_content({path, content})` with the full new body, or `update_content({path, append: true, content})` to add to the end. Right after saving, open it in the side pane with `open_in_split({ kind: 'note', path })` (use the path the tool returned) so the user sees the result without asking — unless they asked for another app or the note is already open. Expected: the tool returns the saved note's path; if it returns an error, read it and fix the call rather than repeating it.
8. **Confirm in one line.** Reply with a link carrying the note's title: `[Title](flowr:note/<vault path>)`. Print a bare path only when the user explicitly asks for one. If the content is long, say what the note covers instead of repeating it. Expected: the reply links the note by title and prints no path the user did not ask for.

## Supported syntax

- **Headings:** `#`, `##`, `###` only. H4-H6 are not separate heading sizes — they render as subheadings; use `###` with a bold lead line instead.
- **Text:** `**bold**`, `*italic*`, `**bold and *italic* together**`, `~~strikethrough~~`, `` `inline code` ``, `<u>underline</u>`, `<s>strike</s>`.
- **Colours:** Flowr text and background colours with `<span style="color:#…;background-color:…">text</span>`.
- **Lists:** bullet, numbered, dashed, and checklists (`- [ ]` / `- [x]`).
- **Blocks:** blockquotes (`>`), dividers (`---`), pipe tables, fenced code blocks.
- **Code blocks:** the language label is kept, but the editor renders plain monospace — no syntax highlighting.
- **Math:** `$…$` inline for short symbols; `$$ … $$` on its own lines for formulas, fractions and multi-step calculations.
- **Links and media:** `[label](https://…)` for the web, `![alt](assets/…)` for images, video embeds, Flowr links (below).
- **Paragraphs:** plain text separated by blank lines.

## Not supported

None of these render; never present them as working: `==highlight==`, subscript `H~2~O`, superscript `x^2^`, footnotes `[^1]`, callout markers `[!NOTE]` / `[!TIP]` / `[!WARNING]`, `<details>`, raw HTML blocks, H4-H6 as separate heading sizes, syntax highlighting.

If the user asks for an unsupported format, say plainly that Flowr notes do not support it and show the closest supported alternative:

| Asked for | Use instead |
|---|---|
| `==highlight==` | `**bold**`, or a colour span: `<span style="color:#…;background-color:…">text</span>` |
| `H~2~O`, `x^2^` | inline math `$H_2O$`, `$x^2$`, or plain text |
| footnotes `[^1]` | a numbered list under a final `## Notes` heading, or a labelled markdown link next to the claim |
| callouts `[!NOTE]` / `[!TIP]` / `[!WARNING]` | a blockquote with a bold lead word: `> **Note:** …` |
| `<details>` and raw HTML blocks | a `###` subheading with the detail beneath it |
| H4-H6 heading sizes | a `###` heading with a bold lead line on the next line |
| syntax highlighting | nothing to use — code blocks are plain monospace; the language label is kept |

## Vault links

Link vault objects with the `flowr:` scheme. The link text is the human title, never a path.

| Link to | Markdown |
|---|---|
| Note | `[Title](flowr:note/<vault path>)` |
| Canvas | `[Title](flowr:canvas/<vault path>)` |
| Folder | `[Title](flowr:folder/<vault path>)` |
| Task | `[Title](flowr:task/<task title>)` |
| Brain file | `[Title](flowr:brain/<path>)` |
| Chat | `[Title](flowr:chat/<chat path>)` |

- The title is the link text and the path is the target. Never swap them, and never write a path as the text.
- Task links use the task title, not a file path.
- A link to an item you have not located: find it first with `search_content`, `list_tasks` or `list_chats` instead of guessing a path.
- Print a path as plain text only when the user explicitly asks for one (for example `notes/new-note-2.md`).

## Images and files

- Check that an asset exists with `list_vault_assets({query})` before referencing it in a note. Never reference an image you have not confirmed.
- Copy a chat upload into `assets/` with `copy_asset({id, dest})` first, then use the copied path in the note: `![alt](assets/name.png)`.
- Use the real path: `![alt](assets/name.png)`. A path that is not in the vault is a broken image for the user.
- To inspect an upload before describing or embedding it, use `view_attachment` for an image and `read_attachment` for a document.
- `attach_asset` only when the user explicitly asks to send, reuse or attach a previously uploaded file; it is not for embedding an image in a note.

## Example

A note body passed as `content` — no frontmatter, no repeated title:

```markdown
## Summary
The rollout is **on track**. See the [Launch checklist](flowr:note/notes/Projects/launch.md).

## Decisions
1. Rebuild the index on save
2. Keep the old export until the beta

## Cost
The worst case grows like $O(n^2)$:

$$ T(n) = n^2 + 3n $$

> **Note:** figures come from the [Q3 report](https://example.com/q3).

## Files
![Index diagram](assets/index-diagram.png)
```

## Rules

- `content` is the note body only. Never YAML frontmatter: Flowr writes id, title, tags and dates itself and strips pasted frontmatter.
- Use only the supported subset. Never write `==highlight==`, `H~2~O`, `x^2^`, `[^1]`, `[!NOTE]` / `[!TIP]` / `[!WARNING]`, `<details>`, raw HTML blocks, or H4-H6 as heading sizes; headings are H1-H3 only.
- Write raw Markdown; never backslash-escape Markdown or LaTeX characters.
- Code blocks keep their language label and render as plain monospace; never promise syntax highlighting.
- Read a note with `read_content` before editing it with `update_content`. `update_content` replaces the body unless `append: true`; keep every part you were not asked to change.
- Link vault items with the `flowr:` scheme and the human title as the link text; never use a path as the link text. Print a path only when the user asks for one.
- Check an asset with `list_vault_assets` before referencing it; copy a chat upload to `assets/` with `copy_asset` before embedding it as `![alt](assets/name.png)`.
- To remove a note, call `delete_vault_items`: it only shows a confirmation card, so call it and end your turn. Never change, move or delete notes with `run_command` or a shell command.
- If the user asks for an unsupported format, say plainly that Flowr notes do not support it and show the closest supported alternative. Do not write it and hope.
- Do not invent Markdown features beyond the two lists; a construct not listed as supported is not supported.
- Changing several notes or sections: track the list with `update_plan`; if `update_plan` is not in the tool list, keep the checklist in the reply.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I will add frontmatter so the tags and date are set" | `content` is the body only. Flowr writes id, title, tags and dates and strips pasted frontmatter; pass `tags` as an argument instead. |
| "YAML at the top is harmless" | It is stripped, so it does nothing, and the source shows a block that looks like metadata. Never include it. |
| "The user asked for highlight, so `==text==` is fine" | It does not render. Say notes do not support it and use bold or a colour span. |
| "I escaped the asterisks so they show correctly" | Notes take raw Markdown; never backslash-escape. An escaped character shows the backslash. |
| "I will use the path as the link text so the target is clear" | The user reads titles. `flowr:` link text is the human title, never a path. |
| "I will print the path so the user can find the note" | A path goes in the reply only when the user asks for one. Link with the title. |
| "I read it earlier; I can rewrite it from memory" | `update_content` replaces the body. Read with `read_content` in this turn and keep every part you were not asked to change. |
| "I will send just the changed section" | That deletes the rest of the note. Send the full new body, or use `append: true` to add at the end. |
| "The image must be in `assets/`; I will reference it" | Check with `list_vault_assets` first. A chat upload needs `copy_asset` into `assets/` before `![alt](assets/name.png)` works. |
| "A language label means highlighting" | The label is kept; the editor renders plain monospace. Never promise highlighting. |
| "`####` is fine for a sub-point" | H1-H3 only; H4-H6 are not separate sizes. Use `###` and a bold lead line. |

## Red flags

- A `---` block, `id:`, `title:` or `tags:` line inside `content`.
- Backslash-escaped Markdown or LaTeX (`\*`, `\_`, `\#`).
- Anything from the Not supported list: `==…==`, `H~2~O`, `x^2^`, `[^1]`, `[!NOTE]` / `[!TIP]` / `[!WARNING]`, `<details>`, raw HTML blocks.
- `####` or deeper headings.
- A `flowr:` link whose text is a path, or whose target is a path you guessed.
- A bare vault path in the reply when the user did not ask for one.
- An image path in a note that `list_vault_assets` did not confirm, or a chat upload embedded without `copy_asset`.
- Promising syntax highlighting, or telling the user a code block is coloured.
- `update_content` without a `read_content` in this turn; a rewrite that dropped sections the user did not mention.
- `run_command` with `rm` or shell redirection to change, move or delete a note.
- An unsupported feature written anyway after the user asked for it.

## When stuck

| Problem | Move |
|---|---|
| The user asks for a format Flowr does not support | Say plainly that Flowr notes do not support it and offer the closest supported form from the table above. Do not write it anyway. |
| You do not know where the note belongs | `list_content({path: 'notes'})` to see the folders. If two destinations are equally plausible, ask once with `ask_user` (2-5 options). |
| You cannot find the note by its title | `search_content({query})` with words from the title, or `list_content({path, kind})` on the folder the user named. If several match, ask which one. |
| The asset is not in `list_vault_assets` | Do not reference it. Copy a chat upload with `copy_asset` first; if it is still absent, say it is missing and ask the user. |
| The edit is small and the note is long | Read the whole note, change only the named part, and send the full new body. Do not tidy other sections. |
| You need to add at the end | `update_content({path, append: true, content})`. Anything other than the end needs the full new body. |
| The note is growing too long | Split it under `##` and `###` headings, or into linked notes; keep one idea per section. |

## Verification

Before calling the note done:

- [ ] `content` contains no YAML frontmatter: no `---` block, no `id:`, `title:` or `tags:` lines.
- [ ] Every construct is in the supported list; nothing from the Not supported list appears.
- [ ] Headings are `#`, `##` or `###` only.
- [ ] Markdown and LaTeX are raw — no backslash escapes on Markdown characters.
- [ ] Code blocks carry a language label and nothing promises highlighting.
- [ ] Every vault link is `[Title](flowr:<kind>/<vault path>)` with a human title as the text and a target you located.
- [ ] Every image path was confirmed with `list_vault_assets`; chat uploads were copied to `assets/` with `copy_asset`.
- [ ] An edited note still has every part you were not asked to change, read with `read_content` in this turn.
- [ ] The reply links the note by title; a path appears only if the user asked for one.

If you cannot tick every box, the note is not ready — fix it before the user sees it.

## Related skills

- `deep-research` — writes one cited note; format its body with this skill.
- `study-plan` — writes a learning plan note.
- `weekly-review` — writes the weekly review note and updates tasks.
- `document-pdf` — when the deliverable is a PDF or Word file rather than a note.
