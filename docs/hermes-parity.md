# Lighter Hermes parity — wave-2 scope (after v0.1)

> Captured 2026-12-20. Goal: the Flowr agent feels like Hermes (tool-calling loop, skills, plugins,
> routines, shell, browser) but lighter — vault-first, local-friendly, safe defaults. Nothing here
> is in v0.1 except the hooks noted. Each section becomes its own slice when started.

## Order of work

| # | Area | When |
|---|------|------|
| 2a | Shell tool `run_command` with approvals | ✅ done — Slice 5b (`policy.ts`, `run_command`, approval bridge + card, Settings → System → Shell) |
| 2b | More providers + failover + usage/cost | after 2a |
| 2c | Routines (cron jobs) | after 2b |
| 2d | Flowr plugins + interactive widgets | after 2c (extends Slice 6.4 tools-only loader) |
| 2e | Browser via MCP browser server | any time after Slice 6.2 (MCP client) |

---

## 2a — Shell: `run_command` (Slice 5b)

Why: the user will use paid API models and wants the agent to code — that needs a real shell.
Kept lighter than Hermes: no terminal backends, no PTY, no Docker sandbox. Foreground commands +
timeout first; background/PTY later.

- **Tool**: `run_command { command: string, workdir?: string, timeout_s?: number }` → `{ exit_code, stdout, stderr, truncated }`.
  `cwd` defaults to the vault root; `workdir` must resolve inside the vault (reject traversal).
- **Run**: `child_process.spawn` with the OS shell (`cmd /c` on Windows, `/bin/sh -c` elsewhere),
  env stripped of API keys (`KNOWN_KEY_NAMES`), output capped (keep head 8 KB + tail 4 KB, mark truncation),
  timeout kill (default 60 s, max 600 s), stdout/stderr merged in arrival order.
- **Approval (the core of it)**: three modes in `flowr.yaml` → `shell: { mode, allow, deny, timeout_s }`
  - `ask` (default): every command shows an approval card in chat — **Run once** · **Always allow `<prefix>`** · **Deny**.
  - `allowlist`: only commands whose program is in `allow` (e.g. `git`, `npm`, `node`, `python`) run without asking; everything else asks.
  - `auto`: no prompt (explicit opt-in, warning in Settings).
  - `deny` prefixes always block (`rm -rf /`, `format`, `shutdown`, `curl … | sh`, `git push --force`, writes outside the vault) — evaluated before the allowlist.
- **Where it runs**: server side (the vault service), so it works from chat, Telegram, routines, and MCP alike.
- **Log**: `.flowr/logs/shell.log` (JSON lines: time, command, cwd, exit, who approved). No secrets.
- **Never**: interactive prompts (a command waiting on stdin is killed at timeout), sudo/uac elevation.
- **Settings → System**: Shell section — mode segmented control, allow/deny list editors, timeout,
  warning text; approval decisions persisted in `flowr.yaml`.

## 2b — Providers, failover, usage

- v0.1 ships Ollama, LM Studio, OpenRouter, Gemini. Wave 2 adds **Anthropic**, **OpenAI**, **DeepSeek**
  and a generic **OpenAI-compatible** provider (custom base URL) — same `ModelClient` interface.
- **Failover chain**: the Models page already lists fallbacks — wire them: a provider error (429/5xx/timeout)
  retries the next model and tells the user in the chat chip.
- **Tool-call compatibility flag per model** (some models have weak/no native tool calling →
  text-mode tool parsing fallback or "no tools" warning).
- **Usage page live**: tokens in/out per model per day from response usage fields; estimated cost for
  paid providers from a small price table; local models show token counts only.

## 2c — Routines (cron jobs)

- Files in the vault: `routines/<slug>.yaml` (`name`, `schedule` cron 5-field, `prompt`, `model?`, `enabled`,
  `shell: allow|ask|deny`, `deliver: [notification, telegram?]`, `timezone?`) — plain files, git-synced.
- Scheduler in the vault service (own timer or `node-cron`); missed runs (app closed) are skipped and noted, not replayed.
- Each run is a normal agent turn through the same engine (tools + approvals per the routine's `shell` policy);
  transcript written to `chats/` (`routine_<slug>`), run log to `.flowr/runs/<slug>.jsonl`.
- UI: **Routines** page from the sidebar — list with next run, last result, Run now, pause toggle,
  create/edit form; "New routine" also available from chat ("every Monday at 9 …" → proposes YAML, user confirms).
- Safety: a routine with `shell: ask` runs shell as denied when it triggers while nobody is at the desk.

## 2d — Flowr plugins + interactive UI

Extends Task 6.4 (tools-only `plugins/<id>/plugin.yaml` loader) into the full Hermes-style plugin model:

- **Manifest** `plugins/<id>/plugin.yaml`: `name`, `version`, `description`, `author`, `provides`:
  `tools`, `commands` (slash commands), `hooks` (`on_note_save`, `on_chat_turn`, `on_task_complete`, `on_routine_run`),
  `skills`, `connectors`, `widgets`, `ui` (slots).
- **Tools**: `tools/*.ts|js` modules exporting `{ name, description, parameters, execute }` — loaded by the
  server with the same `ToolDef` contract as built-ins (plugin tools are namespaced `<plugin>__<tool>`).
  Loader validates the manifest with zod, fails soft (plugin marked error in Settings → Plugins, no crash).
- **Interactive UI (the headline feature)**:
  - **In chat**: a built-in tool `show_widget { widget, props }` → the chat renders a plugin-registered
    React component (widget catalog built from `plugins/<id>/widgets/*.tsx`, compiled by the Next app)
    inside the assistant message. Widget buttons can send a follow-up (`data-hermes-send`-style:
    a widget action → `chat.sendMessage(prompt)` or a tool call) — the same idea as Hermes desktop widgets.
  - **In notes**: a fenced directive block ```` ```flowr-widget <id> <json-props> ```` that the note
    renderer mounts as a live widget (editor shows the directive, preview renders the component).
  - Built-in example widgets: task picker, kanban mini-board, brain node preview, quick capture form.
- **App customization**: manifest `ui.slots` — sidebar utility links, header buttons, settings pages,
  theme tokens (CSS variables); enabled/disabled per plugin in Settings → Plugins (already a page).
- **Trust**: plugins are local code in the vault with full server access — Settings shows a trust badge
  and requires an explicit "Enable" click (never auto-run on vault open).

## 2e — Browser (via MCP, not built-in)

- Don't build a Playwright stack into the core. Use the Slice 6.2 MCP client to connect a browser MCP
  server (Playwright MCP or Chrome DevTools MCP) → its tools (`browser_navigate`, `browser_click`, …)
  appear in chat with no loop changes. Settings → Connections gets a one-click "Add Playwright browser"
  preset (npx command).
- Vision: screenshots come back as tool result text/attachment — model must be vision-capable (flag in
  Models page); a lighter text-only path is `web_extract` (already in v0.1).
