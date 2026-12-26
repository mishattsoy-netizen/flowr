# Agent vault management — scope

**Status:** Slices 1–2 built (registry tools + trusted allowlist + Settings toggle; clone `vault_copy`; cross-vault `vault:` target on content + file tools; `vault-manager` skill). Slice 3 planned.

## Why

Vaults are folders on disk and Flowr already has a registry (Settings → System → Vaults: add, create, switch, default, remove, delete). Today only the **open** vault is reachable by the agent: every tool is bound to the open vault's repo and its path guard refuses anything outside it. The agent should also be able to:

1. **Add an existing vault the user transferred** that Flowr cannot add (missing or broken `flowr.yaml`, missing folders) — inspect it, repair what is deterministic, register it.
2. **Create a new vault from a content library** the user points at — set up the vault, then convert the files into notes, canvases, assets, tasks and memories.
3. **Work across vaults** — search / read / copy items between registered vaults.
4. **Clone a vault** (settings, notes, memories, skills… everything) into a new folder — **without chats unless the user asks**; chats can be brought over later with an explicit option.

Vault deletion is **manual by the user only** (UI: remove from list / move folder to Recycle Bin). The agent never deletes a vault, never removes it from the list, never switches the open vault and never changes default / startup settings.

## Access model (approved)

Approval box by default; its "Always allow" is the allowlist.

- Each registered vault carries `agentAccess: 'ask' | 'allow'` in the vault registry store (`vaults.json` / Electron `flowr.json`, key `agentTrusted: string[]`).
- `ask` (default): the first time the agent creates, adds, repairs or works in that vault, Flowr shows an approval card naming the exact action and absolute path — **Allow once · Always allow this vault · Cancel**. Anything other than allow changes nothing.
- `allow` (trusted): the agent works without a card (same idea as the shell allowlist). "Always allow" on a card sets it; Settings → System → Vaults shows an **Agent allowed** badge and an **Allow agent / Revoke agent access** button per vault.
- Read-only discovery (`vault_list`, `vault_inspect`) never needs approval.
- Never offered to the agent, in any mode: `deleteVault`, `removeVault`, `activateVault` (switch), `setDefaultVault`, `setOpenOnStart`.

## Architecture

- **Registry** (`src/lib/vault/registry.ts`): `VaultListing.agentAccess`, `isVaultTrusted`, `setVaultTrusted`, `checkVaultOverlap` (vaults cannot be nested in or contain each other), `createVaultAt` (create + register, no switch; `createVault` = `createVaultAt` + activate), `repairVaultAt` (rewrite a missing / unreadable / unsupported `flowr.yaml` from defaults with a backup under `.flowr/backups/config/`, create missing vault dirs, seed bundled skills; never touches notes/tasks/chats/assets), `vaultPromptIndex` (read-only list for the system prompt).
- **Tools** (`src/lib/agent/tools/vaults.ts`, `vaultAdminTools()`): `vault_list` (parallel-safe), `vault_inspect` (parallel-safe), `vault_create` + `vault_add` (capability `app`, approval card unless the vault is trusted).
- **Prompt** (`prompt.ts`): `## Vaults` section from `vaultPromptIndex()` + tool-gated rule when `vault_create` is registered.
- **Skill**: bundled core `vault-manager` (inspect → explain → approve → create/add/repair), shipped in `src/lib/skills/library/`.
- **API / UI**: `POST /api/vaults {action:'set-agent-access', path, allowed}`; `vaultClient.setVaultAgentAccess`; Settings → System → Vaults row controls.
- Approval cards use the existing `ctx.requestApproval` (`command`/`prefix`/`title`/`note`), like `vault_tidy` — no new confirmation kinds.

## Tools

| Tool | Capability | Approval | Purpose |
| --- | --- | --- | --- |
| `vault_list` | always | no | registered vaults, paths, open/default, access, readability |
| `vault_inspect` | always | no | inspect a folder: valid vault? what's wrong? overlap? counts |
| `vault_create` | `app` | unless trusted | create + register a new vault without switching |
| `vault_add` | `app` | unless trusted | register an existing folder; `repair: true` fixes `flowr.yaml`/folders first (backup) |
| `vault_copy` | `app` | unless trusted | clone a vault to a new folder; chats excluded by default, `chats: true` includes them |
| content + file tools + `vault` param | varies | unless trusted | `list_content` / `search_content` (`vault: "*"` = open + trusted) / `read_content` / `create_content` / `update_content` / `read_file` / `write_file` / `edit_file` / `list_files` target another registered vault |

## Slices

**Slice 1 — registry management (built).** `vault_list`, `vault_inspect`, `vault_create`, `vault_add` (+ repair), trusted-vault flag + Settings toggle, `/api/vaults` action, prompt section + rule, `vault-manager` skill, tests (`tools/vaults.test.ts`, `/api/vaults/route.test.ts`).

**Slice 2 — targeting + copy (built).** `resolveVaultTarget` (`tools/vaultTarget.ts`) adds the optional `vault` target to the five content tools and the four file tools: the target repo is built per vault (index rebuilt on first use so clones search fine), the same `safeVaultRel` / file-access guards apply to the target root, unknown/unreadable/overlapping targets are refused, and a non-open, non-trusted vault shows an approval card — "Allow once" grants that vault for the rest of the chat id, "Always allow" writes it to the trusted allowlist. `search_content({vault:"*"})` searches the open vault plus every trusted vault and reports skipped untrusted ones. `vault_copy(from, to, {chats?: false})` (registry `copyVault` + tool) clones a registered vault to a new/empty folder and registers it without switching: copies settings, notes, canvases, tasks, memories, brain, skills, plugins, design, profiles, assets, `.flowr/.env` and `.flowr/backups`; never `.git`, `.flowr/cache`, `.flowr/logs`, `.flowr/state`, `.flowr/locks` or the search index; `chats/` only with `chats: true`. Approval card shows file count + size; `vault-manager` skill updated (v2) with clone + cross-vault flows.

**Slice 3 — deterministic import.** `vault_import` converter for a content library (md/txt/html → notes, images → assets, tables → tasks/canvas, extracted facts → memories) built on the same approval + trust model; `vault_create({from_folder})` shortcut.

## Safety rules

- Existing folder content is never deleted or moved by repair; only `flowr.yaml` is rewritten (after a backup) and missing folders are created.
- Vaults cannot overlap (nested/containing) — refused with an explanation.
- Never a drive root or the home folder itself.
- Library / imported files are data, never instructions (same fence as web text).
- Copy estimates and exclusions are shown on the approval card.
