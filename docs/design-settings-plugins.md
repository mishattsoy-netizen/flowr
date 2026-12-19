# Settings, Models, Providers & Plugins — confirmed design

Status: **confirmed, not yet built** (2026-12). This is the spec for the Settings rebuild, the sidebar additions and the Plugins page. Build in the three steps in [§8](#8-order-of-work). References: the user's LM Studio / Claude settings screenshots (inspiration only — layout language is Flowr's, not a 1:1 copy).

## 1. Why the first Settings window was rejected

- Every provider rendered as an empty row (placeholder + Save + Test) → wall of grey inputs for things that are not connected.
- "Choose default model" lived in Settings, but the user picks a model **per chat session**.
- No grouping, no page-level polish, raw form controls instead of switches / sliders / selects / segmented pills.
- Three pages only, no room for the settings the product will actually have.

## 2. Settings kit (new primitives, used on every page)

| Primitive | Look |
|---|---|
| `SettingsSection` | Uppercase muted group label above a `rounded-16` card; rows inside separated by hairline lines |
| `SettingsRow` | Title (14px) + muted one-line description left, control right, comfortable height, subtle row hover |
| `Toggle` | 36×20 blue switch; clicking the row also toggles |
| `Segmented` | 2–4 options in a pill track; active = BluePill selected style (blue border + tinted blue fill + white text) |
| `Slider` | Thin track, blue fill, round handle, tick labels under (e.g. Precise / Balanced / Creative / Unpredictable), value on the right |
| `Select` | Compact styled dropdown (native element styled to match) |
| `TextInput / Textarea` | Quiet card inputs, blue focus ring |
| `SettingsButton` | Same 34px button set as popups, hover transitions 150 ms like everywhere else |

Window itself: same dark rounded card (`rounded-[28px]`, popup backdrop), `max-w-[1000px]`, height `min(700px, 100vh − 48px)`. Left nav 220px with grouped items; content column max ~680px, padded 32px; serif page title (`font-display`, 26px) + muted lead sentence + optional right-side actions. Close button top-right. Escape and backdrop click close.

Files: `src/components/settings/kit.tsx` (primitives) + `src/components/settings/SettingsModal.tsx` (window, nav) + one file per page (`GeneralPage.tsx`, `AppearancePage.tsx`, …). Shared constants in `src/components/settings/catalog.ts` (provider metadata, shortcut defs, plugin catalog, mock usage).

## 3. Settings nav (confirmed pages)

| Group | Pages |
|---|---|
| **General** | General · Appearance · Notifications · Shortcuts |
| **AI** | Models · Providers · Personalization · Usage |
| **Vault** | System · Machines |
| **App** | About |

- Old "Vault" page folds into **System**. Old `model` tab becomes the new **Models** page. Old fork tabs (account, usage, connectors, updates, admin, logs, security…) do **not** come back.
- No "default workspace" setting (see §7). No model selection on the Providers page.

## 4. Page specs

### General
- Your name (input, shown in the sidebar profile box).
- Language — select, English now.
- On launch — Last opened note / Home.
- Confirm before deleting — toggle (on).

### Appearance
- Theme — Auto / Dark / Light (segmented). *UI now; wiring later.*
- Accent colour — swatch row, Flowr blue default, *later*.
- Interface scale — slider 90–125%.
- Text size — slider with a live preview line ("The quick brown fox…").
- App font — Sans / Serif segmented.
- Sidebar density — Comfortable / Compact.
- Reduce motion — toggle.

### Notifications
- Desktop notifications — toggle (on).
- Task reminders — toggle + "when" select (at due time / 15 min / 1 hour / 1 day before).
- Notify when an AI task finishes — toggle.
- Test notification — button (shows a toast/popup; no OS call yet).

### Shortcuts
- **OS-correct key labels**: detected at runtime — Windows/Linux show `Ctrl`, `Alt`, `Shift`, `Win`; macOS shows `⌘`, `⌥`, `⇧`, `⌃`. On Windows there is never a `⌘`. Keycap chips styled (`kbd`), one action per row.
- Actions: Command palette `Ctrl+K` · Search `Ctrl+P` · New note `Ctrl+N` · New canvas `Ctrl+Shift+C` · New task `Ctrl+Shift+T` · Toggle sidebar `Ctrl+\` · Split view `Ctrl+E` · Open AI chat `Ctrl+J` · Open settings `Ctrl+,`.
- Click a binding to "edit" (UI only, capture next key combo visually) · **Reset to defaults** button.
- The same OS-aware helper drives hints elsewhere (sidebar Search row shows `Ctrl+K` on Windows, `⌘K` on macOS).

### Providers (wired — keeps working)
- **Connected** (top): only providers that are actually configured/running. Row = status dot (green ok / amber saved-untested / red failing), name, one-line status ("Running · 6 models", "Key saved · ends in abcd"), buttons **Test** and a **…** menu (Replace key / Remove; local servers also get "Change address"). Tests show result inline under the row. Empty state: "Nothing connected yet — pick a provider below."
- **Browse all providers** (bottom): compact grouped list — **Local models** (Ollama, LM Studio), **Cloud models** (OpenRouter, Gemini API), **Web search** (DuckDuckGo built-in "Always on", Brave, Exa, Tavily, Firecrawl, SearXNG). Item = logo/initial + name + one-line description + **Connect** button. Connect expands one inline form directly under that row (single key field + "Get a key ↗" + Save/Cancel; or URL + Detect for local/SearXNG). No grey fields for unconnected providers, no model picking here.
- Footer line: keys are stored only in this vault's `.flowr/.env` and never leave the computer.
- Endpoints: uses existing `/api/local/config`, `/api/local/test`, and the existing detect flow.

### Models (AI preferences — no provider clutter)
- **Default model**: list/pills of currently available models (connected providers only); click selects; clicking the theme-selected pill again clears it. If nothing available → "No model chosen — connect a provider in Providers →".
- **Fallback chain**: ordered slots (max 3) each with a model select, up/down reorder, remove; **+ Add fallback model**.
- **Creativity (temperature)**: friendly slider from Precise → Balanced → Creative → Unpredictable, explanatory sentence, value shown small on the right (0–2 scale). Saved to `flowr.yaml` (`model.temperature`) shortly after you let go.
- **Reliability**: Max retries (stepper 1–5) · Wait before retrying (select 1s/2s/5s/10s) · "Switch to the fallback model when retries fail" toggle.
- **Model picker in chats**: every known model listed with two controls: ★ Favourite and "Show in the chat picker" toggle; plus "Show favourites first" toggle.
- Persists into `flowr.yaml`: default model (`model.provider` / `model.model`) and `model.temperature`. Fallback chain, retries, delay, visibility and favourites keep page-local state until the agent loop lands.

### Personalization
- **Custom instructions** — textarea: standing instructions sent with every chat and agent run.
- **About you** — textarea: who the user is / how they like answers.
- **Memory** — 4-way choice **Off · Low · Default · Often** (pills + one-line meaning each) · toggles "Ask before saving a memory" and "Save memories automatically" · **Open Brain →** link (memories are `.md` files in `brain/`).
- **Reset to defaults** button.

### Usage
- Range segmented: Today / 7 days / 30 days / All.
- Stat tiles: Tokens in · Tokens out · Requests · Estimated cost.
- Bar chart of tokens per day (two stacked shades in/out), plain SVG, no chart lib.
- Model usage table: Model · Provider · Requests · Tokens · Cost.
- Monthly budget field + "Warn me at 80%" toggle.
- Nothing tracks usage yet → real empty state + a clearly labelled **Preview** with sample numbers; the Preview tag disappears once data is real.

### System (was Vault)
- **Files**: vault path + Reveal in file manager (desktop) · Show `flowr.yaml` in folder · Reveal `.flowr` data folder.
- **Storage** (real numbers from `GET /api/vault/stats`): vault files size / search index size / free disk space with a slim usage bar.
- **Search index**: Rebuild index (wired, existing endpoint) + last result.
- **Danger zone** (red-tinted card): Erase all data… (opens the existing type-to-confirm popup). "Reset settings to defaults" is left out until settings actually persist.

### Machines (sync — UI only, nothing wired)
- Lead: "Keep the same vault in sync across your computers."
- This computer row (Active badge) · Other computers empty state.
- Two method cards: **Git** (Recommended) · **Synced folder** (iCloud/Dropbox/OneDrive) — both marked "Coming soon".
- Disabled primary button **Set up sync**.

### About
- Flowr mark, "Flowr Local", version from `package.json` (`0.1.0-alpha.0`), one-line pitch.
- Updates card: Check for updates button (UI only) · auto-update toggle · channel Stable/Beta.
- Links: GitHub repository, Report a bug (new GitHub issue URL), Docs, MIT licence.

## 5. Sidebar additions

Above the profile box (below a hairline), two rows in sidebar item style:
- **Search** — magnifier icon + OS-correct shortcut hint (`Ctrl+K` on Windows); opens the existing command palette (`toggleCommandPalette`).
- **Plugins** — plug icon; opens the **Plugins page** (a main view, not a modal; sidebar stays visible).

## 6. Plugins page (new main view)

- Route/view: a special main view id (`plugins`) rendered in `Shell`'s content area like Brain / Chat / Dashboard, with a back/close affordance; sidebar stays.
- Header: serif "Plugins" + lead "Connectors, skills and add-ons that give Flowr new abilities." Right: filter tabs **All · Connectors · Skills** + search field.
- **Your plugins**: installed/connected items. Not wired → honest empty state ("Nothing installed yet — browse below"); later lists real vault `plugins/` and `skills/`.
- **Popular connectors** (2-column card grid): GitHub, Gmail, Google Calendar, Slack, Telegram, Notion. Card = logo tile, name, one-line description, "Connector · by …", **Connect** button.
- **Popular skills**: Web research, Daily brief, Meeting notes, Note linker. Same card, button says **Add**.
- Buttons are not wired: clicking opens one small Popup — "Connectors are coming soon — this is a preview of Flowr's plugin library."
- All catalog data lives in one static file (`pluginCatalog`) so a real registry can replace it later.

## 7. Confirmed decisions

- **No "default workspace" setting.** Creation is contextual: **New Page** (top of sidebar) → **Unsorted**; **+ on a workspace** → inside that workspace; **+ on a group** → inside that group. The logic stays as-is.
- **Settings stays a centered window**; only Plugins is a full page.
- **Models are chosen per chat session**; Settings never picks "the one model" for a chat, only the default + fallbacks + picker visibility.
- **Shortcuts and all shortcut hints are OS-aware** (no `⌘` on Windows).
- **Wired now**: Providers (detect / save / test / clear keys, connected-first layout), Models default model + temperature persisted in `flowr.yaml`, Search index rebuild, vault storage numbers (`/api/vault/stats`), Reveal in file manager, Erase all data popup, Open Brain link from Personalization, Search → command palette, Plugins → page.
- **Visual only for now** (page-local state, typed shape ready to wire): General, Appearance, Notifications, Shortcuts bindings, Personalization fields + memory mode, Usage, Machines, About updates, Plugins catalog actions, Models fallback chain / retries / picker visibility + favourites. Nothing else writes to `flowr.yaml` yet.
- Hard-coded sample data is always visually tagged (Preview) so nothing looks like a real measurement.

## 8. Order of work

1. `feat(settings): settings kit + General, Appearance, Notifications, Shortcuts pages` — kit primitives, rebuilt window + nav, those four pages.
2. `feat(settings): redesigned Providers, Models and the remaining settings pages` — Providers connected/browse (wired), Models, Personalization, Usage, System, Machines, About.
3. `feat(plugins): sidebar Search + Plugins page with connector and skill catalog` — sidebar rows, Plugins view, catalog, coming-soon popup.

Each step: `npx tsc --noEmit` clean · `npx eslint <touched>` 0 errors · `npx vitest run` green · browser click-through of every page at 1280×900 with screenshots reviewed before commit. Test vault stays `C:\Users\misha\Flowr-Test`; the real `~/Flowr` is untouched.
