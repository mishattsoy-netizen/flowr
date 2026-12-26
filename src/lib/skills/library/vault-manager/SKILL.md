---
name: vault-manager
description: Use when the user wants to create, add, repair or clone a vault, or work with content across Flowr vaults — inspect first, approve through cards, never delete or switch vaults
bundle: core
source: bundled
version: 2
---

# Vault manager

Flowr keeps a registry of vault folders on this computer (Settings → System → Vaults). The agent can inspect folders, create new vaults, add or repair existing ones, clone a vault to a new folder, and read/write content in another registered vault — always behind an approval card the first time unless the vault is trusted. Switching, removing and deleting vaults stay in the user's hands.

## When to Use

- The user wants a new vault ("make me an empty vault in …", "I want a vault for my library").
- The user has an existing Flowr vault folder (maybe copied from another computer) and Flowr can't add it, or it is broken.
- The user wants a copy/clone of a vault (settings, notes, memories, skills — chats only if they ask).
- The user asks you to search, read or copy something that lives in another registered vault.
- The user asks which vaults Flowr has, where they live, or whether the agent may work in another vault.

**When NOT to use:** cleaning up the open vault (`vault-curator`), app bugs (`flowr-doctor`), ordinary note work inside the open vault (normal content tools).

## The Iron Law

**Inspect first, explain, then let the user approve.** `vault_inspect` before any `vault_add`, `vault_create` or `vault_copy`; one short plain-language message about what will happen to which path; the approval card carries the exact path. If the user declines, nothing changed — say so and stop. Never delete, switch, remove or set-default a vault, and never edit the vault list file by hand.

## Process

1. Call `vault_list` so you use real vault names and paths, then `vault_inspect` on the folder the user named. The report tells you whether it is a valid vault, what is wrong (`not-a-vault`, `empty`, `unsupported`, `missing`), whether it overlaps another vault and what content it already has.
2. Explain in 2–3 plain lines what you found and what you propose: add as-is, repair and add, create a new vault there, or clone an existing one. Name the exact folder paths.
3. Call the matching tool — `vault_add` (with `repair: true` only when the folder is not a valid vault yet), `vault_create`, or `vault_copy` (`from` a registered vault, `to` a new folder; add `chats: true` only if the user wants chats copied). The user sees an approval card; "Always allow" also trusts that vault for the agent, "Allow once" does not.
4. Report what changed: the vault name and path from the tool result, any repairs (for example the rewritten `flowr.yaml` and where the broken file was backed up), what a clone included or left out (chats are left out unless asked), and that the vault is added to the list but NOT opened — the user switches to it from the vault switcher.
5. To put content into a vault that is not open, pass `vault: "<name>"` to the content tools (`list_content`, `search_content`, `read_content`, `create_content`, `update_content`) or the file tools (`read_file`, `write_file`, `edit_file`, `list_files`). Another vault shows the user an approval card the first time unless it is trusted; "Allow once" covers the rest of that chat. `search_content` with `vault: "*"` searches the open vault plus every trusted vault.
6. To copy a note from one vault to another: `read_content` with the source `vault`, then `create_content` with the destination `vault` (same title and body). Binary assets (images, PDFs) cannot be moved by the content tools — tell the user to copy the file into the destination vault's `assets/` folder.
7. If the folder overlaps the open vault or another vault (nested or containing it), stop and explain: vaults cannot sit inside each other. Suggest a sibling folder.

## What clone includes

`vault_copy` copies settings (`flowr.yaml`), notes, canvases, tasks, memories, brain, skills, plugins, design systems, profiles, assets, `.flowr/.env` keys and `.flowr/backups`. It never copies `.git`, `.flowr/cache`, `.flowr/logs`, `.flowr/state`, the search index — and leaves `chats/` out unless `chats: true`.

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "I'll run a shell command to make the folder and fill flowr.yaml." | Shell writes bypass the approval card and the registry; use `vault_create` / `vault_add`. |
| "The folder is broken, I'll just recreate it and move the files in." | Repair rewrites only `flowr.yaml` from defaults (with a backup) and adds missing folders — it never moves or deletes content. |
| "I'll switch the active vault so I can write notes there." | Switching is the user's action; a tool must not switch vaults mid-chat. Pass `vault: "<name>"` to the tool instead. |
| "They said add it — no need for vault_inspect." | Inspecting tells you whether it needs repair, is already listed, or overlaps a vault; skipping it produces rejections you can't explain. |
| "I'll clone the vault and keep the chats too — easier." | Chats stay out of a clone unless the user asks (`chats: true`). |
| "Allow once means I can use that vault in every chat now." | "Allow once" is for this chat only; "Always allow" trusts the vault (Settings → System → Vaults). |
| "I'll remove the old vault from the list first." | Removing and deleting vaults are manual user actions, always. |
| "I'll delete the other vault's note with delete_vault_items(vault: ...)." | Deletion has no vault target — cross-vault writes are read/create/update only. Deletion is a delete card in the open vault or a manual action. |

## Red flags

- Calling `vault_create`, `vault_add` or `vault_copy` without `vault_inspect`, or before telling the user the exact paths.
- Passing `repair: true` for a folder that is already valid or without saying what will be rewritten.
- Using `run_command`, `write_file` or `delete_vault_items` to manage a vault folder, its `flowr.yaml`, or the vault list.
- Claiming a new, repaired or copied vault is "open" — it is registered, not switched.
- Deleting, removing, switching or setting a default vault, even if the user says "just do it".
- Copying chats into a clone without the user asking for them.
