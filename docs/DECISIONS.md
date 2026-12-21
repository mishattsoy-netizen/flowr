# Decisions

Short records of the choices that shaped Flowr Local. Newest last.

## 2026-12 — Pivot to local-first, open source
Claude Cowork, Cowork/Code, AFFiNE and AppFlowy closed the "AI + notes + canvas in one app" gap. The SaaS version had no edge left. What survived: a visible, user-editable **Brain graph**, one agent with access to **all** content, and — new — content stored as plain files any agent (Claude Code, Hermes, Cursor) can read without the app. Flowr Local is that. MIT, portfolio-grade.

## 2026-12 — Fork-clean, new repo
Public `mishattsoy-netizen/flowr` starts with fresh git history from a curated copy of the private `flowr-app`; cloud code (auth, Supabase, billing, admin, Telegram, router) is deleted, not disabled. The private repo keeps the cloud app and tag `restore-point-pre-local`. No `isLocalMode()` branches — there is one mode.

## 2026-12 — Files are the truth, SQLite is only an index
Vault folder (`~/Flowr`) holds markdown + JSON. `.flowr/index.sqlite` (FTS5) is disposable and rebuilt from files. Sync is git. This is what makes the vault agent-readable and future-proof.

## 2026-12 — Borrow structure, don't invent
- Hermes: `config.yaml`-style settings (`flowr.yaml`), `AGENTS.md` context file, `skills/<name>/SKILL.md`, plugin folders, web-extract budget (15k chars, 75/25 head-tail) and disk cache with footer.
- Claude Code: Agent Skills standard (frontmatter), plugin manifest ideas, `/skill` commands, MCP usage.
- Obsidian (+ obsidian-kanban): markdown-backed boards, files-first vault, plugin manifest style.
- agents.md: `AGENTS.md` as the cross-tool context convention.

## 2026-12 — Agent engine: TypeScript loop in-app, MCP both ways
The engine is a TS tool-calling loop over a model client (`AgentEngine.stream()`), with a tool registry. MCP client merges external tools; Flowr itself is an MCP server so Claude Code / Hermes can use the vault + Brain. Hermes (Python) is never imported; it can be reached via MCP or its gateway API later. Engine stays swappable behind the interface.

## 2026-12 — One writer process
The Next server forked by Electron owns vault, index, watcher, agent, MCP, git. Renderer uses HTTP + SSE only. Electron main = window, updater, PDF export, reveal, folder picker.

## 2026-12 — Free-first web tools, no hardcoded keyless endpoints
`web_search` defaults to DDGS, `web_extract` to a local fetch → Readability → Markdown pipeline. Optional free-tier keys (Brave, Exa, Tavily, Firecrawl) or self-hosted SearXNG improve reliability; the chain always falls back to the free path. Hermes's ring of vendor keyless endpoints was deliberately not copied (unstable, not ours). SSRF rules and cache as in Hermes.

## 2026-12 — Git sync through the system `git` binary
No bundled libgit2. Auto-commit + push on change/interval; pull is rebase+autostash. Conflicts are never auto-resolved: rebase aborts, the user picks keep-local or discard.

## 2026-12 — Note markdown: one converter, documented losses
Three parsers and two serializers inherited from the old editor collapse into `lib/vault/noteFormat.ts` (`blocksToMarkdown` / `markdownToBlocks`). Cosmetics that markdown cannot carry (underline, strike, inline colors, alignment, image grids, blocked link type) degrade as documented in `docs/mvp.md` §17.3. `Entity.id` is the only stable cross-reference.

## 2026-12 — Providers settings page
One Settings → Providers page for every key and endpoint (AI: Ollama, LM Studio, OpenRouter, Gemini API; Web: Brave, Exa, Tavily, Firecrawl, SearXNG). Keys live in `.flowr/.env`, selection in `flowr.yaml`; API exposes only `configured` + `last4`. Missing keys are a normal state.

## 2026-12 — Connectors: Telegram first, Hermes-style interface
Telegram is kept and rebuilt as the first connector: in-process module in `src/lib/connectors/`, Bot API long polling (no webhook — works behind NAT on a laptop), token in `.flowr/.env`, allow-list of chat IDs, same agent loop and tools as the in-app chat, transcript in `chats/`. One `Connector` interface from day one so Discord/Slack/email and plugin-provided connectors bolt on later. The old Supabase-account-bound Telegram stack is not ported.

