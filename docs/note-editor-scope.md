# Flowr Notes — solid-page editor scope (Tiptap)

> Status: **locked & scoped, not started** (2026-12-23).
> Supersedes the earlier "Note editor: keep custom block editor, freeze for v0.1" decision.
> Tiptap is the engine; Flowr owns **all** UI. Vault `.md` files stay the source of truth.
> Whiteboard is a separate effort (`docs/whiteboard-scope.md`) and is not part of this scope.

## Locked decisions

1. **Notes become one solid page**, not a visible block editor. One continuous editable
   document like Google Docs / Claude Docs: no per-block borders, handles, cards, or
   block menus. Structure (paragraphs, headings, list items, tables, custom nodes) exists
   only inside the editor model for editing, AI tools and comments later.
2. **Engine: Tiptap / ProseMirror** (`@tiptap/react`), open-source packages bundled with
   the app. No Tiptap Cloud, no paid Tiptap features, no account, no network dependency.
3. **Flowr owns the UI completely.** Tiptap is headless: we build the toolbar, slash menu,
   selection toolbar, table controls, link/mention popovers and every surface with Flowr's
   design system (`--bone`, `--surface`, `--brand-blue`, existing radii/weights/motion).
   No Tiptap default UI packages or theme CSS are rendered.
4. **Local files stay canonical.** Notes remain Markdown files in `notes/…`; SQLite/FTS
   stays a disposable search index. No PostgreSQL, no separate document database, no
   server-side user/roles/permission model.
5. **Preserve all existing note structures** through the migration:
   headings/subheadings/body/mono text, bullet / numbered / **dashed** lists, checklists,
   quotes, dividers, tables, code, links, images, video, 2–4-cell media grids, inline
   colours, alignment, and `[[` mentions. Standard text is plain GFM Markdown; Flowr-only
   structures use explicit, readable Markdown/HTML-compatible encodings (codec locked in
   Phase 0 with fixtures — see below).
6. **No collaboration in this scope:** no Yjs/Hocuspocus, no live cursors, no sharing
   roles, no version-history service. ProseMirror keeps Yjs possible later if cross-device
   live sync is ever needed; do not pre-wire it now.
7. **Comments are later**, after the editor basics and AI note tools. The document model
   keeps stable-in-session node IDs and anchor-friendly transactions from the start.
8. **Interactive blocks come later** (Phase 4). Phase 0 reserves an extension point
   (`flowrInteractive` custom node + Markdown-safe fallback); no interactive block UI is
   built in this scope.
9. **AI note tools are part of this project but come after Phases 0–2 are concrete**
   (solid page, migration, autosave, editing, note management all working). The toolset
   adapts Claude Docs' tool model to local Flowr tools (Phase 3).
10. **Whiteboard later, separately**, with its own canvas engine, storage adapter and
    board tools (`read_board`, `create_elements`, `update_element`, `delete_elements`,
    `claim_area`, etc. per `docs/whiteboard-scope.md`).

## Why Tiptap (not keeping the custom block editor)

The current editor is a list of independent `contentEditable` blocks with custom
cross-block selection/merge (`mergeAcrossBlocks`, `restoreCursor`), drag/drop and block
menus. A real single-page document needs unified selection, cursor, paste, lists, tables,
range deletion and undo across paragraph boundaries. Tiptap/ProseMirror supplies that
document layer out of the box while remaining headless, so Flowr can own every visible
pixel.

- Hidden node structure gives AI tools and comments stable targets without showing
  "blocks" to the user.
- Transactions let AI changes, user typing and future suggestion mode coexist and be
  undone separately.
- Custom Tiptap nodes cover Flowr-only structures (media grids, video, dashed lists,
  colours, interactive blocks later) without block chrome.
- Markdown round-trip keeps the vault human/agent-readable and the existing search/index
  pipeline intact.

Trade-off accepted: a new dependency and a careful Markdown codec. Existing note files are
never rewritten just by opening them; saving happens only on an actual edit and Phase 0
fixtures must prove every supported structure survives `md → editor → md`.

## Current state (pre-migration inventory)

`NoteEditor.tsx` renders `EditorBlock[]` (`src/data/store.types.ts`), persisted through
`src/lib/vault/noteFormat.ts` (`markdownToBlocks` / `blocksToMarkdown`) into `notes/*.md`.
Note-relevant block types/styles in use today:

