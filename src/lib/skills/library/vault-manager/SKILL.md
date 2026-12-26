---
name: vault-manager
description: Use when the user wants to create a vault, add or repair a vault folder they transferred, or see which vaults Flowr knows — inspect first, then create/add with the user's approval; the agent never deletes or switches vaults
bundle: core
source: bundled
version: 1
---

# Vault manager

Flowr keeps a registry of vault folders on this computer (Settings → System → Vaults). The agent can inspect folders, create new vaults and add or repair existing ones — always behind an approval card — but switching, removing and deleting vaults stay in the user's hands.

## When to Use

- The user wants a new vault ("make me an empty vault in …", "I want a vault for my library").
- The user has an existing Flowr vault folder (maybe copied from another computer) and Flowr can't add it, or it is broken.
- The user asks which vaults Flowr has, where they live, or whether the agent may work in another vault.

**When NOT to use:** cleaning up the open vault (`vault-curator`), app bugs (`flowr-doctor`), creating notes/canvases/tasks inside the open vault (normal content tools).

## The Iron Law

**Inspect first, explain, then let the user approve.** `vault_inspect` before any `vault_add` or `vault_create`; one short plain-language message about what will happen to which path; the approval card carries the exact path. If the user declines, nothing changed — say so and stop. Never delete, switch, remove or set-default a vault, and never edit the vault list file by hand.

## Process

1. Call `vault_list` so you use real vault names and paths, then `vault_inspect` on the folder the user named. The report tells you whether it is a valid vault, what is wrong (`not-a-vault`, `empty`, `unsupported`, `missing`), whether it overlaps another vault and what content it already has.
2. Explain in 2–3 plain lines what you found and what you propose: add as-is, repair and add, or create a new vault there. Name the exact folder path.
3. Call the matching tool — `vault_add` (with `repair: true` only when the folder is not a valid vault yet) or `vault_create`. The user sees an approval card; "Always allow" also trusts that vault for the agent, "Allow once" does not.
4. Report what changed: the vault name and path from the tool result, any repairs (for example the rewritten `flowr.yaml` and where the broken file was backed up), and that the vault is added to the list but NOT opened — the user switches to it from the vault switcher.
5. If the user wants content put into a vault that is not open, say that writing into another vault is not available yet — suggest switching to it or asking again after opening it. Do not fake it with `run_command`.
6. If the folder overlaps the open vault (nested or containing it), stop and explain: vaults cannot sit inside each other. Suggest a sibling folder.

## Common rationalizations

| Excuse | Reality |
| --- | --- |
| "I'll run a shell command to make the folder and fill flowr.yaml." | Shell writes bypass the approval card and the registry; use `vault_create` / `vault_add`. |
| "The folder is broken, I'll just recreate it and move the files in." | Repair rewrites only `flowr.yaml` from defaults (with a backup) and adds missing folders — it never moves or deletes content. |
| "I'll switch the active vault so I can write notes there." | Switching is the user's action; a tool must not switch vaults mid-chat. |
| "They said add it — no need for vault_inspect." | Inspecting tells you whether it needs repair, is already listed, or overlaps a vault; skipping it produces rejections you can't explain. |
| "I'll add the same vault at a new path to clone it." | Adding an existing folder is not a clone; pick a different folder — a vault cannot contain another vault. |
| "I'll remove the old vault from the list first." | Removing and deleting vaults are manual user actions, always. |
| "Always allow means I can create vaults anywhere now." | Trust is per vault path; a different path asks again. |

## Red flags

- Calling `vault_create` or `vault_add` without `vault_inspect`, or before telling the user the exact path.
- Passing `repair: true` for a folder that is already valid or without saying what will be rewritten.
- Using `run_command`, `write_file` or `delete_vault_items` to manage a vault folder, its `flowr.yaml`, or the vault list.
- Claiming a new or repaired vault is "open" — it is registered, not switched.
- Deleting, removing, switching or setting a default vault, even if the user says "just do it".
