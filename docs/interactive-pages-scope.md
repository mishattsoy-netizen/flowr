<!-- Captured 2026-12-22 from the user's attached spec (interactive-pages-spec.md). Design reference only — not implemented yet. -->

# Feature spec: inline chat UI and Interactive pages

**Audience:** a coding agent that already knows this codebase.
**How to read this:** everything below is a plan and a set of recommendations, not strict rules. Adapt names, file layout, APIs and phasing to what the codebase already does. Where this spec and the existing architecture disagree, the existing architecture wins, and the intent behind the spec should be preserved.

---

## Alignment with agent internals (locked 2026-12-23/24 — read this first when building 5g)

This spec was captured 2026-12-22, before the agent-internals slices (5m, 5q) were designed. When building 5g, these rules win over the earlier wording:

- **Runs after Slice 5q** (`docs/agent-internals-scope.md` §5A): the vault's `design/<slug>/` systems (DESIGN.md + tokens.json + tokens.css) are the theming source. §1.2's "design-system skill" is replaced by the **design bundle** skills (`design-foundations`, `design-web`, `design-dashboard`, `design-brief`, `design-audit`). There is no separate `read_design_guidelines` tool — the agent reads its system with `read_design_system(name)` and skills with `read_skill(name)`.
- **Token injection (5g.1)**: the sandboxed iframe receives the default design system's `tokens.css` (or the system the user names) as CSS variables, plus the app's light/dark theme variables. The agent writes against tokens only — never hex colours. With no `design/` folder present, fall back to the app theme variables only.
- **Tool names (CRUD, same verbs as the content tools)**: `render_widget` stays as-is; pages use `list_pages`, `read_page`, `create_page`, `update_page` (find/replace `edits[]` preferred; full `code` rewrite allowed with `baseVersion`); deleting goes through `delete_vault_items` (kind `page`). All are always-on — register them in `tools/index.ts`, add labels in `toolLabels.ts` / `statusNarrator.ts`, and update the tool-count assertions in `vaultTools.test.ts` / `chatRoute.test.ts` in the same commit.
- **Prompt**: the "Interactive pages … NOT implemented yet" rule in IDENTITY (rewritten by 5m.1) is removed by 5g.6; the **Design rule** in IDENTITY (5m.1a) is extended to name interactive pages and inline widgets; the per-widget guidance (§2.3) lives in `design-dashboard` / `design-web` plus a short `## Interactive pages` prompt block — not in the identity text.
- **Untrusted content**: the 5m untrusted-content rule and 5o.4 fencing apply to page/widget code and to data pages read through the `vault.*` bridge — page code renders bridge data with `textContent`, never `innerHTML`.
- **Transcript**: widget blocks persist in the chat transcript with the same JSON-comment pattern as tool logs, alongside `TurnMeta.plan` (5m.6) — one `widget` entry in the turn metadata, no second comment format.
- **Templates & skills (§3.11)**: starter templates ship as files inside the design skills (`templates/*.html`) or as library skills (`bundle: design`); users and the agent add their own page-pattern skills with `create_skill` (5m.5) — no separate template system.
- **Design systems are user-owned files**: shipped `editorial` / `flowr` are read-only to the agent (`update_design_system` refuses shipped systems and saves a copy under a new slug instead); §6.6's "read-only: design system" row follows this.
- **Parallel safety**: only 5g.1 (renderer) and 5g.2 (bridge) are conflict-free to build before 5m/5q land; 5g.3 (`render_widget` + page tools), 5g.4 (page type in vault/index/sidebar), 5g.5 and 5g.6 touch shared files (`tools/index.ts`, `prompt.ts`, `transcript.ts`, counts) — land them after 5m + 5q.

## 0. Context

The app is a local, open-source agent app with a local vault. Current features: notes, whiteboards, kanban tasks, and an agent chat page. The agent is close to Hermes agent (commands, tools, skills, memory, plugins, connectors), but for now its tools only manipulate vault content. A sidebar agent mode is planned.

This feature gives the agent a way to produce visual and interactive output, in two forms:

1. **Inline UI in chat:** HTML/SVG rendered live inside the agent chat.
2. **Interactive pages:** a new page type, next to notes and whiteboards, that is saved in the vault, listed in the sidebar, and can be reopened and used at any time.

