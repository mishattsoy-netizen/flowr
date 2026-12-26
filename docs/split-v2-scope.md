# Split v2 scope (chat as a pane, multi-tool columns)

> Status: **in progress** (2026-12-23) — slices 5l.1–5l.4 + 5l.6 built (chat pane, lock/header, history popup, column picker + launcher, browser pane). Remaining: terminal (5l.5). Supersedes the current "split = two entity columns + global tab strip + sidebar chat list" model.
> Goal: chat becomes a first-class **pane** that lives beside whatever you are doing; split becomes a two-slot multi-tool workspace (pages, chat, terminal, browser, launcher) without navigation turning into a mess.

## Decisions (locked with the user)

### 1. Model: two slots, one tool each

- Max two columns. **Keep current 50/50 sizing** and divider drag; fullscreen = maximize a column (state, not a third mode).
- A slot holds one **tool**: `Chat` (a chat session) · `Page` (note / canvas) · `Terminal` · `Browser` · `Launcher` (empty state).
- Hard rules only where it is nonsense: **no chat beside chat**, **no same note twice**. Everything else is allowed (note | note, note | canvas, chat | anything, terminal | anything).
- No "X forbids Y" pairing rules — the launcher only *ranks* sensible combinations.
- **Swap button kept** in each column header.

### 2. Column header (split mode)

Each column header: `title · back/forward · picker (+ popup) · swap ⇄ · lock 🔒`.

- **Picker / "+" popup** lists: open strip items (pages), plus **Browser**, **Terminal**, **Launcher** (bare/empty column — included; harmless, lets you clear a column).
- Chat panes use the **chat header** (same header as fullscreen chat: title, model pill, history, new chat, temp, export, expand) — chat always has its own header in both modes.

### 3. Lock (= pin a column)

- **Radio-style**: locking a column pins it; only one column can be locked (locking one unpins the other). Locked column ignores sidebar clicks and picker replacements; the **other column is the sidebar target**.
- **Both unlocked → focus decides**: the column you last clicked/typed in receives sidebar clicks. The focused column gets a **subtle blue stroke around the whole column** (1 px, brand blue at low opacity) + a **very faint blue gradient at the bottom edge** (fading upward, not bright) — no header-only highlight.
- Lock button in each column header; hidden in single-column mode.
- **Chat pin = "chat only" mode**: when the chat pane is locked in split, **hide "Chat" from the sidebar nav** (nothing left can replace chat; chats are switched via the pane header popup). Sidebar clicks then always go to the other column. No separate feature — it is the lock plus this one rule.

### 4. Chat pane (chat hardware)

- Chat stops being only a page; it can live in a split column (pane) with its own header. **Fullscreen chat page is kept** (single-column mode: "Chat" in sidebar opens the fullscreen chat page as today).
- **Sidebar chat list (the Chat section listing conversations) is removed** — "Sidebar chat list dies" means the list, not the page. Chats are listed in the pane header popup only.
- Sidebar "Chat" item behaviour: single mode → opens fullscreen chat; split mode (chat pane not pinned) → opens/focuses the chat pane; hidden when the chat pane is pinned.
- **Chat history popup** (pane header, top-right): a popup of at most **5 visible rows** (inner scroll if more). Row = chat title (truncated) + **activity dot** (blue running, yellow needs-you, white ready/unread, red error — same palette as island/sidebar) + dim short time (`5m`, `2h`, `3d`, no "ago").
  - Small **search input** at the top when there are more than ~5 chats; footer **"All chats…"** opening the full list.
  - Next to the history button: **+** (new chat, instant) and **temp** (temporary chat toggle).
- Clicking a chat in the popup/history loads it into the chat pane (does not disturb the other column).

### 5. Split toggle (always visible, top-right)

- One always-visible split button in the top bar.
- Single mode → split: the view you are on stays in the **left** column and the **launcher** opens in the right column — from any view: note/canvas/page → `view | launcher`, chat → `chat | launcher`, a main page (dashboard / tracker / plugins / brain / routines) → `page | launcher`. Splitting never forces a chat pane, a fresh new chat or a random workspace tab; the user picks what goes in the new column from the launcher. *(User decision 2026-12-26 — supersedes the earlier chat-first rule `view | chat` / `chat | launcher`.)*
- Split mode → single: closes the second column (the launcher goes with it); the focused view stays active. Explicit sidebar side-by-side selections (two entities, or one selected plus the active tab) still open those two columns as before.

### 6. Empty slot = launcher

Launcher = compact start page in the slot, **ranked by what the other slot holds** (a ranking, not a restriction):

| other slot holds | launcher leads with |
|---|---|
| a note / canvas | Chat about this · New note · Canvas · Terminal here · Recent files |
| a chat | New note · Canvas · Recent files · Terminal · Browser |
| dashboard / home | Continue recent chat · New chat · New note · Terminal |
| terminal | Recent files · New note · Chat about this |

