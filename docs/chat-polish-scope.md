# Chat polish scope (v0.1)

> Status: **done** (2026-12-23) — 5k.1–5k.7 all built.
> Goal: make long chats navigable and let you act on messages without leaving the keyboard: prompt rail, jump keys, search, new-message notice, sticky prompt strip, scroll-to-bottom, "new since you left" divider, timestamps, retry variants, edit-as-branch, reply.

## Decisions (locked with the user)

- Prompt rail lines are **evenly stacked with a fixed 5 px gap** (revised 2026-12-23; originally planned as a proportional mini-map).
- Tooltip text cap: **140 characters / max 3 lines**.
- Retry on the **last** assistant message creates a **variant** in place (switch with `‹ ›`); retry on an **older** assistant message creates a **branch** (original untouched).
- Edit on a user message **always creates a branch** (new chat with history up to that message and the edited prompt, auto-sent).
- Subagent rows: N/A here (`docs/dynamic-island-scope.md`).

## Foundation: message timestamps + variant/branch fields

`TurnMeta` (`src/lib/chat/transcript.ts`) gets:

- `at?: number` — epoch ms. User turn: send time. Assistant turn: turn start (`startedAt`).
- `variants?: ReplyVariant[]`, `activeVariant?: number` — alternates of an assistant turn. A variant carries `{ content, commentary?, reasoning?, durationMs?, tokens?, model?, finalStatus?, stopped?, error?, at? }`; the turn's own content/tools mirror the active variant.
- Branch chats carry frontmatter `branched_from: { chatId, title, turnIndex }`.

Writer: the chat route (`src/lib/agent/chatRoute.ts`, the user-turn meta at ~649 and the final turn meta at ~1222/1263) adds `at`. Reader: `turnToUi` (`src/data/chatStore.ts` ~593) maps `at`, `variants`, `activeVariant` onto `UiMessage` (`at`, `variants`, `activeVariant`).

Old chats have no `at` → time-ago is simply not shown (no invented times).

## 1. Prompt rail (right side)

`src/components/chat/PromptRail.tsx` + pure helper `src/lib/chat/promptMarks.ts` (layout + truncation, unit-tested).

- One line per **user** message, stacked **evenly**: 2 px line, **5 px gap** (7 px pitch), 4 px inset — `stackMarks(count, maxHeight)` shrinks the gap evenly (never below 1 px) only when the stack would exceed 72 % of the viewport height.
- **Responsive width**: the rail keys off the chat column's own width (scroller `clientWidth`, re-measured by `ResizeObserver` while a split divider is dragged):
  - column ≥ 800 px → **bar strip**: width 18 px rest / 22 px hover, **40 px** in from the column's right edge in fullscreen, **30 px** when the chat sits in split view.
  - 380–799 px (tight split column) → **dot strip**: 3 px dots (active 5, hovered 5, neighbour 4, cap 6) with 4 px gaps, 12 px wide (14 on hover), **8 px from the window edge** so it hugs the edge; same hover, tooltip, click and scrub behaviour.
  - column < 380 px, or so many prompts that even a 1 px gap doesn't fit the column height → **hidden**. Press and drag up/down anywhere on the strip to scrub across prompts (pointer capture; nearest line wins; instant jump + tooltip follows the pointer; touch-action none), release to stop. Every line is the **same 8 px**; the active prompt is wider (+4 = 12 px); hovering a line grows it the most (+6, with active → 18 px cap) and its neighbours a little less (distance 1 → +3, distance 2 → +1) with a 140 ms width transition — a cards/cover-flow effect while moving up and down the strip; opacity: active & hovered 1, neighbours 0.8 / 0.68, rest 0.55; only the strip takes pointer events.
- Hover strip → strip widens 18 → 22 px; hover out reverses.
- Active prompt = the last prompt whose **top edge** crossed the viewport top (scrollTop + 16 px); near the end of the conversation (within 80 px of the content end excluding the anchor runway) it is simply the latest prompt. The active line is brighter + longer.
- Click → smooth-scroll so the prompt sits ~80 px from the top (drag scrubbing jumps instantly); **auto-follow is paused** (`scrollMode` "reading history") until the user scrolls back into the bottom zone or sends a message.
- Hover a line and rest ~350 ms → tooltip to the left, right-aligned, dark surface, radius 10, max-width 260 px, 13 px text, `line-clamp-3`, text capped at 140 chars + `…`. Hides on mouse-leave / click.
- Hidden when there are ≤ 1 user messages or the chat is empty. No entrance animation.
- Positions recompute on message change + `ResizeObserver`; scroll highlight rAF-throttled.

## 2. New-message notice + scroll-to-bottom

One floating control at the bottom-centre of the thread, above the composer (`src/components/chat/ScrollToBottom.tsx`, state in `ChatPage`):

