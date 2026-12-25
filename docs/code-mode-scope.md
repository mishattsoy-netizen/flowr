# Code mode, files & app surface — scope (5m.7–5m.9)

Locked 2026-12-24. Builds on the split pane that already exists (tabs + browser preview). Order:
**5m.7 files/viewer/pills → 5m.8 code mode → 5m.9 import-to-note**, then 5q, 5n, 5o, 5p.

## 1. Split pane = work surface with a viewer registry

One `openTarget({ kind, path | name | url })` model; the right pane renders by kind:

| kind | viewer | editable |
|---|---|---|
| `note` | existing Tiptap editor | yes (same save rules as main pane) |
| `skill` | skill view: meta header (name, description, source badge, version, enabled, path) + rendered body + reference files list | only `source: user`; "Edit as my own" flips ownership after confirm |
| `markdown` | rendered read-only (other .md files) | no |
| `pdf` | embedded PDF viewer | no (view only; regenerate to change) |
| `html` | sandboxed iframe (no scripts by default) | text edit via `edit_file`/`write_file`; Reload button |
| `image` / `audio` / `video` | native viewers | no |
| `code` / `text` (incl. json, csv) | read-only monospace, line numbers; size cap ~2 MB → "open externally" | no (read-only in pane; Open in VS Code / default app) |
| `diff` | side-by-side / unified diff: vs git HEAD in a repo, else vs pre-edit snapshot saved by `write_file`/`edit_file` | no |
| `url` | existing browser tab (localhost preview etc.) | – |

Drop-in: dropping file(s) on the window/pane opens them in the pane; external files get "Save a copy to vault".

## 2. Tab rules (no mess)

1. **The right pane is a work surface, not a browser.** Tabs arrive only deliberately: chat pill, `open_in_split`, "Open in split", drag-drop, clicking a step line. Sidebar navigation stays in the main pane.
2. **Three tab classes**:
   - **Preview** — singleton, pinned, always first; a new URL replaces it inside (own back/forward).
   - **Normal tabs** — user-opened/pinned: notes, skills, files, diffs. Up to **6**.
   - **Focus tab (agent transient)** — one always-available tab that `open_in_split` and pill clicks reuse; it has its own history (back/forward). "Keep" (pin) turns it into a normal tab. An answer citing ten things never creates ten tabs.
3. **Dedupe** — opening a target already in a tab focuses that tab. The same note cannot live in both panes: opening it in the other pane focuses the existing tab instead of making a second editor.
4. **Cap + LRU** — beyond 6 normal tabs (+ Preview + Focus), opening closes the oldest unpinned, non-dirty, non-active normal tab. Pinned and dirty tabs are never auto-closed.
5. **Dirty state** — editable notes/skills show a dot; closing asks to confirm; LRU skips them.
6. **Overflow** — tab bar shows the first 4 tabs, the rest behind a `»N` menu (with pin/unpin, close, close all unpinned). Middle-click closes, right-click = context menu (Pin/Keep, Close, Close others, Copy path, Reveal in folder).
7. **Layout state is never a tab event**: split off/on, fullscreen, workspace switch and app restart keep the right pane's state:
   - split off = pane hidden, tabs kept; split on = the same tabs/active tab/width/dock come back;
   - fullscreen on your note = other pane hidden visually only; exiting restores exactly;
   - persisted per vault (tab list minus Focus, active tab, width, dock heights); targets that no longer exist are dropped silently on restore;
   - closing the chat clears the Focus tab; normal/preview tabs stay;
   - `open_in_split` / pill click while split is off turns the split on.
8. **Missing target** (file deleted, skill removed) → the tab shows a "missing" placeholder with close.

## 3. Code mode — one thread, two skins, right column gains a dock

- **Chat ↔ Code toggle** (preference, not data): Code renders the process as a compact technical log — prompt as header, lines like `Write src/x.tsx +534`, `Edit src/lib/a.ts +31 −4`, `Run npm test` with icon, monospace path, diffstat, expandable args/output, "Updated plan 4 items", elapsed time + tokens. The final answer stays normal readable Markdown. Regular mode = today's bubbles + status lines.
- **Code mode dock (updated 2026-12-25)** = two collapsible, resizable, remembered bottom rows of the workspace area under the columns — they span the full width of the main content (both split columns, or the single column/chat), not the right column. Each is its own card row:
  - `Terminal / Activity` — v1: the agent's command stream (command, live output, exit code); later a real interactive terminal (xterm + pty). ~35 % default height.
  - `Plan & Tasks` — 5m.6 plan checklist + running background jobs + delegated children (5p). ~15 % default. Collapsed header shows a summary (`Plan 2/5 · 1 running`); `×` hides the box; sizes/closes remembered per vault.
  - Dock exists only in Code mode; regular mode hides it and the pane is full height again. Right column default ~38 % (min 28 %, max 55 %).