- Plus an **"open anything…"** search row at the bottom (quick-open) so nothing is blocked.
- Recently edited/opened files (`recentEntityIds`) is the anchor list.

### 7. Tabs

- **Single-column mode keeps the tab strip** for vault pages only (notes/canvases/folders; main pages Home/Tasks/Chat already excluded).
- **Split mode: no global tab strip** — each column has its own header (title + back/forward + picker + swap + lock).

### 8. Terminal and browser (deferred, agreed scope)

- **Terminal**: later slice (not urgent; after the split rework, "with skills or now, wire later"). Design when built: node-pty + xterm pane; agent shares the same shell through the existing approval bridge; cwd rule (vault root by default) to be decided then.
- **Browser**: user-only webview pane first; agent driving it is a separate later slice on the same webview. Not in v1 of split v2.
- Interactive page tool: later.

## Not doing

- No third column; no global tab strip as a third navigation layer in split; no arbitrary pairing bans; no separate "sidebar chat" mechanism — one chat pane, one header.

## Open / to decide during build

- Exact intensity of the locked-column stroke + bottom gradient (target: visible at a glance, never bright).
- Launcher card contents per tool page type (dashboard/terminal/browser).
- "All chats…" target (fullscreen chat list page vs big popup) — probably a full-height popup in the pane.
- Ordering of slices (suggested: lock/swap/headers + chat pane shell first, then popup + history, then launcher, then terminal/browser).

## Slices