- Visible whenever the thread is scrolled more than one viewport (or ~300 px) from the bottom and the user is not following.
- No unread content: round button, `ArrowDown` 16 px, 36 px circle. Flat solid surface (`--surface-nested` + 1 px border), no blur/shadow glass.
- Unread content below (`!stickRef && newBelow`): pill `New reply ↓` while streaming, `N new messages ↓` for N completed assistant messages arrived while scrolled up.
- Click → `jumpToLatest()`, re-enable follow, clear unread counter.
- Unread clears itself in the scroll handler when the bottom zone is reached (80 px threshold), so "read" = bottom seen. Reset on chat switch.
- No entrance animation (appears instantly).

## 3. Sticky current prompt strip

- While the active prompt's bubble is scrolled **out of view above** the viewport, a slim flat bar is pinned at the top of the thread: `You asked · <first 100 chars…> · ↑` (click scrolls to that prompt). It hides as soon as the bubble itself is back on screen, so it never duplicates a visible prompt. Same active index as the rail; hidden on empty chats / ≤ 1 prompt.

## 4. Prompt jump keys + shortcut settings

- New "Chat" group in `src/components/settings/catalog.ts`: `chatPrevPrompt` (`Alt+↑`), `chatNextPrompt` (`Alt+↓`), `chatFind` (`Mod+F`).
- Shortcut overrides become persistent and shared: `src/lib/shortcuts.ts` (defaults from catalog + overrides in `localStorage['flowr.shortcuts']`, `bindingFor(id, platform)`, `matchesShortcut(e, id)`); `ShortcutsPage` reads/writes the same store. The three chat actions are wired; the rest of the catalog stays display-only for now (no handlers exist).
- Ignored while focus is in a text field (textarea/input) except the find input's own Enter handling.
- Prev/next: scroll to previous/next user prompt relative to the active prompt, centre it ~80 px from top, pause follow like a rail click.

## 5. Search in chat

- A search icon button appears at the **top-right of the chat header** only in long chats: `messages.length >= 6 || totalChars >= 2500` (constant in `src/lib/chat/polish.ts`). `Mod+F` opens it in any chat.
- Click / `Mod+F` → bar expands in the header: input, count (`3/12`), `↑` `↓`, `×` close. `Enter`/`↓` next, `Shift+Enter`/`↑` prev, `Esc` closes and clears.
- Matching: case-insensitive plain-substring over user + assistant `content` (not tool logs). Matches are highlighted **blue**: soft blue background for all hits, stronger blue (+ ring) for the current one. Implemented by wrapping text nodes inside the message DOM in `<mark>` (walk text nodes, skip inputs/buttons); re-applied on messages change (rAF/debounce ~120 ms) and cleaned up on close.
- Current match scrolled into view centred; follow paused while searching. `0/0` → "No matches".
- No entrance animation.

## 6. "New since you left" divider

- `localStorage['flowr.chatSeen.<chatId>']` = epoch ms last time the chat was open and at bottom; written on leave (chat switch, new chat, unmount) and continuously while at bottom (throttled).
- On opening a chat: if a previous `lastSeen` exists and some message has `at > lastSeen`, render a static divider (`New since you left`) above the first such message. Fallback for chats without `at`: divider above the last assistant message when the session was marked unread (island/sidebar).
- Divider is computed once per open and disappears on the next open. No entrance animation.

## 7. Message actions (hover row under each message, both roles)

`MessageActions` in `ChatPage.tsx` (~378) is extended; visible on bubble hover / focus-within (existing pattern).

| Action | User message | Assistant message |
|---|---|---|
| Time ago (`9 hours ago`, tooltip = exact local date + time e.g. `Dec 22, 2026, 23:04`) | ✓ (if `at`) | ✓ (if `at`) |
| Copy | ✓ (add) | ✓ (exists) |
| Reply (quote-reply via `setReplyTo`) | ✓ (add) | ✓ (exists) |
| Vote 👍👎 | — | ✓ (exists) |
| Retry | — | ✓ (see below) |
| Edit | ✓ (see below) | — |

### Retry + variants

- Last assistant message → **variant**: model re-runs history *before* that turn; the bubble shows the live working state (Stop/approvals work as usual); on finish the old reply is kept as a variant and the new one becomes active. `POST /api/ai/chat/variant` persists `{ chatId, turnIndex, activeVariant }` for switching.
- Older assistant message → **branch** (new chat: turns `0..turnIndex-1` + a fresh retry), original untouched.
- Bubble with > 1 variant shows `‹ 2/3 ›` next to the action row (or top-right of the bubble); switching calls the variant endpoint and re-renders the bubble instantly (no streaming).
- Retry disabled while the chat has a running turn.

### Edit → branch