## 2026-12 — Note editor: keep custom, freeze features for v0.1
The custom block editor stays because it is close to done and defines the `EditorBlock[]` model the note markdown contract builds on. No new block types in v0.1 — only fixes the round-trip tests require.

## 2026-12 — Agent parity with Hermes is the target, in two waves
v0.1 delivers the core loop, providers, tools over all content, Hermes-style web tools, Brain injection, context file, skills, MCP, connectors. v0.2+ adds cron, sub-agents, hooks, browser automation, session_search, history compaction, Brain auto-capture. The engine/registry/connector interfaces are designed so these are additions, not rewrites.

## 2026-12 — Settings rebuilt around connected-first providers and one page per concern
The first Settings window (three tabs, a wall of empty key fields, model picking on the Providers page) was rejected as raw. Confirmed design in `docs/design-settings-plugins.md`: a small settings kit (sections, rows, switches, sliders, segmented pills), grouped nav (General / AI / Vault / App), Providers showing only connected services first with an inline Connect flow for the rest, Models owning default + fallback chain + temperature slider + chat-picker visibility, and new General, Appearance, Notifications, Shortcuts, Personalization, Usage, System, Machines and About pages (UI first, wiring later). Plugins becomes a full page view with a static connector/skill catalog; the sidebar gains Search and Plugins above the profile box. No default-workspace setting — creation stays contextual (New Page → Unsorted, + on workspace/group → inside it). All shortcut labels are OS-aware (no ⌘ on Windows).

## 2026-12 — Canvas engine: fork Excalidraw, Flowr UI on top
The custom canvas (slices A–F, most of it unstarted) is abandoned for v0.1; the code stays in the old private repo. Excalidraw (MIT) is vendored into `vendor/excalidraw/` at a pinned commit so its toolbar, menus and panels can be replaced outright with Flowr's chrome and design tokens — embedding the npm package would only allow CSS reskinning of the in-canvas UI. Upstream is copied once, not tracked; upgrades are a deliberate re-vendor. Scene files stay ours: `{formatVersion:1, id, title, background, scene}` in `.flowr.json`.

## 2026-12 — Whiteboard: tldraw-style UX instead of Excalidraw fork (supersedes #19)
Excalidraw is dropped from the v0.1 scope. Flowr's canvas becomes a tldraw / Claude-Whiteboard-style whiteboard (floating pill toolbars, contextual style bar with shape picker + text-size menu + pen presets, blue connector drag handles with elbow routing and mid-segment waypoints, arrow label popover, "Ask AI" pill). Full feature inventory and the engine choice (tldraw SDK licence vs own engine with tldraw-like chrome) live in `docs/whiteboard-scope.md`. Vault format stays `.flowr.json`; an adapter maps engine state ⇄ `CanvasFile`. Not started — scoped 2026-12-20.

## 2026-12 — Shell tool right after Slice 5; Hermes parity wave-2 scope file
The user wants the agent to code, use paid API models, eventually create Flowr plugins (custom widgets, app customization, interactive UI inside chats/notes) and scheduled routines. A `run_command` tool (approval modes ask/allowlist/auto, deny list, timeout, vault-only workdir, audit log) becomes Slice 5b immediately after the agent loop. The rest of the lighter Hermes-parity plan (more providers + failover + usage, routines/cron, full plugins + widgets, browser via MCP) is scoped in `docs/hermes-parity.md` (work order 2a–2e). Browser stays MCP-based — not built into the core.

## 2026-12 — Chat composer: Claude-style single pill + Hermes model picker (task 5.9b)

The composer shows **one** pill on the right, `Model · Effort`, instead of separate model picker and effort pills. Its popover follows Claude's layout: current model row, `Effort →` flyout (Thinking switch for reasoning-capable models, level list with Recommended/✓, explanation line), `More models →` swapping the panel to a Hermes-style model picker (search, provider filter, Favorites / OpenRouter / Local / Gemini groups, effort tags, footer Refresh / Add custom / Edit models). The old Regular/Max + Thinking + Advisor popup is dropped — Advisor and response styles are not carried over.

The `+` popup follows Claude's attach menu: Upload · Attach from vault (note / canvas / workspace…) · Add from GitHub (visible but disabled, not wired). The tools button next to `+` stays unchanged for now.