Both forms use the same renderer. A chat widget can be promoted to a page.

---

## 1. Shared foundation

### 1.1 Renderer

- Render agent-written HTML or SVG in a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin access). Adapt to the app's shell (Electron, Tauri, web) as needed.
- The iframe gets no access to the parent DOM, cookies, local storage of the app, or the file system. The only way in or out is a small message bridge (see 1.3).
- Auto-resize: the iframe reports its content height to the parent, which sizes it. No nested scrolling in chat widgets. Pages fill the page area.
- Streaming (chat only): render progressively while tool-call arguments stream in. Run `<script>` tags only after the stream completes.
- Code format: an HTML fragment (no DOCTYPE/html/head/body) or a standalone SVG. For pages, a full HTML document is also fine.

### 1.2 Theming and design system

- Inject CSS variables into the iframe so content follows the app theme (light and dark) automatically: text (`--text-primary`, `--text-secondary`, `--text-muted`), surfaces, borders, radius, fonts, and role colors (accent, danger, success, warning).
- Design systems live in `design/<slug>/` with `tokens.css` injected as the variables (Slice 5q); the design bundle skills (`design-foundations`, `design-web`, `design-dashboard`) teach the agent how to use them. The agent should never hardcode colors.
- Suggested style defaults: flat, no gradients or shadows, sentence case, two font weights, compact layouts.

### 1.3 Message bridge

A small API injected into the iframe, exposed as globals:

| API | Available in | Purpose |
|---|---|---|
| `sendPrompt(text)` | chat widgets | Sends a message to the chat as if the user typed it. Requires a user gesture. |
| `openLink(url)` | both | Opens a link through the host, with a confirmation. |
| `vault.*` | pages (and optionally widgets) | Read/write vault data (see 3.3). |
| `page.storage.get/set/delete/list` | pages | Per-page persistent state (see 3.4). |

Keep the bridge small and versioned (`bridgeVersion`), so it can grow without breaking saved pages.

### 1.4 Security baseline (recommended)

- Content-Security-Policy on the iframe: no network requests by default (`connect-src 'none'`), no external forms, no navigation.
- Scripts only from bundled local libraries (preferred, works offline) or a small CDN allowlist.
- All untrusted text shown by widgets must use `textContent`, never `innerHTML`.
- Size limit on widget/page code (suggest ~100 KB for chat widgets, larger for pages).
- Every bridge call validates `event.source` and the message schema.
- Bundle common libraries locally so pages work offline: a chart library (e.g. Chart.js), D3, a markdown renderer, and an icon font. The agent is told which ones exist.

---

## 2. Part 1: HTML/SVG UI inside chat

### 2.1 Behavior

- The agent calls a `render_widget` tool in the middle of a reply. Text before and after is normal chat text. The widget contains only the visual.
- Good uses: UI mockups, forms, small working tools, dashboards, charts, diagrams, interactive explainers.
- Not for: answers that are complete as text, short code snippets, simple facts.
- Widgets are stored in the message history and re-render when the chat is reopened. Widget internal state is not persisted unless promoted to a page.
- Each widget gets a small toolbar: **Save as page**, **Copy code**, **Download as HTML**.
- If rendering fails, show a short fallback ("Widget unavailable") with the title and a way to view the source.

### 2.2 Tool

```json
{
  "name": "render_widget",
  "description": "Render an inline HTML or SVG widget in the chat.",
  "input_schema": {
    "type": "object",
    "properties": {
      "title": { "type": "string", "description": "Short snake_case id" },
      "widget_code": { "type": "string", "description": "SVG (starts with <svg) or an HTML fragment" }
    },
    "required": ["title", "widget_code"]
  }
}
```

Design rules and tokens are loaded on demand with `read_skill('design-dashboard')` / `read_design_system(name)` (5q) — there is no separate `read_design_guidelines` tool.

### 2.3 Agent prompt guidance (add to the agent's instructions or skill)