- Pencil on a user message opens the bubble as an inline textarea (auto-grow, `Cancel` / `Save & branch`), `Mod+Enter` saves, `Esc` cancels.
- Save → `POST /api/ai/chat/branch { chatId, turnIndex, replacementText }` creates a new chat with history up to before that message + the edited prompt, copies the model selection, sets `branched_from`, title = original title (or the edited text when turn 0), opens it and auto-sends.
- Branch header chip `↳ branch of <title>` links back to the parent; sidebar entry shows a small branch marker.

## API additions

- `POST /api/ai/chat/variant` — switch active variant (rewrites the turn meta on disk, returns the updated chat).
- `POST /api/ai/chat/branch` — create a branch chat (optionally replacing the user turn text), returns `{ chatId }`.
- Both reuse `parseChatTurns` / `formatTurnMeta` and the vault repo chat write path.

## Slices

1. **5k.1 Timestamps + message actions row** ✅ — `at` in meta/UiMessage, time-ago + tooltip, copy/reply on user bubbles.
2. **5k.2 Prompt rail + jump keys** — `promptMarks.ts` + tests, `PromptRail.tsx`, follow pause, "Chat" shortcut group + `src/lib/shortcuts.ts` persistence.
3. **5k.3 Sticky prompt strip + scroll-to-bottom + new-message notice** — shared follow state.
4. **5k.4 Search in chat** — header button (long chats), bar, blue highlights, count, keys.
5. **5k.5 "New since you left" divider**.
6. **5k.6 Retry variants** ✅ (2026-12-23) — `ReplyVariant` in turn meta (`variants[]` + `activeVariant`, the active one mirrored onto the turn), `POST /api/ai/chat/variant` switches + re-mirrors, `POST /api/ai/chat` with `{mode:'retry', variant:true}` re-runs and stores the new reply as a variant via `repo.setTurnVariants` (error turns stored as an error variant), `chatStore.retryVariant()` / `switchVariant(turnIndex, idx)`, Retry (RotateCcw) in the assistant action row (last reply only, disabled while busy), `‹ 1/2 ›` arrows on bubbles with >1 variant (optimistic switch, reverts + notice on failure). Older-message retry → branch stays in 5k.7.
7. **5k.7 Edit → branch + branch chips** ✅ (2026-12-23) — `POST /api/ai/chat/branch {chatId, turnIndex, replacementText?}`: user turn → copy turns before it + append the (edited) prompt (title = edited text when cut 0, else original title); assistant turn (older reply retry) → copy turns before its user prompt + re-append that prompt; new chat copies model fields + `branched_from` frontmatter (`repo.createChat({ branchedFrom })`, mapped in `toSummary`/`ChatSummary`); original untouched. Client: `vaultClient.createBranch`, `chatStore.branchFromTurn(turnIndex, replacementText?)` (loadConversations → openChat(branch) → `send('', {mode:'retry', hideUser:true})` auto-sends the branch prompt), Pencil `Edit message` on user bubbles in saved chats → inline `UserEditBubble` textarea (auto-grow, `Cancel` / `Save & branch`, Ctrl/Cmd+Enter saves, Esc cancels); older assistant replies get `Retry as branch` (RotateCcw) next to the last reply's `Retry reply`; header chip `↳ branch of <title>` (`data-branch-chip`) opens the parent chat; sidebar chat rows show a small GitBranch icon for branch chats.

## Verification

- Unit (vitest): `promptMarks` (even 5 px stack, shrink-to-fit, top-edge active prompt, 140-char truncation), `unreadBelow` (8 cases), shortcuts binding/match, variant meta round-trip, branch file build, long-chat threshold, time-ago formatting.
- Live (browser on 127.0.0.1:3200): rail hover-grow + tooltip 3 lines, click lands prompt ~80 px from top with follow paused until bottom; notice appears on new reply while scrolled up and disappears at bottom; search count/next/prev/blue highlights; divider after background finish; retry last → variant arrows switch; edit → branch opens and streams; no entrance animations anywhere; chat switch still seamless and lands at bottom.

## Risks / notes

- Old chats: no timestamps until a new turn is written (no fake "time ago").
- Search highlight is DOM-level → re-applied after streamed re-renders; selection/copy unaffected (text nodes keep their text).
- Variants store the full alternate reply (content + tools + reasoning); no compression — acceptable for now.
- Shortcut settings page is a display-only preview for all pre-existing entries; only the new chat keys are wired.
- Retry on an older reply branches instead of truncating the current chat — no destructive history edits.

## 8. Split view scrollbar fade

- In split view (`splitViewActive`) the chat thread's scrollbar gets `chat-scrollbar-auto`: the thumb is transparent at rest and fades in (180ms, opacity only) when the pointer is anywhere over the chat column (`onMouseEnter`/`onMouseLeave` on the ChatPage root toggles `is-scrollbar-visible` on the scroller; includes the composer). Outside split view the scrollbar behaves as before. CSS lives next to `.chat-thread-scroll` in `globals.css` (webkit thumb + Firefox `scrollbar-color` fallback).