1. **5l.1 Chat pane + chat-first split toggle + launcher chat card** ✅ (2026-12-23) — `'chat'` is a valid split column (store `toggleSplitView` no longer blocks/forces exit; default entry = current view left + chat pane right, chat view → chat left + empty launcher right); `setActiveEntityId` in split treats the chat pane as sticky (sidebar navigation goes to the other column; clicking Chat focuses the existing pane; clicking chat from a split without chat opens it on the right); the always-visible split toggle now also shows in fullscreen chat; chat columns render without the app-header tab pill (both HeaderBar split pills and ColumnHeader web pill are skipped) and without the outer OverlayScrollbar (ChatPage owns its scroll); dragging chat onto a column is allowed; launcher (`ColumnPlaceholder`) leads with a **Chat** / **Chat about this** button (hidden when the other column is already chat), then New Note / New Canvas, search and recents; entrance fade removed from the launcher.
2. **5l.2 Lock + column header** ✅ (2026-12-23) — `splitViewLocked: 'left' | 'right' | null` + `setSplitViewLocked` (radio: locking one releases the other, same toggles off, only lockable when the column holds an id; swap moves the lock with the column; exits reset it). Locked column ignores `setColumnEntity` (picker/launcher) and sidebar clicks; with a lock, sidebar navigation always lands in the other column (this overrides the chat-sticky default); unlocked columns keep the previous routing. Indicator: 1px inset ring `color-mix(var(--brand-blue) 42%)` + a 112px bottom `linear-gradient(to top, brand-blue 16%, transparent)` overlay (pointer-events none, z-5). Per-column header: `title · (entity controls) · + picker · back/forward · swap · lock` — `ColumnControls` component in `HeaderBar.tsx` (desktop split header) and the same buttons added to `ColumnHeader.tsx` (web); the old global swap button was removed. Per-column back/forward history: `columnHistory` `{ left, right } = { stack, idx }` (cap 50) pushed on column content changes (`setColumnEntity`, split sidebar navigation, `toggleSplitView`/paired auto-split/`openBrainNode` init, swap swaps stacks), `columnBack`/`columnForward` move the column without pushing; lock button hidden when the column is empty. Chat pin: when the locked column is the chat pane, Sidebar drops the Chat main tab (collapsed button too) and shows the vault tree instead of the chat list. **Polish (2026-12-23):** header decluttered — per-column back/forward buttons removed (sidebar/launcher is the navigation; `columnBack`/`columnForward` remain in the store for future shortcuts), swap is a single global control again (top-right split cluster next to reset-ratio and exit, hover-revealed), each non-chat column keeps only its title pill, `+` and a hover-revealed **lock** (same w-8/w-7 size as `+`), and the chat pane locks from a lock button inside its own chat header (the app-header strip above the chat column has no buttons). Old Pin-pair button removed.
3. **5l.3 Chat history popup + sidebar chat list removal** ✅ (2026-12-23) — the chat header is now always rendered (also on the landing screen, so history is reachable from a fresh/temp chat): title button = `Chat title ⌄` opens the popup (single click opens history; double-click still renames; a plain temp/new title gets the same chevron button), and the right-side actions are `+` New chat, temp toggle (dashed-circle icon, blue when active), then search/clear/export/lock as before. `ChatHistoryPopup.tsx`: ≤5 rows collapsed (title · activity dot in the sidebar convention blue+pulse = running / amber = waiting / white = unread / red = error · dim compact time via new `shortAgo` in `timeAgo.ts`: `now · 5m · 2h · 3d · Dec 21`), search field once there are >5 chats, footer `All chats…` expands the list in place (max 60vh scroll, flips to `Show fewer`), current chat highlighted, click opens the chat in the pane and closes; closes on outside pointer/Escape, trigger clicks excluded. Sidebar: the whole chat-list branch (~500 lines) and its `ChatHistorySkeleton` are gone — the sidebar always shows the vault tree/files, in fullscreen chat and in split alike; the `Chat` main tab still focuses the chat pane in split (hidden while the chat pane is locked) and still opens the fullscreen chat page in single mode. **Refined (2026-12-23):** the sidebar chat list removal is split-only — in fullscreen Chat (and Memory) the sidebar shows the chat list again, since there is no second column to browse for; split/tracked views keep the vault tree.
4. **5l.4 Picker popup + launcher ranking** ✅ (2026-12-23) — `ColumnPickerPopup.tsx` (`Portal`, 280px, anchored under the `+`): top search field (`Open in this column…`, Enter opens the first page match), then **Open** (pages from the open-tab strip), **Tools** (Chat — hidden when the other column already is chat — Browser + Terminal as disabled "SOON" placeholders, Launcher → clears the column), **New** (Note, Canvas → creates the entity and puts it in this column then focuses it). The column `+` in the desktop split header (`HeaderBar`) and the web `ColumnHeader` (entity and empty-column buttons) opens this picker instead of the old global `NewTabPopup` (`openTabIds` keeps the new id; placing an id focuses it via `setActiveEntityId`; picking Launcher focuses the other column). Launcher `ColumnPlaceholder` was then **redesigned (user rejected the pill design)**: one column — command/AI input (search pages, Enter opens first match; no match → AI chip auto-on, Enter opens fullscreen chat with the prompt sent), 2-col coloured-icon action grid (New note, New canvas, Interactive SOON, Browser SOON, Terminal SOON), quiet full-width Recent rows, DnD hint. See DECISIONS.md “Launcher redesign”.
5. **5l.5 Terminal pane** (later) — node-pty + xterm pane; agent shares the same shell via the existing approval bridge; cwd rule TBD (vault root default).
6. **5l.6 Browser pane** ✅ (2026-12-23) — user-only webview, no agent control yet. Entity id `browser` (`EntityPageRenderer` → `BrowserPane`, split columns render it without the scroll wrapper like `chat`; `ColumnPlaceholder` launcher and `ColumnPickerPopup` Tools list it live instead of Soon; `ColumnHeader` shows a `Browser` pill with the Globe icon and treats it like the other tool entities — no page actions/read-mode, lock/swap/exit/collapse row still applies). Toolbar (38px): back / forward / reload·stop, address bar (Enter navigates, Esc resets, focus selects all), open-in-system-browser (uses `window.open` → Electron's `setWindowOpenHandler` sends it to the OS browser). Address rules in `src/lib/browser/address.ts` (`normalizeAddress`, `isWebUrl`, `prettyUrl`; tests in `address.test.ts`): explicit scheme kept, bare domains → https, `localhost`/`127.0.0.1` → http, anything else → DuckDuckGo search; only http(s) allowed. Last URL remembered in `localStorage` (`flowr.browser.url`) + a module variable so switching columns/entities restores the page. Electron: real `<webview partition="persist:flowr-browser">` (`webviewTag: true` in `electron/main.js`; `will-attach-webview` strips preload, forces contextIsolation + sandbox + nodeIntegration off, http(s) src only; `web-contents-created` for guests sends popups to the system browser and blocks non-http(s) navigation; the `persist:flowr-browser` session denies all permission requests). Load failure shows an error card (`This page didn’t load`, error code/description, `Try again`, `Open in system browser`). Non-Electron (web/dev harness): sandboxed `<iframe>` fallback with a small "App preview — use the external button if a site blocks embedding" hint.  Follow-ups (2026-12-23): search engine setting in Settings → General (`ui.browser.search_engine`: DuckDuckGo default, Google, Brave, Bing, Startpage; `SEARCH_ENGINES` in `address.ts`, `normalizeAddress(raw, engine)`), Chrome User-Agent on the browser sessions (Google sign-in works inside the pane), **Safe browsing** shield toggle (blue when on) next to open-in-system-browser — in-memory `flowr-browser-private` partition with no saved logins, blue focus stroke on the address bar. Column `+` popup and the chat-history popup now share the fullscreen "+" popup's flowr-menu styling (boxed search, 30px rows, section labels, coloured New chips, arrow-key navigation). Agent control of the webview stays a later slice.