Effort/thinking are real provider parameters (verified against each provider's docs before coding); streamed reasoning becomes a collapsible "Thinking" block; models with unknown capability simply don't show the controls. Chat display preferences (Show thinking · Compact/Extended tools · Process after answer Show/Collapse/Hide) live in `flowr.yaml` under `ui.chat` so they sync through git. Tool chips stay compact and the process stays visible after the answer by default.

For 5.9 the chat surface is rebuilt as a clean vault-backed chat store + view: the legacy chat slice in `src/data/store.ts` and the Supabase-era `AIAssistant` chat UI are not revived.

## 2026-12-21 — Memory & initiative model locked
One memory store per vault; multi-brain retired; Brain canvas kept as Map view. Notes stay separate from memories (memories may link notes/folders/workspaces as sources). Background review runs after replies (Hermes-style fork, simplified) with saving slider Off/Low/Default/Often and Ask-before pending proposals + in-chat chip. Budget presets Low 1k · Default 2k · High 6k · Ultra 20k (per-memory 150/300/500/1000) + Custom with `effective = min(setting, 40% × context window)` clamp. Memory page has Cards/Grid/Map views, groups, search, Ask Flowr input, Pending area, real stats/activity, settings sheet; About you + Custom instructions stay user-authored in Settings → Personalization and are surfaced as read-only "From you" cards. Prompt is cache-first: stable prefix (identity/rules/tools/AGENTS/instructions/skills) + history, all memory/date content in a small dynamic tail before the current message. Full design: `docs/memory-design.md` (plan Slice 5c).

## 2026-12-21 — Reliability workstream queued right after Memory
After Slice 5c the next slice is **5d — Reliability & real-product scenarios** (`docs/reliability-scope.md`), before Slice 6: quit/crash recovery + durable turn journal, stop→continue, error/quota/limit cards with fixing actions, concurrent chat sessions, resilient background jobs, preflight health checks, backups/undo/safe mode, process cleanup, subagent visualization foundation, failure-UX polish + fault-injection tests. Principle: persist before needed, every failure has a next step, prevent before repair, isolate failure.

## 2026-12-21 — Attachments & rich input queued as Slice 5e
Chat input becomes attachment-first: Ctrl+V images/files, drag & drop, multi-file upload; large pastes (> ~3,000 chars / >60 lines) become Text attachment cards instead of flooding the textarea; PDFs/text extract server-side; images/videos only sent when the selected model's capabilities allow (OpenRouter/Gemini/Ollama/LM Studio registry), otherwise Send is blocked with a "Switch to a vision model" hint — never garbled binary or silent drops. Attachments persist in vault `assets/chat/` for saved chats, temp cache for temp chats; transcript stores metadata. Scope: `docs/attachments-scope.md`; plan Slice 5e (after 5d).

## 2026-12-21 — Slice 5c implemented
Memory store + brain migration, cache-first prompt (stable prefix, date + memories in dynamic tail), background review queue/prompts (saving slider, ask-before pending, background model), Memory API, Ask Flowr proposals, Memory page (Cards/Grid/Map, budget bar, Pending, From you, activity, settings sheet), wired Personalization, in-chat proposal chip. Old Brain canvas remains as Map view; old brain tools/API kept for compatibility. Deferred to 5d: review consolidation pass, SSE memory events (chip polls pending), live background-review smoke retry.


## 2026-12-21 — Memory UX revision
- Memory editing moved to a node-details-style popup (`MemoryDialog`) with percentage size bar, serif title, icon/pill rows, archive/delete footer and per-memory Ask Flowr strip; inline card/new-memory editors removed; pending Edit uses a `Popup`.
- Temporary memories now require an absolute end date (`active_until`); removed `memory.temporary_ttl_days` default lifetime; rewrite ops preserve the existing end date.
- Groups are user-manageable (add / remove any except `Other`, memories reassigned to `Other`, removed defaults restorable via `.groups.json` `removed` list).
- Labels: Always included (replaces pinned/core profile) and When relevant (replaces On demand); stats grid removed; page lead shortened; Ask card made visible; no dashed empty states and From you empty state dimmed; no personal placeholder examples.
- `POST /api/memory/ask` accepts `target_memory_id` for the per-memory change request strip.


## 2026-12-21 — Memory polish pass
- Cards: sans titles, dim last-edited line, counts next to group headings; popup enlarged with boxed title/body, tighter label→control grid, optional Starts + required Ends on via custom Calendar popover, 3+ tags in pill, red delete hover; custom Flowr Tooltips throughout memory UI.
- Memory page budget bar reflects all active stored memories (Always included = pinned/core; When relevant = the rest).
- Segmented supports option icon/color; saving and budget tabs coloured; Appearance theme/context-meter/font/density tabs show icons.


## 2026-12-21 — Chat landing redesign and one sidebar
- The left sidebar no longer swaps to a memory browser when Memory opens: New Chat, Temp Chat, Memory and the date-grouped chat history stay in place; only the main page changes. Memory uses a library (`LibraryBig`) icon everywhere it is a nav item, not the brain icon; the old `MemorySidebarContent` component is removed.
- New Chat and Temp Chat empty states now mirror modern chat landing pages: centered hero (Flowr star + time-based “Good evening/afternoon/morning”, or dashed-circle + “Temporary chat” with privacy line), composer directly underneath, and three starter prompts below. Clicking a starter fills the composer and focuses it (does not auto-send). Starter sets differ for temporary chats (talk it through, draft a message, brainstorm) to avoid vault-writing suggestions.
- On the empty landing the page title header is hidden and the composer is rendered inside the scroll area; once a thread exists the normal title header returns and the composer docks at the bottom. Switching chat/temp clears the draft.
- Top tab temporary-chat detection now reads the active chat store (`mode === 'temp'`) in HeaderBar/ColumnHeader instead of the legacy store flag, so New Chat does not keep a stale “Temporary Chat” tab label.


## 2026-12-21 — Memory popup tiles, unified delete colour, context meter cleanup
- Memory popup parameters are now a 2-column grid of filled tiles (Importance, Group, Always include, Temporary, Tags, Applies to; temporary dates below in a full-width panel). Controls fill the tile width with a chevron; descriptions for Always include/Temporary moved into hover Tooltips (Info icon); Controls say On/Off so nothing is left blank on the right.
- Unified delete language through CSS utilities: `popup-item-danger` (menu rows: red `#E0796F` text/icon + `rgba(229,72,77,.10)` hover wash), `delete-hover` (icon buttons: same red/wash on hover), `btn-delete-solid` (confirm buttons: `#E5484D` base, `#CC3A40` hover, white text). Applied across memory cards/dialog/group management, context/chat/note menus, canvas/editor/tracker/SpaceSwitcher and all confirm modals (PopupButton/SettingsButton danger).
- Memory view Segmented gets LayoutList / LayoutGrid / Map icons. Segmented options keep a constant font weight (font-medium) in active and inactive states; TasksWidget tabs likewise.
- Removed the new-chat / temp-chat background glow (no blurred fade behind the hero).
- Context popup: single context bar only (BudgetBar `hideBar` for the breakdown under the Compress now button); Date & time merged into System & tools; compress-disabled reason ("Needs at least 5% of context used.") moved into a Tooltip on the button.


## 2026-12-21 — Unified semantic palette + memory popup refinements
- Central palette (`src/lib/palette.ts` + Tailwind `@theme` overrides in `globals.css`): blue `#2A78D6` (primary actions, toggles, progress bars, To do/Low), amber `#D9A441` (Medium priority, In progress, warnings/suggestions), red `#E5484D` (danger, delete, Overdue, High/errors; hover solid `#CC3A40`; soft wash 15%), green `#22C55E` (Done, complete/success), purple `#8B5CF6` (Today, Design), cyan `#06B6D4`, pink `#EC4899`, orange `#F97316`, grey `#7C8597`. Tailwind red/amber/blue/emerald/green/violet/purple families are remapped through `@theme` so existing utility classes resolve to the same hues; hardcoded hexes across components were replaced; tag swatches/group colors/task columns/custom palette all read from `palette.ts`. Memory groups use the shared swatches (Personal pink, Preferences blue, Work amber, Design purple, Health green, Development cyan, Other grey).
- Delete hover is now the deeper red (`#E5484D` text/icon + 15% red wash), matching popup delete buttons and High priority pills; solid delete buttons `#E5484D` → `#CC3A40`.
- Memory popup: dropdown chevrons point right when closed and rotate down when open (MemoryDialog pills and kit `Select`); switch tiles (Always include, Temporary) are 44px one-liners (label left, switch right, no On/Off text) and sit below Tags and Applies to; popup spacing tightened so turning Temporary on fits at 720px viewport with no scrollbar; title is sans (`DM Sans` 22px medium); memory body text dimmed to bone-70.


## 2026-12-21 — Danger system, synced menu system, opaque tone surfaces, accent lock
- **Accent palette locked:** Settings → Appearance swatches now come from `TONES` — Flowr blue `#2A78D6`, Violet `#8B5CF6`, Cyan `#06B6D4`, Amber `#D9A441`, Red `#E5484D`, Graphite `#7C8597` (old dusty rose `#C75B7A` and off-palette teal/violet/amber/graphite values removed).
- **Opaque tone fills:** every colored low-opacity background/border (`bg-red-500/15`, `bg-[#D9A441]/15`, `bg-[var(--brand-blue)]/20`, `color-mix(...transparent)` in components) is replaced by opaque tokens `--tone-{blue,amber,red,green,purple,cyan,pink,orange,gray}-{soft,strong,border}` mixed against a fixed `--tone-base` per theme (`#2A2A28` dark, `#ECEBE9` light). Pills/tabs/buttons therefore render identically on sidebar, cards, popups and dashboard surfaces.
- **Two danger types:** (1) soft danger rows/icons — red text/icon always at medium weight, transparent rest state, red soft fill on hover (`flowr-menu-item-danger` / `popup-item-danger`; card/editor icon buttons use `danger-soft` / `delete-hover` with a persistent soft-red fill and stronger red on hover). (2) main danger buttons — `btn-danger` used by `PopupButton danger`, `SettingsButton danger`, chat delete card, task inspector delete, erase-all-data and memory bulk delete; always filled with the red tint and **red text/icon**, never white text or neutral→red hover, stronger red fill on hover.
- **Menu system synced:** one shared token block + classes (`flowr-menu`, `flowr-menu-item`, `flowr-menu-item-danger`, `flowr-menu-divider`) drives every options popup: task right-click and submenus, sidebar file/chat/workspace three-dot menus, chat `+` menu and model/effort/agent picker, note editor and block options menus, settings Select/RowMenu, tab `+` popup, Plugins add menu, vault options, canvas layer menu. Legacy `popup-glass-small`/`popup-item` classes share the same CSS rules. Canonical metrics: surface `#2A2A28` (`--app-panel`), radius 12px, padding 4px, gap 2px, row min-height 30px (`5px 10px`), row text 13px regular 400, danger rows 500 medium, icon 15px, divider `2px 6px`. Change the tokens/CSS once and every menu follows.


## 2026-12-21 — Danger button experiment: all danger controls solid red
- Correction to the previous entry: main danger actions (delete popups, chat delete confirmation) stay solid bright-red buttons with white text/icon, mirroring the solid blue action buttons; they are NOT red-on-dark-tint. User asked to try the same solid-red white-text treatment on **every** danger/delete control (options Delete rows, card/editor icon deletes, menu items, task/memory/brain deletes) and revert if it looks wrong.
- Implemented as a final override block at the end of `globals.css`: `.btn-danger`/`.btn-delete-solid` = `background var(--tone-red) #E5484D`, white text/icon, medium weight, `.btn-pop`-style inner highlight + shadow, hover `#CC3A40`; `.flowr-menu-item-danger`/`.popup-item-danger`/`.danger-soft`/`.delete-hover` = solid red fill, white text/icon, hover `#CC3A40`. Reverting = delete that final block (restores the soft red-fill/red-text danger system from `afa6006`).


## 2026-12-21 — All-red danger buttons: darker dimmed idle, brighter hover
- User asked for a bit darker red and the effect on all red buttons: idle dimmed/lower opacity, bright on hover. Values in the final `DANGER SYSTEM — 2026-12-21` block of `globals.css`: `--danger-btn-idle: #C93A3F`, `--danger-btn-hover: #DC4449`, idle `opacity: .84`, hover `opacity: 1` (white text/icon + btn-pop shadow on `.btn-danger`; solid red on menu/icon danger controls too). Also applied to the composer Stop recording pill and Stop generating square (`btn-danger`), so every red button follows the same idle→hover rule. Blue buttons are unchanged.


## 2026-12-21 — 3D stroke+shadow red danger buttons (reference values)
- User supplied exact reference: hover `#913021` with 100% white text, idle `#5A2821` with 70% white text, with a 3D effect (stroke + shadow) on every red danger button.
- Final `DANGER SYSTEM — 2026-12-21` block in `globals.css`: `--danger-btn-idle: #5A2821`, `--danger-btn-hover: #913021`, borders `#7D3A2E` → `#B35440`, idle text `rgba(255,255,255,.70)` → white; every danger class (`.btn-danger`, `.btn-delete-solid`, `.flowr-menu-item-danger`, `.popup-item-danger`, `.danger-soft`, `.delete-hover`) gets `border: 1px solid` + layered 3D shadow (inner top highlight, inner bottom shade, hard bottom edge, soft drop shadow), stronger on hover. Whole-button opacity is gone — idle dimness comes from the darker fill + 70% text as in the reference.


## 2026-12-21 — Red danger buttons use the exact blue `.btn-pop` effect
- Replaced the heavier custom border/shadow with the exact blue action-button effect: no border, `box-shadow` identical to `.btn-pop` (`inset 0 1px 0 rgba(255,255,255,.15), inset 0 -1px 0 rgba(0,0,0,.08), 0 1px 2px rgba(0,0,0,.26), 0 2px 5px -1px rgba(0,0,0,.14)`), same for idle and hover, on every danger class. Reference colours/text unchanged: idle `#5A2821` at 70% white, hover `#913021` at 100% white. Verified computed shadow is string-identical to the blue "New page" button.


## 2026-12-21 — One red everywhere + 3D danger effect on priority pills/badges
- Global red semantic moved to the danger-button family: `TONES.red = #913021`, `toned.redDeep = #5A2821`; Tailwind red/rose overrides, `--tone-red`, `--color-danger`, hardcoded `#E5484D` values, chat meter danger color and canvas red swatch now use `#913021`. Button idle stays `#5A2821`; hover `#913021`. So all red accents share one hue family.
- Added shared `.danger-3d` (idle `#5A2821` + 70% white + same `.btn-pop` shadow; hover `#913021` + white) and applied it to red priority pills (High/Overdue across task card/inspector/menu/memory/brain), red warning/error boxes (ChatPage, MemoryPage, BrainPanel, legacy ChatMessage), red badges (MemoryCard, SystemPage, TaskInspector overdue) and the Popup danger icon badge (`Popup` `iconTone="danger"` on delete/confirm/erase/warning popups). The popup bin icon is now a dark-red 3D circle with white 70% glyph matching the idle Delete button.
- Tests updated: `palette.test` expects red `#913021`/redDeep `#5A2821`; `meter.test` expects toneColor danger `#913021`.


## 2026-12-21 — Brighter red for red status/priority dots
- Added `TONES.redBright = #E5484D` for small red dots so they pop on dark surfaces while text/buttons keep the `#913021` / `#5A2821` danger family. Updated Overdue column dot (`KanbanColumn`), overdue status dots (`TaskInspectorPanel`), overdue/High dots in TaskContextMenu, SmartTaskStack overdue dot, memory High dot, and DetailsMode High dot to `#E5484D`. Verified live Overdue dot computed `rgb(229,72,77)`.


## 2026-12-21 — Correction: main red #913021 everywhere; #5A2821 only on delete button idle
- User correction: main red is `#913021`. Use it for red dots, priority-pill text, and as the basis of priority-pill backgrounds (`--tone-red-soft` is mixed from `#913021`); error boxes/badges return to soft red tint + `#913021` text. Removed `.danger-3d` from pills/badges and removed the `#E5484D` bright dot exception (`TONES.redBright` removed; `Popup` `iconTone` removed; popup bin icon is again the neutral badge with a `#913021` glyph).
- Only delete/danger buttons stay dimmed: idle `#5A2821` (70% white) → hover `#913021` (100% white) with the `.btn-pop` shadow.
- Verified live: Overdue column dot `bg-red-500` resolves `rgb(145,48,33)`; popup bin icon glyph `rgb(145,48,33)`; Delete button idle `rgb(90,40,33)` with dim text and `.btn-pop` shadow.


## 2026-12-21 — New red values: main #B13523, dark/dimmed #5E261B
- Main red updated from `#913021` to `#B13523` everywhere (TONES.red, Tailwind red/rose, --tone-red, --color-danger, hardcoded component hexes, canvas red, meter danger color, tests). Dark/dimmed updated from `#5A2821` to `#5E261B` (TONES.redDeep, delete-button idle bg). Delete/danger buttons: idle `#5E261B` + 70% white + `.btn-pop` shadow → hover `#B13523` + 100% white. Dots, pill text, pill bg soft mix, error boxes and badges use main `#B13523`.
- Dev server restarted after the change (HMR had stale globals.css). Verified live: popup Delete idle bg rgb(94,38,27) / text rgba(255,255,255,.7), hover bg rgb(177,53,35) / white; bin icon glyph rgb(177,53,35); Overdue dot rgb(177,53,35).


## 2026-12-21 — Red tokens updated again: main #CC3925, dark #692D21
- Main red `#B13523` → `#CC3925`; dark/dimmed `#5E261B` → `#692D21` everywhere (TONES, Tailwind reds, `--tone-red`, `--color-danger`, delete-button vars, hardcoded component hexes, canvas red, meter danger color, tests). Delete buttons idle `#692D21` + 70% white + `.btn-pop` shadow → hover `#CC3925` + 100% white; dots/pill text/pill soft bg/error boxes/badges use `#CC3925`.
- Dev server restarted for stale CSS; verified live: idle bg rgb(105,45,33) / 70% white, hover rgb(204,57,37) / white; bin icon glyph and Overdue dot rgb(204,57,37).


## 2026-12-21 — Composer stop/recording buttons use main red; recording gets 3-bar indicator
- Composer Stop generating square and Stop recording button now use a new `.btn-main-red` utility: main red `#CC3925`, white text/icon, exact `.btn-pop` shadow (`--danger-btn-shadow`), hover brightness 1.1 — NOT the dimmed `#692D21` used for delete buttons idle. So only delete/danger buttons stay dimmed.
- Recording state is now a wider h-9 button with the same styling, containing an animated three-bar white indicator (`.rec-bar` 3px bars, staggered 0.15s/0.3s, `flowr-rec-bar` 0.9s keyframes height 5px→15px) + `Recording` label; aria-label stays "Stop recording". Reduced-motion fallback disables animation. Browser mic test hit headless `NotAllowedError: Permission denied`, so live recording-state click wasn't exercised; CSS/DOM probe confirmed bg rgb(204,57,37), white text, same shadow, 3 animated bars, width 85px.


## 2026-12-21 — Web provider pill in chat steps
- Steps now show which web provider ran the tool, as a neutral pill (`h-[21px] rounded-[6px] bg-bone-6 px-1.5 text-[11.5px] font-medium text-bone-70`) right after the step title and before the query/URL hint: `Searched the web [Tavily] latest news headlines`, `Read a page [Free] benchleader.com/…`.
- Added `parseWebProvider` + `webProviderLabel` in `src/lib/agent/toolLabels.ts` (pure, tested): reads `provider: tavily` / `(provider: ddgs).` from `web_search` detail and `Provider: jina-reader` from `web_extract` detail (detail already persists provider, no backend/tool-output changes needed). Mapping: tavily/brave/exa/firecrawl/searxng keep their names (`SearXNG` special case); ddgs/duckduckgo/local/jina-reader → `Free`. Cached flag is ignored. Unknown ids title-cased.
- Live checked in saved chat "top 10 ai models": `Searched the web [Tavily] …`, `Read a page [Free] benchleader.com/…`; pill computed bg `rgba(233,233,226,0.06)`, color `rgba(233,233,226,0.7)`, 21px high, 11.5px. StepsBlock render is in `src/components/chat/StepsBlock.tsx`.


## 2026-12-21 — Slice 5d Reliability implementation (durable turns, error cards, sessions, health, backups)
- **Durable turn journal** (`src/lib/agent/turnJournal.ts`): every streaming turn appends JSONL events synchronously to `.flowr/state/turns/<chatId>.jsonl` (start/user/status/text/thinking/tool_call/tool_result/approval/usage/done/error). `recoverTurnJournal`/`listRecoveredTurns` reconstruct partial text, completed steps, denied pending approvals; truncated last line ignored. Journal removed after transcript write; `GET/DELETE /api/ai/chat/journal?chatId=` returns/discards dirty turns. Recovery UI: `RecoveryCard` (Continue/Retry/Discard) under a synthetic message; partial text + steps preserved.
- **Stop / Continue / Retry**: server per-chat stop endpoint `POST /api/ai/chat/stop {chatId|turnId}` aborts only that turn and denies its approvals. `chatRoute` accepts `mode: 'continue' | 'retry'`; both reuse the last user transcript turn (never append a duplicate user message). Continue feeds existing partial assistant text (or `partialText` from a crash journal) + instruction; Retry excludes the trailing failed/error assistant turn. Stopped turns persist partial text with `TurnMeta.stopped`; failed turns persist `TurnMeta.error` (AgentErrorInfo) so the card survives reload; transcript parser emits meta-only stopped/error turns. Client `continueReply`/`retryReply`/`discardRecovery`, slash `/continue` `/retry`; stopped message shows `Stopped by you` + Continue.
- **Per-chat sessions** (`src/lib/agent/sessions.ts`, `TurnSessionRegistry`): local providers are single-slot queued ("Waiting for the active reply to finish…"), cloud cap 4 ("Waiting for an available slot…"); registry tracks turnId/chatId/AbortController/approval ids, `stop` targets one chat/turn, `SessionBusyError` rejects duplicate live turn for same chat. Client `chatStore.sessions` + background transcript buffers keep streams running across chat switches; sidebar rows show running (blue pulsing dot) / waiting-approval (amber) / error (red) / unread (blue) badges; `isStreaming` now mirrors only the active session.
- **Error taxonomy** (`src/lib/agent/errors.ts`): `classifyAgentError` maps keys/model/local-down/loading/429/quota/context/timeout/5xx/network/busy → title + message + hint + action buttons + details/retryAfterMs. Loop error events now carry provider/status/retryable; chat SSE/HTTP error frames are envelopes `{error, code, title, message, hint, actions, details, retryAfterMs}` (raw cause kept in `error` for older clients). `ErrorCard` shows title/cause/hint + action buttons (Retry with retry-after countdown, Open Providers/Models/Usage/System, Compress, New chat, Switch model) and collapsible Raw data; persisted in TurnMeta.
- **Health & safe mode**: `GET /api/vault/health` runs checks (vault writable, index, config, provider reachability/keys, model, memory queue, orphan shell pids, interrupted turns); `POST` runs repairs (`rebuild_index`, `repair_config`, `retry_memory`, `clear_memory`, `cleanup_orphans`). `HealthStrip` above the composer shows warnings with fix buttons and dismiss signature (localStorage until problem changes). Corrupt index is closed/quarantined to `index.sqlite.corrupt-<ts>` and rebuilt (`safeMode` marker); invalid `flowr.yaml` never bricks boot — it is snapshotted, defaults returned, marker shown, update/repair rewrites valid YAML. Memory review jobs now record attempts/lastError, stay queued for retry (max 3) instead of silently dropping, queue resumes on vault open and via health retry; clear queue action.
- **Backups / risk prevention**: `.flowr/backups/{deleted,config,restore}/<stamp>/<rel>` snapshots before every file delete and every flowr.yaml write; `listBackups` + `restoreBackup` + `/api/vault/backups` GET/POST restore (rebuilds index); writer now fsyncs temp file + best-effort dir and retries Windows rename EPERM/EBUSY/EACCES. Shell children tracked in `.flowr/state/processes.json`; `cleanupOrphanProcesses` detects/kills; `/api/vault/flush` aborts sessions, denies approvals, kills tracked children, flushes writer; Electron `before-quit` calls flush then tree-kills forked server; renderer crash reloads once/twice with limit. `ErrorBoundary` wraps sidebar/page/split panels; `app/error.tsx` + `global-error.tsx` added. Settings → System Reliability section exports redacted `/api/vault/diagnostics` JSON and restores recent snapshots.
- **Subagent foundation**: `src/lib/agent/workers.ts` worker event reducer/limits/summary + tests; `TeamPanel` component (status pill, elapsed timer, steps, expandable log, cancel, partial result) wired to optional `UiMessage.workers`.
- **Tests**: new `errors.test.ts`, `turnJournal.test.ts`, `sessions.test.ts`, `workers.test.ts`, `reliability.test.ts` (config corruption, index safe mode, writer backups, orphan cleanup, memory queue retry/clear), `chatRoute` reliability tests (stop isolation/partial save, continue reuse, crash partial continue, retry no duplicate user, journal endpoint), chatStore reliability tests (error envelope, continue/retry, recovery discard, background streaming/session switch). Full suite **1072 passed / 97 files**, tsc + eslint clean.
- **Open follow-ups**: live Electron + LM Studio fault-injection run (kill mid-turn, stop→continue, error cards) was not executed in this turn because the turn ran unattended after delegation results (browser execution blocked); Flowr-Test has a real interrupted journal (`k_fb59556c`, "what do you knwo about me?") ready for the recovery-card live check — do not discard it. Real usage/quota metering in Settings → Usage remains mock; TeamPanel awaits a delegation tool. Electron window needs a restart to pick up the new `before-quit`/renderer-recovery main-process code.