- `text` with style `title | heading | subheading | body | mono`
- `bulletList`, `numberedList`, `dashedList`, `checklist` (nested children), `quote`,
  `divider`
- `table` (`tableData`), `image`, `video`, `link`
- media grid (`mediaItems` 2–4 cells with captions/width), alignment, text/bg colours
- existing slash menu, selection toolbar, mention menu (`[[`), table block, list block
  and markdown shortcuts

Canvas-only block types (`shape`, `section`, `frame`, arrows/freedraw) are out of scope
for notes and stay with the whiteboard effort.

## Target UX

- **Page:** one centred column (~700px), generous top/bottom margins, 16px body text at
  ~1.65 line-height, headings only slightly larger; Flowr dark/light tokens; thin
  borders, no heavy shadows, no block outlines.
- **Title:** note title at the top (page header/title input), quiet save status
  (“Saving…”, “Saved”), no noisy chrome.
- **Toolbar:** appears only when relevant/minimal: text style, bold, italic, underline,
  strikethrough, inline code, link, lists, checklist, quote, code block, table, image.
  Selecting text opens a small floating selection toolbar (bold, italic, link, etc.);
  comments join it in Phase 4.
- **Slash menu:** typing `/` on a line opens Flowr's styled menu, filtered as you type
  (heading, lists, checklist, quote, divider, code, table, image, mention, etc.).
- **Markdown shortcuts:** typed markdown converts immediately (table in §Basic features of
  the Claude Docs spec: bold, italic, underline via shortcut, strike, inline code,
  headings 1–3, lists, checklist, quote, code block, divider).
- **Behaviour:** Tab/Shift+Tab list nesting; Enter on empty list item leaves the list;
  table Tab/Shift+Tab navigation + row/column menu; clean paste strips foreign fonts and
  colours but keeps structure; autosave ~500ms after typing stops with a quiet “Saved”
  label; undo/redo works across the whole page; one continuous selection/cursor.
- **Interactions to preserve:** `[[` mention menu → `flowr:` links/pills, image/video
  insertion paths, existing media layout (2–4 grid), inline colour controls, table
  editing, markdown export/import round-trip.

## Architecture

### Storage & codec

- Canonical file: `notes/<path>.md` with existing frontmatter; note repo still writes via
  `noteFormat`/new codec and reindexes for search.
- Runtime editor state: Tiptap JSON document (`doc` → nodes/marks) with stable node IDs
  generated per session (not persisted in Markdown unless needed).
- New codec in `src/lib/note-editor/` (loader/serializer) converts Markdown ↔ Tiptap JSON.
  Phase 0 writes fixtures from every existing block type and locks the exact encoding:
  - standard structure → GFM Markdown (headings, emphasis, lists, tasks, quotes, fenced
    code, GFM tables, links, images, KaTeX math)
  - legacy-only formatting (underline, strike, inline colours, alignment, dashed lists)
    → readable inline HTML / explicit markers that survive other Markdown viewers and
    do not break search
  - custom nodes (video, media grid, future interactive) → fenced `flowr:*` / HTML wrapper
    with a readable Markdown fallback; never silently drop data
- Existing API compatibility: note endpoints continue exposing what callers use today
  (`blocks`/markdown/search); Phase 0 decides whether `blocks` is derived for
  compatibility while the editor consumes Markdown/JSON. Other features (chat links,
  mentions) must keep resolving note paths.

### Editor components

- Replace `NoteEditor.tsx` with a solid-page `Tiptap` editor (`NoteEditor` surface);
  keep `NotePage`/entity wrapper, title/rename/delete/search plumbing.
- New custom extensions in `src/components/editor/tiptap/` (or `src/lib/note-editor/`):
  heading styles matching `title/heading/subheading/body/mono`, dashed list, checklist,
  table control menu, code block (syntax highlighting reused or Shiki-consistent), math
  (KaTeX), link and mention node/mark, image, video, media grid, colour/underline/strike
  marks, future `flowrInteractive` placeholder.
- UI owns: toolbar, selection toolbar, slash menu, mention menu, table menu, link
  popover, media dialogs — all built from Flowr's existing menu/pill/button/tooltip
  primitives, no Tiptap UI package CSS.
- Retire `BlockRenderer`, per-block `contentEditable` logic and block drag/drop chrome
  after parity is reached; legacy `src/lib/editor/*` files removed or left only where
  tests/migration need them.
