# Reliability & real-product scenarios — scope

> Status: **backlog / scope** (2026-12-21). Executes **after Slice 5c (Memory)** as **Slice 5d** in `docs/plan-v0.1.md`.
> Goal: Flowr should feel like a real product that survives bad moments — quitting mid-run, provider errors, limits, stop/continue, parallel chats, subagents — and recovers on its own instead of needing repairs.

## Principles

- **Persist before you need it.** Anything a user would lose (a streamed reply, a queued memory review, a shell command result) is journaled while it happens, not written only at the happy ending.
- **Every failure has a next step.** No raw stack traces or dead ends: a plain-language explanation + the action that fixes it (retry, pick another model, open settings, wait for the limit to reset, compress context).
- **Prevent before repair.** Approval cards, deny rules, atomic writes, backups, schema validation, concurrency limits and preflight health checks stop most breaking actions before they happen.
- **Isolate failure.** One broken panel/provider/job must not blank the app: route-level error envelope, React error boundaries, per-job try/catch, timeouts and abort handling.
- **One writer, durable state.** Server owns files/index/queues; state that matters is on disk (`.flowr/state/`), not just in memory.

## Scenarios → required behaviour

### 1. Quit / crash / close while the agent is working
- Journal every turn while it streams into `.flowr/state/turns/<chatId>.jsonl`: user message first, then text deltas / tool events / approval events with timestamps; transcript is finalized at done.
- **Quit/crash mid-turn:** on next open the chat shows a calm recovery card: "This reply was interrupted" with **Continue**, **Retry**, **Discard**. Partial text and completed tool steps are preserved. Pending approvals resolve as denied. Any running `run_command` child process tree is killed on graceful shutdown (and tracked by pid so an orphan is detectable on startup); side effects already done are shown in the recovered steps and never replayed automatically.
- **Close immediately after a reply:** transcript write is synchronous/flushed before the done frame; memory review queue persists; UI never shows "Saved" before it is saved.
- Dirty turn journals are cleaned up after finalize; startup scans leftovers and offers recovery.

### 2. Stop, then "continue"
- Stop = abort this turn: model stream cancelled, tools aborted/killed, pending approvals denied, partial text saved with a clear "Stopped by you" marker, transcript ends with an abort turn meta.
- A **Continue** button (and command) sends the conversation history + an explicit "The previous reply was stopped after …; continue from there without repeating" context block. Works after Stop, after an error, after an interrupted restart, and after a context compression.
- Stop and Continue are per-chat: stopping one chat never touches another running chat; no duplicate user messages are created by Continue.

### 3. Errors, limits, quotas
- **Error taxonomy** (server → SSE error envelope `{ error, code, hint, actions }`):
  - missing/invalid API key → card "OpenRouter key missing/invalid" + **Open Providers** + **Retry**
  - model not found / local server not running / model not loaded → **Check local server** + model facts, retry
  - rate limit (429) / quota exhausted → retry-after countdown, **switch model**, failover attempt status
  - context too large → **Compress conversation** / **new chat** action, explain why
  - network dropped mid-stream / provider 5xx → automatic retry with visible countdown + **Retry** when exhausted
  - tool error/timeout/denial → already in the step row; keep the chat alive
- **Error card in chat** (same card style as we use for approvals): short human title, one-line cause, action buttons, technical detail behind Raw data; the failed user message is preserved and can be retried after fixing the cause — no "copy your prompt and start over".
- **Quota/limit meters before they hit:** provider usage/quota where available in Settings → Usage/Providers; local model load/queue status; clear warnings at 80/95% context; per-chat concurrency limits; web/tool budget notices.
- **Timeouts everywhere:** provider first-token/stream stall limits, tool timeouts, approval wait aborted on stop/quit, background job deadlines.
- Offline behavior: chat shows offline state and queued retry; non-AI app keeps working fully.

