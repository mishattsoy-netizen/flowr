# Activity island (sidebar dynamic island) — scope

> Status: **done — 5i.1–5i.5 + 5i.8 verified** (2026-12-23): shell, item model, live rows (running / ready / Stop / Open), inline command approvals, Settings toggle. 5i.7 (worker rows) dropped — subagents show as their parent chat's row. Left: 5i.8 live verification in Electron. Executes as **Slice 5i** in `docs/plan-v0.1.md`.
> Goal: one floating capsule in the left sidebar that always shows the most useful live thing in Flowr right now — running agents/chats (subagents appear as their parent chat's row), anything that needs your answer (approvals, questions, delete confirmations), stuck/errored chats with Continue/Retry, and finished replies you haven't read — and lets you answer without opening the chat.

## Decisions locked (2026-12-22)

1. **Core shell feature, not the first plugin.** Plugins are vault-scoped, there is no plugin runtime yet (Slice 6 / 2d), and the island reads every chat's live state and resolves approvals — first-party shell territory. Built behind its own seam (one item source + one component) so it can register as a built-in plugin once UI slots land.
2. **On/off from day one** via Settings → Notifications ("Activity island", default on). That is the v1 enable/disable; the plugin entry reuses the same setting later.
3. **Idle = tiny dim capsule**, always there, no motion. It expands only when something needs the user, or on hover/click.
4. **Questions and delete confirmations are NOT answered from the island** (decided 2026-12-22, supersedes the earlier 5i.6 plan): they stay **"Needs your answer"** rows — the island flags them, and clicking the row opens that chat at the card so you answer in context. Only command approvals (single-button decisions) are resolved inline.
5. **Several chats:** expanded shows up to 3 rows + a "+N more" button that reveals the rest; compact shows the top item + a count. Several approvals in the **same** chat render as stacked blocks inside that chat's single approval row, and `chatStore` keeps the session in `waitingApproval` until the last pending approval is resolved.
6. **Subagents are NOT separate rows** (decided 2026-12-22, supersedes 5i.7): delegation work belongs to its parent chat — the island shows only the parent chat's row (running / approval / ready), and subagent detail stays inside the chat's own team panel. No worker rows, no worker counts in the island.

## Today (what exists to build on)

- **Per-chat live state** — `chatStore.sessions: Record<key, ChatSessionState>` carries `isStreaming`, `status`, `waitingApproval`, `unread`, `error`, `stopping`, `remote`; `backgroundMessages` keeps the messages of chats you switched away from; streams keep running on chat switch. Sidebar dots already rank states: error → waitingApproval → streaming → interrupted → needsInput → unread.
- **Server-side durability** — turns keep running after a refresh and re-attach through `GET /api/ai/chat/active?chatId=`; dirty turns sit in the durable journal; `GET /api/vault/health` reports them; the chat list flags `needs_input` / `error_pending`; `POST /api/ai/chat/card` persists resolved card summaries; `POST /api/ai/chat/approval` resolves a pending approval **by id** (chat-agnostic).
- **Cards exist** — `ApprovalCard`, `QuestionnaireCard`, `DeleteConfirmCard`, `ErrorCard`, `RecoveryCard` all render inside `ChatPage` from `UiMessage` state.
- **Gaps** — answering a questionnaire or delete card goes through `chatStore.send()` on the *active* chat and `recordToolCard` posts the *active* chat id, so a background chat cannot be answered from outside; there is no single server "inbox" endpoint; nothing survives a reload into the island; workers exist only as a data model + `TeamPanel`.

## Required behaviour

### 1. Place and shape

- Sits in the left sidebar, floating **above** the Search · Plugins · vault block. It is absolutely positioned against the bottom of the tree area (8px inset, bottom edge ~8px above the utility divider) so it overlays the list instead of pushing rows up — no layout jump when it grows or shrinks.
- Surface: `--surface-nested` over the sidebar, `rounded-[16px]` card / `rounded-[12px]` pill, one `border-[var(--bone-10)]` — **no shadow** and no new surface tokens.
- Compact: one line, height 36px. Expanded: up to 280px wide (sidebar width − 16px), grows to content.
- **Hidden when empty**: with zero items the island is not shown at all (no idle capsule); it fades/slides in and out (200ms, opacity + 4px translate) when it appears or loses its last item.
- **Motion**: pill ↔ card switch is instant (no height/grow animation — a grow-up height animation was built and rejected), no crossfade, no scale, no shadow.
- **Pin instead of collapse**: the card header has a pin button (persisted in localStorage) that keeps the island expanded while it has items; unpinned it expands on hover/click and folds on pointer leave. When pinned is off and items empty, it hides as usual.
- Status dots are the indicator (same language and **same 6px size** as the sidebar chat list): **blue + pulse** running, **amber** waiting for you (approval/question), **white** reply ready/unread, **red** error; each expanded row carries its own dot, with equal 8px gaps on its left and right. Expanded rows have a 28px right-hand action — **Stop** while running, **arrow-right (Open)** pointing right when it is ready to open.
- **Labels are the user's latest request**, not the chat title (`chatStore.lastUserRequestFor`) when that chat's messages are in memory; falls back to the chat title otherwise. In the compact pill the request (or `Reply ready` for the ready state) is the bright `bone-90` medium text and **only the status is dimmed** (`bone-60`); dot, text and a right-pointing arrow are vertically centred in the 36px pill.
- Collapsed sidebar: on desktop the sidebar collapses to zero width (hover-peek), so the island simply hides with it — no separate rail badge.
- **Fullscreen chat**: the island is not rendered while the Chat view is the active fullscreen view (`activeEntityId === 'chat' && !splitViewActive`) — chat shows its own status line, steps arrow and approval cards. It comes back on any other page (Home, notes, canvas, …) and stays visible while chat is in **split view**.

### 2. States, in priority order

The island shows the highest-priority item that exists; every lower item collapses into a count. `kind` values are the item kinds the item source returns.

| Pri | Kind | When | Compact | Expanded |
|---|---|---|---|---|
| 1 | `approval` | Any chat (open or background) has one or more pending `run_command` approvals | Amber dot + chat title | One block per pending approval (mono command box + **Deny** · **Always allow `<prefix>`** · **Run once** → `resolveApproval(id, …)` directly); header reads "Wants to run N commands" when several are queued in that chat |
| 2 | `question` | A questionnaire card is unresolved on some chat's last turn | Amber dot + chat title | Question text; single-select: options are tappable and send the answer; multi-part / multi-select: **Open chat** at the card |
| 3 | `delete` | A delete-confirmation card is unresolved | Amber dot + "Confirm deletion" | Item rows with checkboxes (pre-checked = what the model asked to delete), title + kind; **Delete selected** / **Cancel** |
| 4 | `interrupted` / `error` | Dirty turn journal, or last turn ended in an error | Red dot + chat title + one-line reason | **Continue** / **Retry** / **Open** (chevron-down) |
| 5 | `running` / `queued` | Live turn session on any chat (a parent chat with subagents is one row — no worker rows) | Blue pulsing dot + chat title + live status word + elapsed timer | Status line + **Stop** |
| 6 | `ready` | Finished reply the user hasn't seen (`unread`, or finished while another page was open) | White dot + "Reply ready" | Click or the chevron-down button opens the chat and clears the row |
| 7 | idle | Nothing above | Dim capsule with the Flowr activity glyph; no text | Quiet line "Nothing running" + link to the chat list |

Rules:

- **Auto-expand** only for priorities 1–3 and for a *new* error/interrupted item. It never takes focus and never covers the composer.
- Pinning keeps the card open until the island empties; unpinned, hovering or clicking expands it and leaving collapses it (no collapse button — pin only).
- Clicking a row opens that chat (`openChat`) and scrolls to the card or the message it refers to.
- When an item is resolved it disappears immediately (optimistic) and the next one takes the slot; an empty island folds back to the capsule after a short delay (~4s).
- Timers tick off `startedAt` like the chat's `ElapsedTimer`; status words reuse `toolStatusLabel` phrasing where they come from tool events.
- No sound and no OS notification in v1 (see non-goals).

### 3. Questions and deletes open the chat (approvals stay inline)

- Pending `run_command` approvals are the only decision resolved from the island (`POST /api/ai/chat/approval` by id — chat-agnostic, works for background chats).
- Question cards and delete confirmations are shown as **`input` rows ("Needs your answer")** at priority 2; the row and its arrow open that chat, which renders the real card on the last turn. No inline answering and no `/api/ai/chat/answer` endpoint (dropped — a question needs the full context of the reply and the card, and the user should focus on the chat to answer properly).
- The session's chat row in the sidebar shows the same amber dot as the island row.

### 4. Server inbox (reload-proof)

- `GET /api/ai/chat/inbox` returns `{ items: [{ chatId, title, kind, payload, priority, updatedAt }] }`, merging: live turn sessions from the registry (`live()`), pending approvals from the approval bridge, needs-input / error-pending flags from the chat list, and dirty journals (interrupted).
- While the app is alive the island reads `chatStore.sessions` + `conversations` first (instant, no latency) and uses the inbox to fill gaps — after a reload, for chats whose stream was never opened in this window, and for server-side turns started by 5i.6.
- Poll ~2s while anything is live, otherwise on `flowr:health-refresh`, window focus, and after every chat-list reload. One request, small payload, no SSE.

### 5. Settings toggle and future plugin

- `flowr.yaml` gets `ui.activity_island: true` (defaulted; wired through `schemas.ts`, `/api/local/config` in all four places, `LocalConfigState`/`localClient`, and `repo.test.ts` expectations).
- Settings → Notifications gets an "Activity island" toggle (same row style as the existing desktop-alert toggle) with a one-line description; turning it off unmounts the island entirely (no overlay, no popover).
- When wave-2 §2d (UI slots) lands, the island registers as a built-in, default-on plugin reading the same config key — no rewrite of the component.

## Non-goals for v1

OS notifications / toasts / sound; an island outside the sidebar (topbar, floating over the main area); user-configurable widgets or third-party plugins in the island; per-subagent rows (a delegated run shows as its parent chat's row); a dedicated inbox page; mobile/keyboard-only navigation beyond Escape to collapse.

## Safety and constraints

- Approvals show the same command, description and prefix as `ApprovalCard`; "Always allow" writes the same allowlist entry; no new auto-allow path.
- Nothing is answered automatically — every state change comes from an explicit click.
- Delete from the island goes through the same trash-based delete path as the card; partial failures stay listed in the card and are never reported as success.
- Long commands/titles truncate in the island; full text stays in the chat.
- The island must not render a question, delete card or approval for a chat whose last turn is still streaming (the card only exists once the turn settled).

## Verification scenarios

1. Two chats running at once (one local, one cloud) while a note is open: both rows show live status + timers; Stop on one stops only that chat.
2. A background chat requests a shell approval: the island expands, **Allow once** resolves it, the chat finishes; opening it shows the step completed.
3. A background chat asks a question: the island shows the amber "Needs your answer" row; clicking it opens that chat at the question card, which is answered there.
4. A background chat requests deletion: the island shows the amber row; opening the chat shows the delete card on the last turn, where items are selected and confirmed as usual.
5. Quit mid-turn on chat A, break a provider on chat B: on reopen the island shows Interrupted (Continue) and Error (Retry) rows.
6. Refresh while a turn is running: the live row comes back from the inbox without opening the chat.
7. Idle: capsule only, nothing animates; toggle off in Settings removes the island with no leftover overlay.
8. Sidebar collapsed (hover-peek): the island hides with the sidebar and comes back on hover — nothing floats over the main area.

## Plan tasks (Slice 5i in `docs/plan-v0.1.md`)

- **5i.1 Island shell** ✅: floating pill above the Search/Plugins/vault block (auto-expands on new needs-you items, 4s fold-back when empty), hover/click card, Settings → Notifications toggle + `ui.activity_island` config key.
- **5i.2 Item model** ✅: pure `buildIslandItems(...)` + `topIslandItems` / `islandSummary` / `attentionKey` in `src/lib/island/items.ts`, 13 unit tests.
- **5i.3 Live rows** ✅: running / queued / ready rows with Stop (`chatStore.stopChat`) and Open; "Reply ready" also covers a turn that finishes while the user is on another page (unread only flips on a chat switch), cleared when that chat is opened.
- **5i.4 Attention rows A** ✅: pending `run_command` approvals render inline (amber dot, chat title, mono command box, **Deny** · **Always allow `<prefix>`** · **Run once** → `resolveApproval` by id, works for background chats; row disappears when the server resolves it and the chat keeps running). Question / delete cards (`input` rows) open the chat at the card via the row or the chevron (inline answering is 5i.6). Pin button in the header shares the 28px row-action slot (solid `bone-10` hover fill) so it lines up with the row chevrons/stop buttons.
- **5i.5 Server inbox** ✅: `GET /api/ai/chat/inbox` (`buildInbox(registry, bridge)` → live sessions + pending approvals mapped to their chatId); the island polls every 2.5 s through `chatStore.syncServerInbox()`, merges detached turns into `sessions` as `remote` rows (so the sidebar chat-list dots and the island both light up after a refresh without opening the chat), stores server-known approvals in a module map merged by `pendingApprovalsFor`, and marks a detached turn that finished while away as unread. The island also calls `loadConversations()` on mount (the chat list was otherwise only loaded by the Chat view). Row order is sticky (`orderRef`): on-screen rows keep their positions, new rows slot in by priority — two equal-priority approvals no longer swap places on each poll. Refreshed pending-approval chats keep their header: the active-turn endpoint keeps the last status label while the session is live (`waiting_approval` or running — `tool_call`/`thinking`/`text` events no longer clear it, matching the live SSE stream), so the status line + timer + steps disclosure stay above the approval card and through the continuation after approving; the in-flight tool in reconstructed steps is shown as running instead of the journal's crash-recovery "Interrupted before finishing." error. Known gap: the status text of a detached remote turn is generic ("Working…") until that chat is opened.
- **5i.6 Answer-for-chat** ⏸ dropped (2026-12-22): questions and deletes stay open-at-card; no `/api/ai/chat/answer`, no detached follow-up turn from the island.
- **5i.7 Worker rows** ⏸ dropped (2026-12-22): subagents are represented by their parent chat's single row; the chat's own team panel keeps the per-worker detail.
- **5i.8 Live verification ✅ (2026-12-23, Electron dev window, Gemini 3.5 Flash Lite)**: background `run_command` approval — island row with command box + Deny/Always allow/Run once, **Run once** from the island resolved it, row went running → **Reply ready**, clicking the row opened the chat with the step completed (exit 0, `island-approval-ok`); **refresh while running** — pending approval row AND running row came back from `GET /api/ai/chat/inbox` after a page reload without opening the chat; **question** — `ask_user` card in a background chat showed the amber **Needs your answer** row, clicking opened the chat at the Question card (answered in chat per 5i.6); **interrupted reply** — killed the dev server mid-turn, restarted, reloaded: a new red **Interrupted — open the chat to continue or discard it** row appeared from the journal (`inbox.interrupted` added: route maps `listRecoveredTurns(vaultDir)`, `syncServerInbox` turns each into an error session titled `Interrupted reply` and clears it on open or once the journal is gone), clicking it opened the chat on the recovery card (Discard/Retry/Continue), **Discard** removed the journal and the row; **collapsed sidebar** — island hides with the sidebar (0px) and nothing floats over the main area; comes back with the sidebar. Not exercised: delete-confirmation row (same `needs_input` row path as the question card), hover-peek via synthetic mouse (CDP mouseMoved did not trigger it; real hover only).