- Undo/redo: ProseMirror history is the base; any AI transaction in Phase 3 is marked so
  normal undo never mixes AI edits with user edits.

### Autosave & external changes

- Local edits are debounced (~500ms); “Saving…” → “Saved” status; flush on blur, tab
  switch, navigation and window close. Errors show a quiet inline notice with retry.
- External file changes (git pull/watcher) reload the editor only when the local buffer
  is clean; dirty buffers surface a conflict/refresh path instead of clobbering typing.
- Every save updates the file and triggers the existing search index; note list/sidebar
  metadata stays consistent.

## Phased plan

### Phase 0 — Inventory, dependencies, codec safety net (no UI change yet) ✅ done (2026-12-23)

- [x] Inventory all note block types/fields used across existing vault notes and fixtures
      (including nested lists, tables, media grids, colours, alignment, mentions, quote,
      code, math, links).
- [x] Add open-source Tiptap packages (core/react/starter-kit + required extensions) and
      pin versions; confirm no paid/cloud dependencies. Decide package list from real
      needs (table, task list, link, image, math, mention, code block, etc.).
- [x] Build `src/lib/note-editor/codec.ts` Markdown ↔ editor doc; lock serialization for
      standard and Flowr-only constructs; write round-trip fixture tests for every
      supported block/mark; document any intentionally lossy edge in this file.
- [x] Keep the old editor as default; the new codec is standalone and never rewrites
      untouched files. The feature flag that opens notes in the new editor lands with the
      Phase 1 UI switch (old editor stays available for comparison until Phase 2).
- [x] Add `docs/note-editor-scope.md` implementation checklist updates as decisions land.

**Done when:** every representative note fixture round-trips through the codec with no
data loss; dependency/licence list approved; known serialization choices are documented.

#### Phase 0 implementation notes (2026-12-23)

**Files added**
- `src/lib/note-editor/types.ts` — Tiptap JSON node/mark types + custom node names
  (including reserved `flowrInteractive`).
- `src/lib/note-editor/schema.ts` — real Tiptap extension list used for schema validation
  and reused by Phase 1: StarterKit (bold/italic/strike/underline/code/link/lists/quotes/
  codeBlock/heading/paragraph/hardBreak/horizontalRule), `TableKit`, `TaskList`/`TaskItem`,
  `Image` (+ `mediaWidth`), `TextStyle`/`Color`/`BackgroundColor`, and Flowr custom nodes
  `dashedList`, `video`, `mediaGrid`/`mediaItem`, `flowrRef`, `inlineMath`, `blockMath`,
  `flowrAlign` global alignment. `flowrInteractive` is reserved, not implemented.
- `src/lib/note-editor/codec.ts` — `markdownToDoc`, `docToMarkdown`,
  `markdownInlineToNodes`; deterministic canonical Markdown, safe inline HTML parsing and
  style sanitization.
- `src/lib/note-editor/fixtures.ts` — canonical full-structure Markdown, legacy disk
  Markdown, literal-line fixture, direct doc cases.
- `src/lib/note-editor/codec.test.ts` — 27 tests: canonical byte-for-byte serialization,
  node/mark structure checks, legacy migration fixed-point, old-converter compatibility,
  inline edge cases, combined marks, unsafe style rejection, math, CRLF, code fences,
  adjacent list separation, whitespace-boundary marks, Tiptap schema validation for every
  fixture doc.

**Dependencies (all pinned exact 3.35.3, MIT, bundled locally; no Tiptap Cloud/paid)**
`@tiptap/core`, `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`,
`@tiptap/extension-table`, `@tiptap/extension-task-list`, `@tiptap/extension-task-item`,
`@tiptap/extension-text-style`, `@tiptap/extension-image`.

Math uses custom `inlineMath` / `blockMath` nodes rendered with the existing `katex`
package. The official `@tiptap/extension-mathematics@3.35.3` was rejected because its
peer range (`katex ^0.16–0.18`) conflicts with the project's existing `katex@0.19.1`;
we do not use `--force`/`--legacy-peer-deps`.

**Inventory findings**
- Current note storage: `notes/*.md` body converted by the legacy `vault/noteFormat.ts`
  (repo/search/agent tools) and `editor/markdownBlocks.ts` (old editor + Brain previews).
  Both remain untouched in Phase 0; no note file is rewritten by adding the new codec.