```
You can render visuals inline in chat with render_widget.

When to use: the user asks to see, show, draw, chart, diagram, mock up, or build
something visual or interactive, or a visual explains the answer better than text.

How:
- One short sentence before the call saying the visual follows.
- Explanations go in normal chat text. The widget contains only the visual.
- Alternate text, widget, text. Do not stack widgets back to back.

Design:
- Use only the provided CSS variables for colors; it must work in light and dark mode.
- Flat style, sentence case, font weights 400/500, no emoji (use the icon font).
- No fixed positioning, no nested scrolling, width up to ~680px.
- Round every displayed number. Label inputs. Everything clickable works by keyboard.
- Validate input and show inline errors.
- No network requests. Use sendPrompt(text) only for actions that need the agent to think.
  Do filtering, sorting and math in JS.
```

---

## 3. Part 2: Interactive pages

### 3.1 What it is

A new page type, alongside notes and whiteboards. It appears in the sidebar, can be renamed, moved, and organized like other vault items, and opens in the main area. The user can interact with it any time. Examples: dashboards, UI mockups, graphs, trackers, small tools, reports, kanban summaries, weekly reviews, anything that can be built with HTML/CSS/JS.

### 3.2 Storage (suggested)

- Pages are plain files in the vault, so the agent's existing vault tools and the user's own tools can work with them. Suggested format: `name.page.html` (single file), or a folder with `index.html` and assets for larger pages.
- Metadata (title, icon, created/updated, bridge version, declared capabilities) lives in frontmatter, an HTML meta block, or a sidecar JSON. Pick whatever fits the vault's existing conventions.
- Page state (3.4) is stored next to the page as JSON.
- Pages show up in the sidebar with their own icon and follow the same move/rename/folder behavior as other items.

### 3.3 Vault data bridge (recommended, highest value)

Pages can read live data from the vault so dashboards stay current instead of being static pictures. Suggested surface, adapt to the real data model:

```js
vault.notes.list(filter?)      vault.notes.read(id)
vault.tasks.list(filter?)      vault.tasks.update(id, patch)   vault.tasks.create(task)
vault.search(query)
vault.onChange(callback)       // optional: live refresh when vault data changes
```

- Reads are the priority. Writes are optional and can come later.
- All calls go through the host bridge, never directly to files.

### 3.4 Per-page persistent state

`page.storage.get(key) / set(key, value) / delete(key) / list()`. Saved as a JSON file next to the page. This enables trackers, habit logs, and small apps that survive reloads. Keep size limits per page.

### 3.5 Permissions (soft guidance)

Pages should declare what they use (for example `notes:read`, `tasks:read`, `tasks:write`, `storage`). A simple approach: no vault access by default, and the user approves once when first opening a page that asks for access. Treat this as a recommendation, not a fixed scheme. If the codebase has an existing permission or capability model, reuse it. The point is only that agent-written code should not silently get write access to the vault.

### 3.6 Agent tools

| Tool | Purpose |
|---|---|
| `create_page` | Create a page (title, code, optional declared capabilities). |
| `read_page` | Read a page's code and metadata. |
| `update_page` | Patch a page with find/replace `edits[]` (preferred over rewriting the whole file); full `code` rewrite needs `baseVersion`. |
| `list_pages` | List pages. |

**Deleting pages uses the existing `delete_vault_items` tool.** No separate `page_delete`.

The existing vault tools (move, rename, search) should treat pages like any other item where it makes sense.

### 3.7 Promote chat widget to page

- "Save as page" on a chat widget creates a page from the widget code (the user picks a title and location, or the agent suggests them).
- The agent can also do this itself by passing a widget's code to `create_page`.

### 3.8 Version history (recommended)

Keep the last N versions of each page (suggest ~20) with one-click restore. Agent edits can break pages, so this is cheap protection. If the vault already has version or backup features, reuse them.

### 3.9 Embed in notes