- Preview = the existing browser tab pointed at the dev server (`run_command` background or `open_in_split { kind: 'url' }`).

## 4. Tools added (capability `app` on Default + Max)

- `open_in_split({ kind: 'note' | 'canvas' | 'skill' | 'vault_file' | 'file' | 'url' | 'diff', path? | name? | url?, pane?, keep? })` — opens in the split work surface (Focus tab unless `keep: true`); returns the opened state + a ready-made pill. `close_split`, `set_split({ mode: 'split' | 'single' })`.
- `read_file({ path })`, `write_file({ path, content, overwrite? })`, `edit_file({ path, old, new, all? })`, `list_files({ path?, depth? })` — any text file: vault-relative (`assets/…`, `skills/…`, `projects/…`) or absolute path under allowed roots. Caps: 40k chars read / 200 KB write / 20 files. Binary → error pointing to attachments. `overwrite: true` required for existing files; no delete tool for files.
- `run_command` — `workdir` allowed inside the vault **or** allowed roots; new `background: true` (returns a process id), `list_processes`, `stop_process(id)`.
- `convert_markdown({ content, from: 'obsidian' | 'html' | 'plain' })` → `{ markdown, changes[] }` (deterministic conversions for import-to-note).
- **Allowed roots** (`files.roots` in flowr.yaml, default: vault + home): outer paths → clear error. Writes outside the vault go through the approval card; reads never do.
- **Shell/file policy tiers** (wired into 5o): SAFE (never asks in Auto: reads, file edits inside the project, npm/pnpm/yarn test|run|build|lint, git status/diff/add/commit/log/branch, mkdir, tsc, dev servers) · ASK in Auto (outside roots, installs, curl|sh, git push, git reset --hard, checkout ., killing foreign processes, touching $HOME configs) · HARD blocked in every mode (disk/registry wipes, rm -rf outside project, shutdown, credential exfiltration).
- Session-scoped approval: the composer picker gets a "this chat" override sent with each chat request (`approvalMode`); resets on restart/chat switch; Settings stays the default; chip shows "(this chat)" when overriding.

## 5. Pills

- New flowr: link kinds: `flowr:skill/<slug>` → skill view; `flowr:file/<vault path>` → file viewer (icon by extension: pdf/html/image/video/audio/code/text/csv). Existing: note, canvas, folder, task, brain, chat.
- In chat, clicking a pill opens the target in the split pane (split turns on); Ctrl/⌘-click = main area. Outside chat unchanged.
- Every write tool returns a ready pill; prompt rule: cite created/referenced notes, skills and files as pills in the answer (link text = human title, never a path).
- Fix `document-pdf` + coding-bundle file steps to use the file tools (today `create_content` cannot write non-.md files).

## 6. Import-to-note (5m.9)

- Core skill `import-to-note`: Obsidian/other .md, .txt, article (web_extract), .html, PDF text layer → clean note in `notes/`; images/screenshots via vision (`view_attachment`) when the model has vision, else say so; scanned PDFs → say OCR isn't available yet.
- `convert_markdown` handles the mechanical part: `[[Target|alias]]` → flowr note link when the target exists (else plain text), `![[img.png]]` → asset copy + image syntax, callouts → blockquote with bold lead, `==x==` → colour span/bold, frontmatter → title/tags (never in body), `#tags` → tags, dataview blocks removed, H4–H6 → H3/bold, `~sub~`/`^sup^` → math or plain, footnotes → numbered list.

## 7. Acceptance

- 5m.7: toggle split off/on and fullscreen keep tabs; 6-tab cap + LRU; Focus tab replaced by pills; `flowr:skill`/`flowr:file` pills open the viewer; `write_file` creates a real `document.html`; PDF opens in the pane; document-pdf skill produces a PDF via the new tools.
- 5m.8: Code mode shows technical lines + dock; plan from 5m.6 in the dock; background dev server in Tasks + Preview tab on localhost; session approval override applies to one chat only.
- 5m.9: Obsidian note + screenshot + PDF each land as a clean editable note with the skill.