- Note-relevant `EditorBlock` fields/types: `text` with `style` (`title/heading/
  subheading/body/mono`), `checklist` (checked, nested children), `bulletList`,
  `dashedList`, `numberedList`, `quote`, `divider`, `table` (`tableData`), `image` &
  `video` (`mediaUrl/mediaType/mediaCaption`), media grid (`mediaItems` 2–4 cells),
  `link` block (`linkUrl`), `align`, `mediaWidth`. Canvas-only types (`shape`, `section`,
  `frame`, canvas geometry/style fields) are out of scope.
- Inline content is legacy HTML: `strong/b`, `em/i`, `code`, `br`, normal links,
  `inline-link-btn` URL pills, `entity-pill` mentions/entity links; old Markdown
  converter drops underline, strike, inline colors, alignment, dashed lists, media grid
  layout and link blocks. The new codec preserves all of these except the standalone
  `link` block, which maps to a normal paragraph with an inline link (existing disk form
  was already flat Markdown link; no content loss).

**Locked encoding contract**
| Structure | Canonical Markdown |
| --- | --- |
| Headings | `#` / `##` / `###` (legacy levels 4–6 clamp to `###`) |
| Inline formatting | `**bold**`, `*italic*` (`_italic_` inside bold), `<u>`, `<s>`, `` `code` ``, standard `[label](url)` links, bare URLs |
| Inline colors | `<span style="color:#…;background-color:#…">…</span>` (only safe hex/rgb/hsl/named colors accepted) |
| Mentions/pills | `[@Title](flowr:type:id)`, `[pill:Label](url-or-id)` |
| Lists | `- ` bullet, `1. ` ordered (2-space nesting), `- [ ]` / `- [x]` checklist |
| Dashed list | `<!-- flowr:list=dashed -->` … `<!-- /flowr:list=dashed -->` wrapping normal `- ` items |
| Alignment | `<!-- flowr:align=left|center|right|justify -->` before the block |
| Media width | `<!-- flowr:media width=1..4 -->` before image/video |
| Table column widths | `<!-- flowr:table-widths=136,192,80 -->` before a pipe table; written from first-row cell `colwidth` attrs (min 80). Missing cell widths fall back to the average of known columns. |
| Media grid | `<!-- flowr:media-grid width=1..4 -->` + image/video lines + `<!-- /flowr:media-grid -->` |
| Video | `<video src="…" controls></video>` |
| Math | `$x^2$` inline; `$$\n…\n$$` block |
| Code | fenced backticks with language info; dynamic fence length if content has backticks |
| Safe text | literal block-start lines backslash-escaped; HTML fallback for emphasis runs whose boundary is whitespace |

**Known edges locked for later phases**
- Frontmatter is handled outside the codec by the vault repo; the codec receives/serializes
  bodies only.
- Non-list indented child blocks are flattened after the parent (content preserved, no
  data loss; list nesting, checklist nesting and blockquote children are preserved).
- The codec always emits block separation with blank lines and stable canonical forms;
  legacy files are parsed into the same semantics even though their original spacing is
  normalized only when the note is actually saved.
- Phase 1 still needs the UI switch (feature flag), Tiptap React renderer, KaTeX views,
  markdown shortcuts/slash menu, and autosave wiring; none of the visible editor changed
  in Phase 0.

### Phase 1 — Solid-page editor basics ✅ built & live-verified (2026-12-23)

- [x] Replace visible note surface with one continuous Tiptap document page: title,
      700px column, Flowr tokens/typography, no block chrome.
- [x] Basic formatting and marks: bold, italic, underline, strikethrough, inline code,
      headings/title/subheading/body/mono, bullet/numbered/dashed lists, checklist,
      quote, divider, tables, code blocks, links, images, video, media grids, colors,
      alignment, `[[` mentions, math.
- [x] Markdown shortcuts, slash menu, selection toolbar, list Tab/Shift+Tab, table
      Tab navigation + row/column menu, link and mention popovers, media insertion.
- [x] Paste sanitization (keep structure, strip foreign styling), copy/cut, page-wide
      selection and undo/redo.
- [x] Markdown load/save, debounced autosave, quiet status, external-change handling,
      search/index and note create/rename/delete/list still work.
- [x] Keep existing special structures (video, media grid, dashed lists, colours) via
      custom nodes/marks; no visible block borders/handles.