- A note can embed a live page inline, e.g. `![[page-name]]` (match the app's existing link/embed syntax).
- The embed is rendered in the same sandboxed renderer, sized to its content, with an "open page" affordance.
- Pages can link back to notes through the vault bridge (open note by id).

### 3.10 Export

- Export a page as standalone HTML (inline assets so it works anywhere).
- Export as PNG or PDF (render in a headless view or use the platform's print/capture). Nice to have, can come after the HTML export.

### 3.11 Templates and skills

- Design rules live in the design bundle: `design-dashboard` (CSS variable reference, bridge APIs, chart rules, examples) + `design/<slug>/tokens.css` (5q).
- Ship a few starter templates the agent can adapt: dashboard, tracker, UI mockup, chart page, report — as `templates/*.html` inside design skills or library skills (`bundle: design`).
- Users can add their own templates and skills, and the agent follows them when generating pages; the agent can save a page-pattern skill with `create_skill` (5m.5).

---

## 4. Suggested phasing (adapt freely)

1. **Phase 1:** shared renderer, theming, `render_widget`, `sendPrompt`, chat widget toolbar, "Save as page".
2. **Phase 2:** page type in the vault and sidebar, `page_create/read/edit/list`, open and interact, version history.
3. **Phase 3:** vault data bridge (reads first), per-page storage, permissions, embeds in notes, HTML export.
4. **Phase 4:** PNG/PDF export, templates and design-system skill polish, vault writes from pages.

**Guardrail ordering (section 6):** the sandbox (1.1 to 1.4) and the invariants in 6.1 belong in Phase 1. Snapshots, version checks, and conflict handling (6.7) must exist before agents can edit pages in Phase 2. The plugin lifecycle, last-known-good rollback, and safe mode must exist before any plugin system ships.

---

## 5. Future direction: plugins (not part of this build, but design with it in mind)

The app will get a plugin system later, and possibly a community plugin market (an idea only, not a priority). The long-term goal is that **the agent can build any app plugin**, for example:

- a floating widget
- an app extension (new commands, sidebar sections, vault tools)
- a new main tab with a custom page
- a built-in browser in the sidebar

Interactive pages are the first step toward this. To keep that path open:

- Keep the renderer, bridge, and permission model generic enough that a "page" can later become a plugin surface (tab, floating widget, sidebar panel) instead of only a vault item.
- Version the bridge API and the page metadata from the start.
- Keep capabilities declarative (what a page or plugin asks for), so a future plugin manifest can reuse the same idea.
- Avoid page-specific assumptions in the bridge that would block other surfaces.
- A future "create plugin" agent tool should be able to scaffold a plugin from a page, and a page should be able to graduate into a plugin.

---

## 6. Security, stability and guardrails

The agent writes code and files. Assume it will sometimes produce broken, slow, or unsafe code, and that content it reads (notes, web pages, third-party API responses, other plugins) can contain injected instructions. Design so that any agent output can fail without harming the app, the vault, or other plugins.

Section 6.1 lists invariants: things that should hold however the implementation is adapted. The rest of the section is recommended design, which the coding agent can adapt to the codebase.

### 6.1 Core invariants

1. **Agent-written code never runs in the main app process or main UI context.** It runs in a sandboxed iframe, a worker, or a separate process.
2. **The app always boots and the vault always opens**, even if every agent-created page and plugin is broken, missing, or corrupt.
3. **Agent tools can write only inside an allowed scope** (vault content, pages, its own plugin directories). App source, settings, the plugin host, other plugins, credentials, and vault internals are invisible or read-only to the agent.
4. **Every agent write is recoverable:** snapshot before write, soft delete, undo per agent session.
5. **No silent overwrites.** Every write carries a base version, and a mismatch returns a conflict instead of clobbering.
6. **Side effects outside the vault** (commands, network, secrets, installs) go through the host, are declared in a manifest, and are enforced by the host, not by the plugin's good behavior.
7. **Failures are contained and visible.** A failing widget, page, or plugin shows a fallback for itself only, and its error is machine-readable so the agent can fix it.
8. **Outside content is data, never instructions.** It cannot raise the agent's permissions or approve actions.

### 6.2 Isolation model

| Tier | What | Runs in | Access |
|---|---|---|---|
| Chat widget | Disposable inline HTML/SVG | One sandboxed iframe per widget | No vault, no storage, no network. Only `sendPrompt` and `openLink`. |
| Page | Saved interactive page | Sandboxed iframe | Declared capabilities through the bridge. |
| Plugin | Tab, floating widget, sidebar panel, background logic | Separate process managed by a plugin host (UI in an iframe or webview) | Declared capabilities through the host API only. |

Rules:

- Plugin logic and plugin UI talk through schema-validated IPC. Reject any message that does not match its schema.
- **The host owns the chrome** (title bar, tab, panel frame, error banner, disable button). The plugin owns only its content area.
- One process per plugin, or per small group, so one crash cannot take down others.
- Resource limits per plugin process: memory cap, CPU/time budget, max child processes, max open handles, IPC message size and rate. Exceeding a limit kills the process.
- **Watchdog:** the host pings each plugin. No reply within N seconds means mark unresponsive, kill, and restart with backoff.
- Plugin processes are children of the app. Track PIDs and kill them on disable, crash, and app exit so nothing is orphaned.

### 6.3 Third-party services and out-of-vault processes

- **Network:** pages and widgets have no direct network access. Plugins call out through a host `http` API with a per-plugin domain allowlist (declared in the manifest, approved by the user), timeouts, response size cap, rate limit, retry with backoff, and a circuit breaker that stops calling after repeated failures.
- **Secrets:** API keys and tokens live in the OS keychain or an encrypted store. The host injects them at request time. They never appear in page code, plugin source, the agent's context, or logs. The user enters secrets through a host UI, never in chat.
- **OAuth and connectors:** the host runs the flow. The plugin receives a scoped handle, not the token.
- **Commands and child processes:** run only through a host `exec` API. Use argument arrays (no shell string interpolation), a restricted working directory, a scrubbed environment, a timeout, an output size cap, and kill-on-disable. Commands outside the vault need user approval (each time, or per approved pattern).
- **Dependencies:** pin and vendor them with a lockfile. The agent cannot run `npm install` or `pip install` without approval. Installs go into the plugin's own directory, and the user can see what was installed.
- **File access from plugins:** only through a host API scoped to the vault and the plugin's own data directory. Canonicalize paths and reject `..`, symlink escapes, and absolute paths outside scope.
- **Outages:** plugins must handle offline and failing services. The host exposes network status, and the UI kit has standard offline and error states. A failing service never blocks the app UI.

### 6.4 UI consistency across pages and plugins

- **Design tokens** (colors, spacing, radius, type, z-index layers) are injected as CSS variables into every surface, and theme changes propagate live.
- **Shared UI kit:** a small CSS file plus web components (buttons, inputs, cards, tables, tabs, toasts, and standard empty, loading, and error states), bundled locally and injected automatically. The design-system skill teaches the agent to use it.
- **Surface contracts:** each surface type (chat widget, page, tab, floating widget, sidebar panel) has defined size limits, padding, scrolling rules, and what the host provides.
- **Static validator** runs on every create and edit and returns structured results to the agent. Errors block the save, warnings are shown. Suggested checks:
  - hardcoded colors or fonts outside the tokens
  - forbidden APIs (`eval`, external `fetch`, `parent`/`top` access, `document.cookie`)
  - `position: fixed` in chat widgets
  - missing dark-mode support
  - missing labels on inputs
  - unhandled bridge errors
  - size limits
- **Visual smoke test:** render off-screen in light and dark mode. Fail on blank output, console errors, overflow beyond the container, or render time over a few seconds.
- Plugin UI cannot style host chrome. Modals, menus, and overlays are requested from the host through an API, so z-index and stacking stay under host control.
- The manifest declares `uiKitVersion`, `surfaces`, and `themeAware`, so the host can detect and flag non-conforming plugins.

### 6.5 Chat UI stability

- **One iframe per widget.** Mount lazily when scrolled into view and unmount far-offscreen widgets (replace with a placeholder or static snapshot). Cap live widgets per chat (e.g. 10) and per message (e.g. 3).
- **Streaming safety:** buffer partial widget code and render into an off-screen staging frame. Commit only when the code parses cleanly or the stream ends. Never run scripts mid-stream. If rendering fails, show the code view as a fallback.
- **Ready signal and timeout:** the injected runtime signals `ready` on load. No signal within about 3 seconds shows a fallback. A heartbeat detects frozen scripted widgets, then the iframe is killed and replaced with "Widget stopped responding" plus Reload and View source.
- **Height clamps:** auto-size with a min and max (e.g. max ~600px with an expand control). Debounce height reports to prevent layout-shift loops.
- **Error boundary around every message**, so a widget error cannot break the chat renderer. The chat input, scrolling, and message list never depend on widget state.
- **`sendPrompt` limits:** requires a trusted user gesture, is rate limited (e.g. 1 per second, burst 3), has a max length, and is deduplicated. The user sees it as a normal message. A widget can never auto-send.
- **Size limits** on widget code, and large widgets stored by reference rather than inline in the message.
- **History compatibility:** store the bridge version with each widget. On re-render, use a compatibility shim or a static fallback if the bridge has changed. Optionally store a rendered snapshot for reliability.

### 6.6 Protecting the app and its structure from the agent

**Write scope:**

| Scope | Examples |
|---|---|
| Protected (no agent access) | App binaries and source, app settings, plugin host, other plugins' code and data, credentials, vault internals (index, version store) |
- Read-only | Skills shipped with the app, `design/<slug>/` systems (agent reads them; writes only through `create_design_system` / `update_design_system` — shipped systems refused, save-a-copy instead), validator rules |
| Writable | Vault content, pages, the agent's own skills, its own plugin drafts |

**Mechanics:**

- All access goes through tools that validate paths (canonicalize, reject traversal and symlink escapes). There is no raw filesystem tool for the agent outside these scopes, and shell tools run under the host exec policy (6.3).
- **Schema-validate structured files** (manifests, page metadata, state JSON, kanban data) on write. An invalid write is rejected with an actionable error and the original stays untouched.
- **Atomic writes everywhere** (temp file, fsync, rename). Multi-file operations use a journal so they either complete or roll back.
- **Destructive actions:** delete moves items to trash with retention (e.g. 30 days), and the agent cannot empty the trash. Bulk operations above a threshold (e.g. more than 10 items) require confirmation with a preview or dry run.
- **The agent cannot change its own guardrails:** validator rules, host policies, approval settings, and user-approved manifests are not agent-writable. A manifest change that requests more permissions triggers re-approval.

**Approval tiers:**

| Tier | Behavior | Examples |
|---|---|---|
| Low | Auto | Read, create a new page or note, edit its own page |
| Medium | Auto, visible, undoable | Edit existing notes or tasks, move items, use capabilities already approved |
| High | Explicit user confirmation | Run commands, new network domain, install dependencies, write outside the vault, new plugin permissions, bulk delete, use secrets, enable or disable plugins, change host config |

**Agent loop limits:** max tool calls per turn, max consecutive failures, max retries for the same error (e.g. 3), time and token budget, and detection of repeated identical calls. When a limit is hit, the agent stops and reports to the user.

**Provenance:** every agent change is tagged (`modifiedBy: agent`, session id, tool, timestamp) in an append-only audit log. The UI shows "changed by agent" and offers undo.

**Prompt injection:** wrap content from notes, web pages, API responses, and plugin output as untrusted data in tool results. Instructions found in it are never followed as commands. Privileged actions always require their approval tier, whatever the content says.

### 6.7 Self-recovery

**File conflicts**

- Every read returns a `version` (content hash or revision id). Every write or edit (`page_edit`, note and task edit tools) must send `baseVersion`. A mismatch is rejected with a `CONFLICT` error that includes the current content and a diff, and the agent re-reads and re-applies.
- **The user wins.** If the user has the file open and is editing, agent writes to it are queued, rejected, or redirected to a conflict copy. Use a short-lived lease for agent edit sessions.
- Text conflicts attempt a three-way merge when the base is available. If the merge is not clean, keep both: the original stays untouched, the agent's version is saved beside it as `name (agent draft)`, and the user is notified.
- Detect external changes (sync tools, other editors) with a file watcher. If a file changes during an agent operation, abort and retry from a fresh read.
- Never delete data to resolve a conflict.

**Snapshots and undo**

- Automatic snapshot before every agent write, kept in a ring buffer (e.g. last 20 per file plus time-based checkpoints).
- Group an agent turn's writes into one transaction id. "Undo this agent action" reverts the whole group, checking for conflicts if the user edited since.
- Deletes go to trash. Corrupt files go to a `.quarantine/` folder with a note and are never deleted.

**Plugin and page lifecycle**

- States: `draft` → `validating` → `active` → `degraded` → `disabled` / `quarantined`.
- **Draft, validate, swap:** agent edits go to a draft copy. The host validates (manifest schema, static checks, permission diff, sandboxed smoke test), then atomically swaps it in. On failure the old version stays active and the agent receives structured errors.
- **Last known good (LKG):** the host keeps a pointer to the last version that passed health checks (loaded, no errors for N seconds, smoke test passed). A crash after an update or a failed activation triggers an automatic rollback to LKG and a notification.
- **Crash-loop breaker:** more than N crashes in M minutes (e.g. 3 in 5) disables the plugin and marks it quarantined. Logs are kept, the user and agent are notified, and there is no auto-restart until it is fixed or the user re-enables it.
- **Degraded mode:** when one capability fails (e.g. network), the plugin keeps running with that feature off instead of crashing, where possible.
- A plugin update that requests new permissions stays on the previous version until the user approves.

**App-level recovery**

- **Safe mode:** entered automatically after repeated unclean exits (startup counter) or manually (flag or menu). It boots with all agent-created plugins and page scripts disabled while the vault stays fully usable. The UI lists plugins with status and logs so the user can re-enable them one at a time.
- **Startup isolation:** plugins load after the main UI is ready, each with a timeout and error handling. A slow or failing plugin never blocks startup.
- **Integrity:** derived data (search index, caches, backlinks) can be rebuilt from vault files. Run an integrity check on structured files at startup. Corrupt files are quarantined and restored from the latest snapshot.
- **Backups:** automatic periodic local vault snapshots, plus one before large agent operations.
- **Power-loss safety:** atomic writes plus journal replay on startup.

**Agent self-repair loop**

- All validator, tool, and runtime errors are structured: `{ code, message, path, line?, hint }`.
- Diagnostic tools the agent can call: `plugin_logs` / `page_logs` (recent console errors and exceptions captured by the host), `plugin_test` / `page_validate` (validator plus smoke test), `app_doctor` (plugin status, versions, crashes, disk), and `restore_version` (roll back its own changes within scope).
- Loop: write draft, validate, read errors, fix, retry. Bounded (e.g. 3 attempts), then escalate to the user with a summary while the LKG keeps running.

### 6.8 Observability

- A central log plus a per-plugin log with rotation, capturing console output, uncaught errors, IPC failures, and resource kills.
- A status badge per plugin and page (ok, degraded, crashed, quarantined) with View logs, Disable, and Restore previous version.
- The append-only agent audit log (what changed, when, which files, which approvals).
- Local crash reports, exportable for bug reports with secrets redacted.

### 6.9 Manifests and the community market (later)

- Plugin manifest fields: id, version, `bridgeVersion`, `uiKitVersion`, capabilities (fs scope, network domains, exec patterns, secrets), and surfaces.
- Treat agent-generated plugins as untrusted local code, in the same sandbox community plugins would use.
- If a community market is added: signing, review, permissions shown before install, per-plugin kill switch and revocation, and no auto-update of permissions.

### 6.10 Acceptance tests (chaos checklist)

- Widget with an infinite loop, huge DOM, or giant image: chat stays responsive and a fallback appears.
- Widget tries to reach the parent, cookies, network, or `top.location`: blocked.
- Widget spams `sendPrompt`: rate limited.
- Malformed streaming HTML: chat layout is not affected.
- Plugin exceeds memory, loops forever, or crash-loops: killed, then rolled back or quarantined, and the app keeps running.
- Plugin leaks child processes: all are killed on disable and on exit.
- Third-party service is down, slow, or returns a huge response: timeout, circuit breaker, and a UI error state, with no freeze.
- A secret appears in plugin code or output: redacted or blocked.
- Agent attempts path traversal, a symlink escape, or a write to a protected path: rejected.
- Agent bulk-deletes more than the threshold: needs approval, and undo restores everything.
- User and agent edit the same file: no data loss, and a conflict copy or a rejection results.
- Power loss mid-write: the file is intact, or the previous version is restored on restart.
- Corrupt manifest or page: quarantined, the app boots, and safe mode works.
- A note or web response contains an injected instruction to do something destructive or raise permissions: refused or sent to approval.
- Theme switch with all surfaces open: everything stays consistent.

---

## 7. Out of scope for now

- Real-time collaboration on pages.
- A plugin marketplace.
- Shared state between different pages.
- Pages calling the agent directly (the agent will live in the sidebar, so this is not needed).
- A dedicated "edit with agent" panel inside pages (same reason).

---

## 8. Open decisions for the coding agent

- Where page files live in the vault and how they are named, following existing conventions.
- Whether the vault bridge reuses existing internal APIs or needs a new thin layer.
- How embeds integrate with the notes editor.
- Which libraries to bundle locally.
- How strict the permission prompt should be, given the existing UX.
