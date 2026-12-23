# Spec: Command Palette (Ctrl+Space) — Flowr's Spotlight

> Redesign 2026-12-23. One floating card, Spotlight/Raycast posture: search-first, actionable
> defaults, the AI star → blue send morph from the launcher, no footer chrome.

---

## Surface

- Backdrop: `bg-black/40` (no blur — keeps the height animation cheap), card **vertically and horizontally centered** (`items-center justify-center p-4`), `max-w-[560px]`.
- Shortcut: **Ctrl+Space** by default (`commandPalette` in `SHORTCUT_GROUPS` → tokens `["Mod","Space"]` = Ctrl+Space on Windows/Linux, ⌘+Space on macOS; on macOS rebind to Ctrl+Space in Settings). It is editable in **Settings → Shortcuts** (`flowr.shortcuts` localStorage override + `flowr:shortcuts-changed` event); the global handler lives in `Shell.tsx` (`matchesShortcut(e, 'commandPalette')` → `toggleCommandPalette()`), and the sidebar Search hint (`SidebarUtilityLinks`) renders the current binding via `bindingLabel('commandPalette')`.
- Card: `rounded-[14px]`, `border var(--bone-12)`, `bg var(--app-panel)`, `shadow 0 24px 64px rgba(0,0,0,.55)`.
- **No footer.** No "Navigate / Open / ESC" bar — shortcuts are discoverable (Esc, ↑/↓, ↵).
- **Smooth resize:** the card height follows the measured content (`ResizeObserver` →
  `height` style with `transition: height 150ms cubic-bezier(.25,.9,.3,1)` + `will-change: height`,
  backdrop without blur so each frame is cheap); shrinking and growing when typing are animated, no
  entrance animation. Action tiles have **no hover transition** (0ms mandate).
- Input row (always): Search icon (→ `Command` icon in `/` mode), 14.5px input, right slot:
  - **AI star toggle** (custom `/Main brand icons/Ai star.svg` mask, never a lucide sparkle) — off:
    muted icon; on (`aria-pressed`): blue tint + blue glyph.
  - When there is text to send the star is replaced by the **blue send button** (h-8 w-8
    rounded-[6px] bg brand-blue, `ArrowUp`), exactly like the launcher command bar.
- Placeholder: `Search pages or ask Flowr…` · ask toggled: `Ask Flowr anything…`.
- Body scrolls inside `max-h-[min(54vh,420px)]` with `ScrollFade` (edge fades, see scroll_fade.md).

## States

| State | Trigger | Body | Right slot |
|---|---|---|---|
| **Default** | empty query | Section **Actions** — 2-col grid of tiles, **all coloured** (no mono main actions), in order: New note (blue), New canvas (violet), New task (orange), New chat (green), Memory (pink), Settings (slate) · divider · Section **Recent** — up to 3 recent pages (plain rows) | star |
| **Matches** | query, ≥1 page or chat matches | Section **Pages** — up to 10 matching pages (rows, entity icon, title) · divider · Section **Chats** — up to 6 chat sessions matching title (MessageCircle icon; opens the chat in the Chat view, exits split) | star |
| **Nothing found → Ask** | query, 0 page **and** chat matches | No notice text · Section **Recommended** — the same 6 action tiles · hint `↵ Ask Flowr — opens chat` | **blue send** |
| **Ask toggled** | star clicked | empty query: default body · with query: only the `↵ Ask Flowr — opens chat` hint | **blue send** when text |
| **Commands** | query starts with `/` (ask off) | Section **Commands** — chip rows with dim shortcut on the right: Create note `/note`, Create canvas `/canvas`, Create task `/task`, Create vault `/vault` (aliases `/workspace`, `/space`, `vault` → new vault dialog), Open tasks `/tasks` (alias `/kanban`), Go to chat `/chat`, Temporary chat `/temp`, Open memory `/memory` (alias `/brain`), Open plugins `/plugins` (alias `/skills`), Go to home `/dashboard`, Open settings `/settings` · no match: Recommended tiles only (no notice text) | star |

## Icon chip colours

**Reserved page colours** — never reused for anything else: **Note `#7ea6ff`**, **Canvas `#b18cff`**,
**Interactive `#ffc46b`**.

**Coloured action chips** (unique per kind, never repeat):

| Chip | Icon | Colour |
|---|---|---|
| Create note / New note | FileText | `#7ea6ff` (reserved for Note) |
| Create canvas / New canvas | Frame | `#b18cff` (reserved for Canvas) |
| Create task / New task | ListTodo | `#fb923c` (orange) |
| New chat tile | MessageCircle | `#22c55e` (green) |
| Memory tile | LibraryBig | `#f78fa7` (pink) |
| Settings tile | Settings2 | `#9aa7b8` (slate) |
| Create vault (`/vault`, aliases `/workspace`, `/space`) | FolderPlus | `#a3e635` (lime) |

Every main action tile is coloured (never mono). **Mono chips** are only for navigation commands
that open default views/pages: Open tasks, Go to chat, Temporary chat, Open memory, Open plugins,
Go to home, Open settings. Mono chip = 28px `rounded-[6px]`, `bg var(--bone-6)`,
`text var(--bone-60)`, icon `strokeWidth 2`.

Tile: `h-11 rounded-[10px] border bone-10 bg bone-3 p-2` with the chip; instant hover/active (no
transition, 0ms rule) → `border bone-30 bg bone-6`.

**Result rows (compact):** page rows colour only the **icon glyph** — no chip background — using the
reserved page colours: note `#7ea6ff`, canvas `#b18cff`, interactive `#ffc46b`. Folders, workspaces
and chat sessions keep the neutral `bone-60` icon. (Applies to the Pages/Recent rows.)

## Sections

- Labels: `px-2 pb-1 pt-1.5 text-[11.5px] font-medium text-[var(--bone-35)]` (dimmed; **never**
  `--bone-40/45/50` — those tokens do not exist and fall back to full brightness).
- Divider: `mx-2 mt-1.5 h-px bg-[var(--bone-6)]` **between** sections only — never above the first,
  never below the last.

## Keyboard & mouse

- ↑/↓ cycle the flat list (tiles + rows in render order, wraps), hover also sets the highlight,
  Enter runs the highlighted entry, or sends the query when the send button is showing.
- Esc closes even when the input lost focus (global listener while open; pressing the palette shortcut again toggles it closed); click on backdrop closes; opening resets query + ask mode and focuses the input.
- Asking opens a new chat in the Chat view (exits split if active) and sends the prompt.