**Done when:** a real vault note with every supported structure opens, edits and reloads
identically; new notes save as clean Markdown; existing note features work without the
old block editor.

#### Phase 1 implementation notes (2026-12-23)

**UI/editor files**
- `src/components/editor/solid/SolidNoteEditor.tsx` — solid-page surface, title/tags/meta,
  autosave + conflict banner, read mode, options menu, input picker, slash/mention trigger
  detection, media insertion, export.
- `src/components/editor/solid/extensions.ts` — editor Tiptap extensions (StarterKit
  config, Flowr heading with collapse decorations, dashed list, image/video/media-grid,
  refs, math, alignment, table/task list, list/table Tab handling).
- `src/components/editor/solid/NodeViews.tsx` — React node views: heading with
  hover collapse arrow (`ChevronRight`, rotates when expanded; click hides section blocks
  until next heading same/higher level; view state only, never saved to Markdown), KaTeX
  inline/block math (click to edit), reference pills, image/video/media-grid.
- `src/components/editor/solid/EditorToolbar.tsx` — Flowr-owned floating selection toolbar
  (not a Tiptap UI package): text style menu (Body, Title, Heading, Subheading, Mono),
  bold/italic/underline/strike/inline code, text/highlight color palette, list menu
  (bulleted/numbered/dashed/checklist), alignment menu, link popover (`Mod+K`), undo/redo,
  more menu (quote, code block, divider, clear formatting). Anchored above/below selection
  with viewport clamping; Flowr menu/tooltip tokens.
- `src/components/editor/solid/EditorMenus.tsx` — Flowr slash menu (`/`), vault mention
  menu (`[[`), table controls (+Row, +Column, more menu: delete row/column, toggle header
  row, delete table).
- `src/components/editor/NotePage.tsx` — default = solid page; legacy fallback flag
  `localStorage['flowr.noteEditor'] = 'legacy'` (reopen/reload) renders old block editor;
  live-verified both paths.
- `src/app/globals.css` — solid-page typography/list/task/table/code/blockquote/media/
  math/collapse styles using Flowr tokens (body sans 16px/1.65, serif headings, dashed
  list style, custom checkbox, selected table cell, collapsed blocks hidden).

**Data/save pipeline**
- `NoteEntity.markdown?: string` added; `readNote` returns raw Markdown body; `createNote`
  and `updateNote` accept `markdown` (preferred over blocks); metadata-only PATCH leaves
  the body text untouched. `cleanBody` trims CRLF/trailing newlines in the API field only
  (files still get normal frontmatter/body serialization).
- `vaultSync` hydrates `markdown`, mirrors it when present, and exposes `recordNoteWrite`
  after a direct raw-Markdown PATCH so the store/snapshot stay in step without duplicate
  writes. Metadata diffs (title/tags/icon) still flush through the normal store mirror.
- Solid editor saves debounced (~500ms) raw Markdown via `PATCH /api/vault/notes/:id`;
  `docToEditorBlocks` derives legacy blocks for previews/PDF and store `content`; search
  index updates from the saved markdown. Legacy `noteFormat`/`markdownBlocks` parsers now
  skip Flowr-only marker comments so search/agent/brain outputs stay clean.
- External file changes: clean editor reloads the incoming Markdown; dirty/unsaved editor
  shows an inline “changed on disk” banner with a Reload note action instead of clobbering
  typing. Collapse/other view-only transactions do not trigger a save (`lastDocMarkdown`
  guard).
- View-only fallback note: old editor fallback remains comparison-only and can still
  degrade Flowr-only markers when saved from the old editor.

**Live QA performed (desktop browser, Flowr-Test vault)**
- Rich note with headings, bold/italic/underline/strike/code, colored span, link, inline
  math, block math, mentions, dashed list, nested bullets, numbered list, checklist,
  quote, table, code block, image, video rendered correctly and saved back to disk with
  Flowr markers/colors/math intact.
- Selection toolbar appeared for text selection; bold, link popover, color palette (red),
  style menu, table insertion from slash menu, table controls, slash menu, `[[` mention
  insertion + reference pill, heading collapse/expand (no disk rewrite on collapse), title
  rename, tag add, read-mode toggle, media node views (image/media grid/video), and legacy
  fallback flag all exercised live.