### 4. Multiple chats working at the same time
- Move from one global streaming state to **per-chat session state** on the server (`chatId` → runner with AbortController, queue slot, SSE subscriber set) and in the store (`sessions[chatId] { isStreaming, status, unread, error }`).
- Sidebar chat list shows live indicator (running / waiting for approval / error / unread dot). Switching chats keeps streams alive; you can open another chat, start a new one and watch both progress.
- **Local models are single-GPU:** starting a second local chat queues it with an honest status ("Waiting for the active reply to finish" / "Waiting for model"), never silently hangs; cloud chats can run in parallel up to a cap (e.g. 4) with a clear queued state beyond that.
- Abort, approval posts and transcript writes route to the correct chat; memory review stays a single vault worker; all writes stay behind the vault writer.
- Closing/reopening the app restores the list of sessions as interrupted (scenario 1), not as empty chats.

### 5. Subagents / delegation (when capability lands)
- Preset Max exposes delegation; UI shows a **team panel** inside the parent chat: one row/card per worker with name, task, status (queued/running/waiting approval/done/failed), elapsed timer, steps/tool count, current step; expandable worker log; cancel individual worker; results linked into the parent timeline; workers never write conflicting files simultaneously without a lock.
- Limits: max parallel workers from preset, per-worker timeout, permission proxy for shell approvals inherits the parent's approval UI, failures return partial result + reason.
- Foundation (session model + durable events) is designed in 5d so delegation can plug in without rearchitecting chat storage.

### 6. Preventing actions that break the app
- Atomic vault writes + pre-mutation snapshots for destructive bulk ops; memory pending/discard + activity undo; config writes validated and backed up before migration; schema migrations have backups + markers.
- External edits/conflicts: watcher + SSE refresh never clobbers unsaved agent edits; git sync conflicts pause and ask (Slice 7 stays true to this).
- Preflight health check on open / before chat: vault writable + index ok + config valid + provider reachable + model available, shown as a small status strip with fixes, not a scary banner; "safe mode" when index is broken (rebuild automatically).
- Guarded process cleanup: shell children tracked, killed on quit, orphan detection; pending approvals denied on shutdown; temp/cache files swept.
- Limits and graceful degradation: when memory retrieval fails, chat still answers with no memories; when search/web is down, tools report clearly; when review queue is stuck, UI shows status and lets you retry/clear it; bounded queues and caps.

### 7. Product-feel polish that supports recovery
- Consistent **error/warning/notice cards** + toasts with actions; suggestion popups (e.g. "Switch to a faster model?", "Compress to keep going", "Save this memory?") with one-click choices and "don't ask again".
- Empty states + skeletons + disabled-with-reason states (every disabled button says why via tooltip/inline hint); keyboard focus after recovery; loading/working feedback for every long action.
- React error boundaries per region (sidebar/chat/editor/memory page) so one crash shows "Reload this panel" instead of a white screen; global ErrorBoundary + Electron renderer crash recovery.
- Redacted diagnostics export (logs, version, provider health — never secrets) for bug reports.

## Verification approach (fault injection, not only happy paths)

- Kill the server process mid-turn → restart → recovery card + Continue completes the reply; no duplicate transcript.
- Stop mid-stream → partial text kept; Continue resumes without repeating; `run_command` child process killed.
- Provider mocks for 401/404/429/quota/500/timeout/network cut → error cards with correct actions; failover statuses visible.
- Start a second chat while the first streams locally → queued state + eventual completion; cloud model runs both concurrently.
- Corrupt index / read-only vault / missing config / invalid yaml → app opens, explains, offers rebuild/restore.
- Memory review queue persists across restart; pending approvals denied; orphan shell process detected on startup.
- Subagent workers cancellation/failure surfaces partial result without killing parent chat.

## Deliverable slices

Planned as **Slice 5d** tasks in `docs/plan-v0.1.md` (after 5c). Nothing here changes the locked 5c design except that durable queues/turn journals are already assumed and built together.
