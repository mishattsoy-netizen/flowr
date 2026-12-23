# Spec: Command Palette (Ctrl+K) — Flowr's Spotlight

> Redesign 2026-12-23. One floating card, Spotlight/Raycast posture: search-first, actionable
> defaults, the AI star → blue send morph from the launcher, no footer chrome.

---

## Surface

- Backdrop: `bg-black/35 backdrop-blur-sm`, card centred at `pt-[14vh]`, `max-w-[560px]`.
- Card: `rounded-[14px]`, `border var(--bone-12)`, `bg var(--app-panel)`, `shadow 0 24px 64px rgba(0,0,0,.55)`.
- **No footer.** No "Navigate / Open / ESC" bar — shortcuts are discoverable (Esc, ↑/↓, ↵).
- **Smooth resize:** the card height follows the measured content (`ResizeObserver` →
  `height` style with `transition: height 180ms cubic-bezier(.2,.8,.2,1)`); shrinking and growing
  when typing are animated, no entrance animation.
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
| **Matches** | query, ≥1 page matches title/tags | Section **Pages** — up to 10 matching pages (rows, entity icon, title) | star |
| **Nothing found → Ask** | query, 0 matches | `No pages match “…”` notice · Section **Recommended** — the same 6 action tiles · hint `↵ Ask Flowr — opens chat` | **blue send** |
| **Ask toggled** | star clicked | empty query: default body · with query: only the `↵ Ask Flowr — opens chat` hint | **blue send** when text |
| **Commands** | query starts with `/` (ask off) | Section **Commands** — coloured-chip rows: Create note, Create canvas, Create space, Create task, Open settings, Go to home; dim shortcut (`/note`…) on the right · no match: `No matching commands` + Recommended tiles | star |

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
- Esc closes; click on backdrop closes; opening resets query + ask mode and focuses the input.
- Asking opens a new chat in the Chat view (exits split if active) and sends the prompt.