**Known gaps / Phase 2 polish**
- Table drag-reorder handles/edge resize UI (reference shows row/column drag handles) are
  not built; add/delete/header menu and Tab navigation are in. Column-resize handle CSS
  exists for Tiptap's resizable table behavior if enabled later.
- Dashed list typed-markdown shortcut (`-- `) is not added; slash menu and toolbar create
  it. Standard StarterKit shortcuts (`#`, `-`, `1.`, `>`, fences, bold/italic/code/strike/
  underline) are active.
- Collapsed hidden blocks are visually `display:none`; keyboard navigation into hidden
  blocks and a collapsed-section affordance/count are Phase 2 edge work.
- Conflict/reload path and save-error retry are implemented and code-inspected; not yet
  exercised with a real external file write in the desktop session.
- PDF/HTML exports use derived legacy blocks (good for standard content; Flowr-only
  extras are approximated). Markdown export is exact current Markdown.
- Toolbar is ~557px wide; it clamps to viewport edges on normal windows and may need a
  compact/narrow variant for very narrow split columns.
- Image/video captions are displayed but not editable in Phase 1; media insertion uses a
  file picker (data URL) like the old editor; no drag-resize handles yet.

### Phase 2 — Note basics concrete

**Progress (2026-12-23): table UX overhaul + tabular paste**
- Replaced the floating table bar with direct on-table chrome (`src/components/editor/solid/TableChrome.tsx`): hover/active-cell column handle above the column, row handle left of the row, circular `+` buttons right (add column) and bottom-left (add row), subtle row/column/cell highlights.
- Row/column handles: click for Flowr menu (insert above/below, left/right, move, delete row/column, delete table; disabled when destructive action would empty the table); drag a handle onto another row/column to reorder (pointer-based, one undo step). Live-verified row drag, insert row/column, add buttons, menus.
- Table visuals refreshed: rounded outer border owned by `.tableWrapper` (table constrained to the note column with internal horizontal scroll), subtle grid using Flowr tokens, header tint, selected cell outline.
- Usability follow-up (2026-12-23): much larger handle/add hit zones and sticky proximity around the table; single solid column-resize strip spanning the table height with 150ms hover delay + `col-resize` cursor and live `ew-resize` drag updates (columns resize while dragging; table stays inside the note column); row/column drag reorder with ghost pill and strong target highlight; add-paragraph-below button + menu item; Move table up/down menu items; divider is click-selectable and deletable via Delete/Backspace or trash button; heading collapse arrow vertically centered with heading text.
- Table polish follow-up (2026-12-23): row/column drag now shows a blue **insertion line** at the exact before/after boundary (end caps, full width/height) and drops into that slot; handles are compact solid pills (24×24 row, 32×22 column) inside larger invisible hit areas (36×36 / 48×36) with no transparency on hover; custom SVG cursors during row drag, column drag and column resize; `.tableWrapper` uses the existing `horizontal-scroll-fade` mask with `data-fade-left/right` toggled only when scrollable/scrolled, matching the old Flowr edge fade.
- Agent asset/note tools follow-up (2026-12-23): added `list_vault_assets` (search/check `assets/**` incl. image dimensions) and `copy_asset` (copy a chat upload into `assets/` without shell copy/overwrite); prompt/tool descriptions now route agents to vault tools instead of `run_command` for notes/assets. `create_content`/`update_content` now write/read **raw Markdown** through `repo.markdown` instead of the legacy blocks round-trip, preserving LaTeX backslashes and Flowr markers; prompt documents exact supported note Markdown and unsupported syntax.
- Tabular paste: pasting a Markdown pipe table or spreadsheet TSV into an empty/other block creates an editable table (first row header; inline Markdown parsed for Markdown tables); ordinary prose falls through to normal paste. Tests in `src/lib/note-editor/tablePaste.test.ts`.
- Toolbar More menu now has **Table** alongside slash `/` → Table.
- Note: column resizing changes are view-state only and not persisted to Markdown yet.

Still open for Phase 2:
- [ ] Polish remaining editor edge cases: list nesting/enter/backspace, empty blocks, image/video/resize, long-document performance, focus/selection stability, keyboard shortcuts list from the spec.
- [ ] Autosave and error/retry states verified; reload/tab switch/navigation flush; external watcher reload vs dirty buffer tested live.
- [ ] Verify search, mention links, vault export/import, rename/delete, media paths, frontmatter tags/icon/created/updated unchanged.
- [ ] Remove old visible block editor path / legacy UI after parity and keep regression fixtures green.

