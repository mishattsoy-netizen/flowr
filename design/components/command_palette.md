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
| **Default** | empty query | Section **Actions** — 2-col grid of coloured tiles: New note, New canvas, New chat, New task, Memory, Settings · divider · Section **Recent** — up to 3 recent pages (plain rows) | star |
| **Matches** | query, ≥1 page or chat matches | Section **Pages** — up to 10 matching pages (rows, entity icon, title) · divider · Section **Chats** — up to 6 chat sessions matching title (MessageCircle icon; opens the chat in the Chat view, exits split) | star |
| **Nothing found → Ask** | query, 0 page **and** chat matches | `Nothing matches “…”` notice · Section **Recommended** — the same 6 action tiles · hint `↵ Ask Flowr — opens chat` | **blue send** |
| **Ask toggled** | star clicked | empty query: default body · with query: only the `↵ Ask Flowr — opens chat` hint | **blue send** when text |
| **Commands** | query starts with `/` (ask off) | Section **Commands** — coloured-chip rows with dim shortcut on the right: Create note `/note`, Create canvas `/canvas`, Create task `/task`, Create space `/workspace`, Open tasks `/tasks` (alias `/kanban`), Go to chat `/chat`, Temporary chat `/temp` (new unsaved temp chat), Open memory `/memory` (alias `/brain`), Open plugins `/plugins` (alias `/skills`), Go to home `/dashboard`, Open settings `/settings` · no match: `No matching commands` + Recommended tiles | star |

## Actions (coloured chips — launcher palette)

| Tile | Icon | Colour |
|---|---|---|
| New note | FileText | `#7ea6ff` |
| New canvas | Frame | `#b18cff` |
| New chat | MessageCircle | `#6fe3a8` |
| New task | ListTodo | `#ffc46b` |
| Memory | LibraryBig | `#f78fa7` |
| Settings | Settings2 | `#9aa7b8` |
| Create space (command only) | Folder | `#64c9f5` |
| Go to home (command only) | Home | `#6fe3a8` |

Tile: `h-11 rounded-[10px] border bone-10 bg bone-3 p-2` with 28px `PageTypeChip` (18% tint);
active/hover: `border bone-30 bg bone-6`.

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
