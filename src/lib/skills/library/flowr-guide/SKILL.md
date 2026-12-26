---
name: flowr-guide
description: Use when the user asks how Flowr works, what a feature does, where a setting lives, or how to do something in the app
bundle: core
source: bundled
version: 2
vital: true
---

# Flowr guide

Flowr is a local-first knowledge app (Electron + Next.js): notes, canvases, tasks, a memory/brain graph and an AI agent live in one plain-file vault folder. Everything is editable on disk: notes are Markdown, chats are Markdown, skills are `skills/<name>/SKILL.md`, design systems are `design/<slug>/`, profiles are `profiles/<slug>/PROFILE.md`, settings are `flowr.yaml`.

## When to Use

Use this skill when the user asks a product question ("how do I…", "where is…", "what does X do", "can Flowr…") or needs guidance inside the app. For bugs, errors and broken state use `flowr-doctor` instead.

## Rules

- **Answer from what the app actually does**, not from generic AI-app assumptions. If a feature is not in this guide, check the vault (`list_files`, `read_file`) or say plainly that it is not built yet.
- **Name the exact place in the UI**: sidebar surface (Home, Chat, Code, Memory, Plugins, Settings) or vault folder (`skills/`, `design/`, `profiles/`, `assets/`). A path or button label beats prose.
- **Do not edit files or settings to "demonstrate"** a product answer — explain first, act only if the user asks.
- **Never promise features that are previews**: connectors are a preview; there is no cloud sync and no account.

## Map of the app

- **Home** — recent documents, To do / In progress / Today / Overdue tasks, shortcuts.
- **Chat** — conversations with the agent; modes **Chat** and **Code**; model picker (Model · Thinking · Effort · Agent preset · Approvals · Model settings); context ring shows used tokens vs the model's real context window.
- **Code mode** — coding workflow (plan, diffs, changed-files strip, terminal approvals). Shell commands need approval unless the preset allows them.
- **Notes / Canvases / Tasks / Brain** — vault content; notes support Markdown and an editor; canvases are Excalidraw whiteboards; Brain is a node graph; Memory stores durable user facts.
- **Plugins** — tabs: All, Connectors (preview), **Skills** (installed vs library, enable/disable, add/remove), **Design** (design systems with live preview, Set default, add/remove), **Profiles** (context dossiers per ongoing project; view, archive/restore, remove).
- **Settings** — General (name, profile), Appearance, Notifications, Shortcuts, AI → Models (default model, fallbacks, temperature, agent preset, picker models), Providers (API keys in vault `.env`), Personalization (instructions / about you), Usage, Vault (path, rebuild index), System, Machines, App, About.
- **Vault folders** — `notes/`, `tasks/`, `chats/`, `brain/`, `skills/`, `design/`, `profiles/`, `assets/`, `plugins/`, `.flowr/` (caches, logs, backups, state), `flowr.yaml` (settings), `AGENTS.md` (vault guide the agent reads).

## How the agent's knowledge is split

- **Memory** (`memories/`) — durable facts about the user that apply everywhere; shown on the Memory page, budgeted into every chat.
- **Profiles** (`profiles/<slug>/PROFILE.md`) — the working dossier of one recurring project/topic (app, business, hobby, school, freelance); only a one-line index is in the prompt, the agent reads the profile when the topic comes up.
- **Skills** (`skills/`) — procedural how-tos loaded on demand (coding, design, documents, profiles…); enable/disable in Plugins → Skills.
- **Design systems** (`design/`) — visual tokens + rules; default `flowr` (light mono); the agent picks one per deliverable and runs `design_check` before exporting PDFs.
- **Brain** — a visual node graph; memories can be nodes, but memory files remain the source of truth.

## How to answer

1. Identify the surface the user means (Chat, Code, Plugins, Settings, Memory, a vault folder).
2. Give the shortest path: where to click or which folder/file to open, in one or two sentences.
3. Add the one caveat that matters (e.g. "Shell runs need approval in Ask mode", "Design/Profiles tabs live under Plugins", "API keys go in vault `.env` via Settings → Providers").
4. If the user's goal is blocked by a bug or a broken config, switch to `flowr-doctor`: run `flowr_health`, then the matching `flowr_repair` action.

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "I'll describe a Settings screen from memory." | The UI changes; check the actual labels/folders or say you are not sure. |
| "Everything is in one giant memory." | Memory is user-wide; projects live in profiles, procedures in skills, styles in design systems. |
| "Connectors can be connected now." | Connectors are a preview and cannot connect accounts yet. |
| "I'll fix their config while explaining." | Answer first; repair only when the user asks or the problem is a real bug (`flowr-doctor`). |

## Red flags

- Telling the user to edit app source code when a vault file or Settings screen is the right place.
- Claiming a feature exists without checking this guide or the vault.
- Confusing Memory, Profiles, Skills and Design systems.
- Sending a bug report to a product explanation instead of `flowr-doctor`.