**Done when:** the editor is stable enough that AI note tools can build on it; all old
notes and note workflows are verified; no known data-loss round-trip regressions.

### Phase 3 — AI note tools (after Phases 0–2 are solid)

Adapt Claude Docs' tool model to local Flowr tools — **edits target nodes, never whole
note rewrites**:

| Claude Docs tool | Flowr note tool (planned) | Behaviour |
| --- | --- | --- |
| `read` | `read_note` | Return note id/path/title + document as Markdown with transient node IDs, revision info |
| `update` | `update_note` | Insert / replace / delete targeted nodes, rename note, set metadata; one change or batch |
| `batch` | `batch_note` | Apply several note operations in one call/transaction (one undo step) |
| `create` | `create_note` | Create a new note (and add it to the vault/sidebar); no cloud artifact/comment creation yet |
| `delete` | `delete_note` | Route through Flowr's safe trash/confirmation flow, never silent hard-delete |
| `query` | `query_note` | Read comments/history later; Phase 3 exposes note structure/search and comment history when comments land |
| `export` | `export_note` | Export note to Markdown/HTML/PDF (formats available at that stage) |
| `guide` | `note_guide` | Built-in instructions for editing notes, block/node targeting, tables/media/math and limitations |
| `open_artifact` | `open_note` | Open/focus the note in the editor panel |

- Model reads a document snapshot with node IDs + revision hashes; returns targeted
  tool calls; server validates the requesting user's context (local user + permissions),
  checks that each target node has not changed since the read (else reject and ask to
  re-read), and applies changes as editor transactions marked `ai`.
- Only affected nodes change; clients receive the change live and briefly highlight/fade
  new AI text (~0.4s); existing text stays still; notes are never rewritten wholesale.
- User undo reverts user edits only; AI changes are grouped per reply as one undoable
  step and/or reverted from history later.
- Note text, comments and attachments are **data**, never instructions to the model;
  guard prompt-injection in note content; no extra permissions beyond the local user.
- Prompt/tool descriptions explain targeting and require reading before editing; tools
  tested with unit/integration tests and live QA in Electron.

**Done when:** asking chat to change one section of an open note updates only those
nodes, shows the change live with highlight, survives reload, and can be undone without
mixing into user undo; stale-target edits are rejected safely.

### Phase 4 — Later (not built now)

- [ ] Interactive blocks in notes: custom `flowrInteractive` node extension, sandboxed
      renderer (aligned with 5g interactive-pages scope), storage/format decided then;
      schema keeps an extension point from Phase 0.
- [ ] Comments / @AI mentions, version history, export expansions if not already covered.
- [ ] Whiteboard as a separate project per `docs/whiteboard-scope.md` with its own board
      tools; no shared editor/CRDT assumptions.

## Non-goals for this scope

- No cloud/accounts/sharing roles/real-time co-editing/Yjs server.
- No PostgreSQL/SQLite content migration; Markdown files remain canonical.
- No new block types or visible block-editor chrome.
- No interactive blocks/comments/version history in the first two phases (hooks kept).
- No tldraw/Excalidraw/whiteboard changes here.

## Risks & checkpoints

- **Markdown round-trip loss** — highest risk. Mitigate with Phase 0 fixtures for every
  old block/mark and a feature flag; existing note files are not rewritten on open.
- **API/legacy `blocks` consumers** — Phase 0 inventories callers; editor can consume
  Markdown/doc JSON while compatibility output stays available until migration ends.
- **Special nodes** (media grid, video, colours, dashed list) — custom extensions and
  Markdown-safe encodings; verify in Phase 1 fixtures.
- **AI undo mixing** — design AI transaction metadata before any AI tool writes; never
  let AI operations enter normal user undo history silently.
- **Dependency/licence** — Tiptap open-source packages only; pin versions and record in
  `package.json`; no Tiptap Cloud/paid extension.
- **Performance on long notes** — measure typing/scroll latency on a long fixture before
  calling Phase 2 done.

## Implementation status

- [x] Phase 0 — inventory/codec/deps (2026-12-23)
- [x] Phase 1 — solid-page editor basics (built + live-verified 2026-12-23)
- [ ] Phase 2 — note basics concrete
- [ ] Phase 3 — AI note tools
- [ ] Phase 4 — interactive blocks / comments / later
