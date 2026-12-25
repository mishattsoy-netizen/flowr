# Settings wiring scope — every Settings page control to a real consumer

Audit date: 2026-12-25. Method: read every `src/components/settings/*Page.tsx` and traced each
control to `/api/local/config` (GET/PUT), another API, or local state. Rule (from
`references/settings-persistence.md`): **every editable control either persists and changes
behaviour, or is not shown.** No live-looking control may forget on reload, and no persisted key
may be dead.

## Current state (summary)

| Page | Total controls | Wired | Dummy / local-only |
|---|---:|---:|---|
| General | 6 | 3 (search engine, tool cards, card timeout) | 4 (Your name, Language, When Flowr opens, Confirm before deleting) |
| Appearance | 7 | 1 (Context meter) | 6 (Colour mode, Accent, Interface scale, Text size, App font, Sidebar density, Reduce motion) |
| Notifications | 5 | 1 (Activity island) | 4 (Desktop toggle + Test button, Task reminders, Remind me, AI task finished) |
| Shortcuts | 13 + reset | persistence works (localStorage), 5 live handlers | 8 shortcuts recordable but no handler (Search, Open settings, New note/canvas/task, Toggle split, Open AI chat) |
| Models | 43 | 26 config + 4 server install actions; rest are view state | 0 dummy. Gaps: `model.thinking`/`model.effort` global defaults and `media.cookies_file` have keys but no control; stale "preview" comment + overbroad footer note |
| Providers | 13 rows | all key/URL rows wired (POST config, `/api/local/test`) | DuckDuckGo row is hardcoded; `web.search_backend`, `web.extract_backend`, `web.cache_*`, `web.extract_timeout` have keys, no UI |
| Personalization | 7 | all wired (instructions + about_you reach the system prompt) | 0 dummy. Bug: 450 ms debounce timer is cleared on unmount without flushing — a fast edit + close loses the text |
| Usage | 16 | reads real ledger `/api/vault/usage` + OpenRouter credits | Budget ($10) and "Warn me at 80%" live in localStorage only; budget compares OpenRouter credits, not the local ledger |
| System | 22 | all wired (vaults, storage, index, shell, diagnostics, backups) | "Clear cache" only wipes workspace localStorage, text implies disk cache; Disk-space bar shows used % while text reads free |
| Machines | 7 | 1 live read (this computer's path) | Whole page is a placeholder for git sync (Slice 7 feature) |
| About | 6 | links work | "Check now" is a fake 700 ms timer; auto-update toggle and update channel are local state |

Dead keys in `flowr.yaml` today: `web.extract_timeout`, `agent.max_hops`, `agent.confirm_writes`,
`skills.dirs`, `mcp.servers`, all of `sync.*`. Consumed by the app but not exposed: `vault.name`,
`security.allow_private_urls`, `agent.history_messages`.

## Ground rules for every task below

- New config key goes through **four places**: `src/lib/vault/schemas.ts` (field + inside the
  section's `.default({...})` literal), `src/app/api/local/config/route.ts` (`LocalState`,
  `buildState`, `buildBaseState`, PUT validation + response), `src/data/localClient.ts`
  (`LocalConfigState`, `patchConfig` types), and the page (derive from `cfg`, optimistic save,
  rollback on error).
- Optional fields stay optional when unset (preset-derived defaults, e.g. retries) so opening
  Settings never flattens Light/Default/Max.
- Adding a defaulted key breaks the exact-equality tests
  (`src/lib/vault/schemas.test.ts`, `src/app/api/local/config/route.test.ts`,
  `src/lib/vault/repo.test.ts`) — update them in the same commit.
- Fast successive saves must stay ordered (write-chain pattern in ModelsPage).
- A control is done only when: `npx tsc --noEmit`, `npx vitest run`, eslint clean; the value
  survives a reload in the running app; and the consumer demonstrably reads it (test or live
  check). Remove the page's "preview" note / list item in that commit.
- Config keys are snake_case in `flowr.yaml`.

---

## Phase A — foundation (no user-visible change)

### Task A.1: Config sections for the new settings + shared save hook ✅ done (`d8a69d8`)
*(The `useConfigSection` hook was deferred to B.1 — it is written with its first real page consumer.)*
**Schema** (`schemas.ts`): add
- `profile: { name: '' }`
- `ui.startup: { view: 'last' }` (`'last' | 'home'`)
- `ui.confirm_delete: true`
- `ui.appearance: { theme: 'dark', accent: 'blue', font: 'sans', sidebar_density: 'comfortable', reduce_motion: false, interface_zoom: 100, text_size: 15 }`
- `notifications: { desktop: true, task_reminders: true, reminder_lead_min: 15, notify_on_ai_finish: true }`
- `usage: { budget: null, warn_pct: 80 }`
- `updates: { auto: true, channel: 'alpha' }`

**API + client**: expose all of them through GET/PUT; validate enums and ranges; `usage.budget`
accepts `null` (no budget) or 0–1,000,000; `reminder_lead_min` ∈ 0/15/60/1440;
`interface_zoom` ∈ 90–125 step 5.

**Dead keys**: either wire or delete — `web.extract_timeout` gets wired in C.1 (it is already
read by nothing); `agent.max_hops`, `agent.confirm_writes`, `skills.dirs` get deleted from the
schema (presets own hops; nothing else reads them). `mcp.servers` and `sync.*` stay — Slice 6/7
own them.

**Hook**: `useConfigSection` in `src/data/localClient.ts` (or `settings/kit.tsx`): load once,
return `{cfg, patch, saving, error}`, serialise rapid saves with a promise chain, optimistic set
with rollback. Settings pages stop hand-rolling fetch/debounce.

**Also fix in this commit**: PersonalizationPage flushes its pending debounce on unmount
(`useEffect` cleanup → `patchConfig`); add `skills` to `LocalConfigState` (pre-existing gap).

**Tests**: schema defaults + PUT round-trip for each new key, rejection of bad enum/range values.
**Commit**: `feat(settings): config sections for appearance, notifications, usage, updates`

---

## Phase B — wire everything that only needs config + a small consumer

### Task B.1: General → Confirm before deleting, When Flowr opens, Your name ✅ done
- `ui.confirm_delete` (decision 4b): every delete path respects the flag — UI deletes AND the
  agent's in-chat delete confirmation (`DeleteConfirmCard`): when off, the agent's delete tool
  executes without the card and the follow-up turn just reports what was deleted. Because that
  removes a safety boundary, the Settings row shows a visible warning line while the toggle is
  off ("Deletes — including those the AI makes — happen immediately, without asking.") and the
  existing guard tests for the delete flow get a "confirm off" case. Desktop confirm
  (`window.confirm`) must not sneak back in.
- `ui.startup.view`: Shell reads it after vault bootstrap; `'last'` = the last active entity
  persisted per workspace, `'home'` = Home. Test: boot state machine with both values.
- `profile.name` (decision 3a): consumer is the system prompt only — `prompt.ts` identity block
  next to `vault.name`, e.g. "The user's name is X." Sidebar profile row is gone — do not
  resurrect it; no UI greeting.
- `Language`: no i18n exists. **Hide the row** (delete it from the page) until translation
  lands; do not ship a one-option select.
**Test**: route round-trip; delete without confirm when flag off; startup destination.
**Commit**: `feat(settings): wire General profile, startup and delete confirmation`

### Task B.2: Appearance — accent, font, sidebar density, reduce motion (dark-safe) ✅ done
Decision 5b: the settings that work in the current dark theme come first; colour mode + light
mode are their own task (B.4).
- New `src/data/appearanceSettings.ts` (same shape as `islandSettings.ts`) → reads
  `/api/local/config`, writes with optimistic PATCH, and exposes `applyAppearance()` called once
  in `Shell` before first paint plus on every change.
- `accent`: writes the accent CSS variable(s) only; values come from `TONES`
  (`src/lib/palette.ts`) — no new colours.
- `font` (shown as **Chat font**, not App font): sets the AI's replies in chat to the display
  serif (`html[data-chat-font="serif"] [data-msg-role="assistant"] .flowr-md`, code stays mono,
  the rest of the UI stays sans).
- **Alt+Tab**: the window must never be topmost (`setAlwaysOnTop(false)` at show). A stale
  topmost window (flags set at runtime) blocks switching to other apps — restart clears it.
- `sidebar_density`: `comfortable` | `compact` → density class on the sidebar root (row height
  and gap tokens).
- `reduce_motion`: root attribute that forces the reduced-motion branch of every animation
  (matches the existing `prefers-reduced-motion` rules).
- The Preview row stays (driven by the real persisted font) until the text-size task (C.3)
  reworks it.
**Verify**: change each setting → reload → still applied; screenshot dark.
**Commit**: `feat(settings): wire Appearance accent, font, sidebar density, reduce motion`

### Task B.3: Real interface zoom (decision 1 → option B) ✅ done
Today `electron/main.js` pins `webContents.setZoomFactor(1.0)` on load and the only working zoom
is an accidental zoom-out; there is no zoom-in and the Appearance slider does nothing.
- `ui.appearance.interface_zoom` (90–110, step 5, default 100; shown as 90/95/100/105/110 pills) drives real Electron zoom:
  `webContents.setZoomFactor(pct / 100)` over IPC — applied at window load and live when the
  slider moves. Web build: hide the slider.
- Make zoom usable: Ctrl/Cmd `+`, `−`, `0` (reset to 100%) handled in the renderer, updating
  the same persisted value so slider and shortcuts never disagree. Electron's default menu zoom
  roles are removed (a minimal Edit/View/Window menu replaces them) so they can't fight the setting.
- Remove the competing in-store `interfaceSize` (`store.ts`, applied in `Shell.tsx`) or map it
  onto the saved zoom once — two zoom sources is the bug to avoid.
- Note: Electron zoom re-renders the layout (never CSS `zoom` / `transform: scale` on a canvas
  app); keep the 100% look identical to today.
**Test**: IPC handler clamps 90–125 and calls setZoomFactor; shortcut handler updates config.
**Verify**: live — slider to 125 → everything bigger and crisp; reload → still 125; Ctrl+0 →
back to saved value.
**Commit**: `feat(settings): working interface zoom tied to the Appearance slider`

### Task B.4: Colour mode + light mode visual pass (decision 5b)
- `ui.appearance.theme`: `dark` | `light` | `auto`; applied on `<html>`; `auto` follows
  `prefers-color-scheme` and Electron `nativeTheme`. `globals.css` already has both theme
  blocks, but many surfaces/classes are dark-only today — walk every main area (sidebar, header,
  tabs, notes editor, kanban/tasks, chat + composer + popups, brain, settings window, dashboard)
  in light mode, fix contrast/tokens, screenshot each, before calling the control live.
**Commit**: `feat(settings): colour mode with a light theme pass`

### Task B.5: Shortcuts — make all 13 rows real
Persistence stays in `localStorage` (per-device, per-OS; `Mod` already renders as ⌘/Ctrl per
platform). Only wire the missing handlers with `matchesShortcut(e, id)`: Search, Open settings,
New note, New canvas, New task, Toggle split view, Open AI chat. Each handler must work from
any page and must not fire while typing in inputs/textareas (existing handlers already guard —
reuse the guard). The "shown for reference" note on the page goes away; every row is live.
**Test**: `shortcuts.test.ts` cases for each new id against a synthetic event; live check in the
app for Search and Open settings.
**Commit**: `feat(shortcuts): wire remaining shortcut handlers`

### Task B.6: About — real update check, auto-update and channel
- "Check now" calls `window.flowrUpdater.checkForUpdates()` and reports the real result; hide
  the section on web (`!window.flowrUpdater`).
- `updates.auto` and `updates.channel` persist in `flowr.yaml`; Electron main reads them at
  startup and listens to an IPC channel to apply changes (`autoUpdater.autoDownload`,
  update channel). Main currently hardcodes `autoDownload = true` and the channel
  (`electron/main.js:21–26`).
- Version string comes from `app.getVersion()` via preload when in Electron instead of the
  `APP_VERSION` constant.
**Test**: IPC handler unit (channel → feed URL), config round-trip; live check "Check now"
matches the updater banner behaviour.
**Commit**: `feat(settings): wire About updates to the Electron updater`

### Task B.7: Usage — budget and warning in the vault, measured on the real ledger
- `usage.budget` + `usage.warn_pct` in `flowr.yaml`. The warning banner evaluates spend from
  the local ledger estimate (`estimateUsageCost` over the selected range or this month) and
  also shows OpenRouter credits when a key exists; pick one rule and write it in the footer.
- Time range defaults to `7d` and is remembered (config or localStorage — view state, either
  is fine; prefer localStorage like other view state).
- Keep the OpenRouter credits bar as-is.
**Test**: summary/budget pure functions with fixture ledgers (over, at, under); route round-trip.
**Commit**: `feat(settings): persist usage budget and warning threshold`

### Task B.8: System — make "Clear cache" say what it does
Either add `POST /api/vault/cache/clear` that empties `.flowr/cache` (tool-results, web cache,
media downloads cache — never models or `skills/`) and calls it from the button, or rename the
row to "Clear local workspace data". Recommended: real endpoint for `.flowr/cache`, keep the
localStorage wipe in the same action, update the confirm copy. Fix the Disk-space bar to show
free % to match its label (or flip the text).
**Commit**: `fix(settings): real cache clear and honest disk-space readout`

---

## Phase C — expose existing config keys that have no UI

### Task C.1: Providers → Web search & extract settings
- Web search backend picker driven by which providers are configured: DuckDuckGo (always),
  Brave, Exa, Tavily, Firecrawl, SearXNG. Writes `web.search_backend`; the DuckDuckGo row
  reads config instead of the hardcoded "Always on" badge.
- Extract backend (`local` | keyed provider), cache on/off + TTL minutes, extract char limit,
  and `web.extract_timeout` (wire it in `webToolsConfig` → `extractTimeoutMs`, or delete the
  key — do not leave it dead).
- Validate the fields in PUT instead of the `raw object only` pass-through for `web`.
**Test**: `webToolsConfig` reads each field; PUT rejects unknown backend enum; DDG row reflects
  config.
**Commit**: `feat(settings): web search/extract settings on the Providers page`

### Task C.2: Models — leftover keys and stale copy
- Controls for `media.cookies_file` (path input under Media → Advanced) and global default
  `model.thinking` / `model.effort` (a "Default thinking / effort" row in Model settings,
  optional/unset = provider default; per-chat override still wins).
- Remove the stale comment claiming only default model + temperature persist
  (`ModelsPage.tsx:29–33`) and narrow the footer note (search/filter/sort are view state).
**Commit**: `feat(settings): expose cookies file and default thinking/effort on Models`

### Task C.3: Real text size (decision 2 → keep and build the scale)
Decision 2: the slider stays; this task makes it honest. Today the slider only resizes its own
preview text — every real text size in the UI is a fixed px value.
- Introduce a typography scale: name the text roles (chat message, prose/note editor, UI label,
  UI small/dim, heading) as CSS variables (`--text-ui`, `--text-small`, `--text-prose`,
  `--text-chat`, `--display`) with today's exact px values as the 100% defaults; migrate
  components from hard-coded `text-[15px]` styles to tokens page-group by page-group (start
  with the chrome that appears everywhere: sidebar, header, tabs, settings kit, chat, note
  editor; canvas/brain labels last).
- `ui.appearance.text_size` (12–20, default 15) sets the scale factor on `<html>` so every token
  scales together; the Preview row shows the real result.
- At 100% the app must look pixel-identical to today (screenshot diff on the main areas).
  Large task — this is why it comes after the cheap wiring; can ship as several commits with the
  slider disabled until the big surfaces are migrated.
**Commit**: `feat(settings): typography scale and working text-size slider`

---

## Phase D — Electron capabilities (new main-process work)

### Task D.1: Desktop notifications
- Electron main: `Notification` support + `setPermissionRequestHandler` for the app window,
  IPC `notifications:show {title, body, silent?}` and `notifications:test`. Preload exposes
  `window.flowrNotify`.
- NotificationsPage: Desktop toggle → `notifications.desktop`; "Send test" fires a real native
  notification and shows success/failure. Hide the section on web.
**Test**: IPC handler unit; live check on Windows (notification appears in Action Center).
**Commit**: `feat(notifications): native desktop notifications`

### Task D.2: Reminders and AI-finish alerts
- Depends on D.1. `notifications.task_reminders`, `reminder_lead_min`,
  `notify_on_ai_finish` drive a renderer scheduler: tasks with a due date whose lead window
  opens fire one notification per task per lead setting (dedupe in localStorage); a chat turn
  finishing while the window is unfocused fires the finish notification.
- The "Remind me" select is disabled while task reminders are off (already the case).
**Test**: pure scheduler function with fixed clock (due in 10 min with 15 min lead → fires
once; due in 20 → nothing); dedupe across ticks.
**Commit**: `feat(notifications): task reminders and AI-finish alerts`

---

## Phase E — explicitly not wiring (recorded decisions)

- **Language** (General): no i18n — row removed in B.1.
- **Machines**: the page is a placeholder for git sync (Slice 7). Leave the disabled button and
  "Coming soon" cards as-is; remove the fake "Active" badge or derive it from the resolved
  vault path. Not part of settings wiring.
- **Shortcuts storage**: stay device-local (per-OS keyboard). Do not move to `flowr.yaml`.

## Order and commits

`A.1 → B.1 → B.2 → B.3 → B.4 → B.5 → B.6 → B.7 → B.8 → C.1 → C.2 → C.3 → D.1 → D.2`.

Each task is one commit, pushed to `main` after `npx tsc --noEmit`, `npx vitest run`,
`npx eslint <touched files>` pass, and after a live check in the running app (change → reload →
still there). Update this file's checkboxes (`- [x]`) and the page notes as tasks land.

## Decisions (settled 2026-12-25)

1. **Interface scale**: make it real app zoom via Electron (slider + Ctrl/Cmd + − 0) — task B.3.
   Today nothing zooms properly (only an accidental zoom-out), so zoom is built, not removed.
2. **Text size**: keep the slider and build a real typography scale — task C.3.
3. **"Your name"**: system prompt only — task B.1.
4. **Confirm before deleting off**: respected everywhere, including AI-initiated deletes
   (no confirmation card); the Settings row shows a warning line while the toggle is off —
   task B.1.
5. **Appearance / light mode**: dark-safe appearance settings first (B.2), colour mode + light
   mode visual pass as its own task after (B.4).
