import * as os from 'node:os'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ApprovalDecision, ApprovalRequest, ToolContext } from '../engine'
import { createRepo, type VaultRepo } from '@/lib/vault/repo'
import { isVaultTrusted, listVaults, setVaultTrusted } from '@/lib/vault/registry'

/**
 * Cross-vault targeting for content + file tools.
 *
 * A tool call may carry `vault: "<name>"` (or an absolute vault path) to work in another
 * REGISTERED vault instead of the open one. The open vault never changes. A vault the agent
 * is not trusted in shows the user an approval card first: "Allow once" grants that vault for
 * the rest of the chat turn group (this chat id), "Always allow" writes it to the trusted
 * allowlist (Settings → System → Vaults). Unknown, unreadable or overlapping vaults are refused.
 */

export const VAULT_TARGET_PROPERTY = {
  type: 'string',
  description:
    'Optional target vault: a registered vault name or absolute path. Omit for the open vault. Another vault asks the user on an approval card unless it is trusted (Settings → System → Vaults).',
} as const

export type VaultTarget =
  | { ok: true; repo: VaultRepo; dir: string; name: string; active: boolean }
  | { ok: false; error: string }

/** One repo per non-open vault root, kept for the life of the server process. */
const targetRepos = new Map<string, VaultRepo>()
/** "Allow once" grants: chatId → vault dirs allowed for the rest of that chat. */
const chatGrants = new Map<string, Set<string>>()

function normDir(p: string): string {
  const r = path.resolve(p)
  return process.platform === 'win32' ? r.toLowerCase() : r
}

function expandHome(raw: string): string {
  return path.resolve(raw.replace(/^~(?=$|[\\/])/, os.homedir()))
}

function vaultRepoFor(dir: string): VaultRepo {
  const key = normDir(dir)
  let repo = targetRepos.get(key)
  if (!repo) {
    repo = createRepo(dir, { watch: false, debounceMs: 5 })
    try {
      // A vault the app has not opened (e.g. a fresh clone — the index is never copied) needs its
      // search index built before search_content can find its files.
      if (repo.docCount() === 0) repo.rebuildIndex()
    } catch {
      /* search stays empty until files are written or the vault is opened */
    }
    targetRepos.set(key, repo)
  }
  return repo
}

/** Repo for a trusted registered vault (no approval check — callers verify trust first). */
export function targetRepoFor(dir: string): VaultRepo {
  return vaultRepoFor(dir)
}

/** Drop cached repos/grants (tests and shutdown). Waits for every sqlite handle to close. */
export async function resetVaultTargetCache(): Promise<void> {
  const repos = [...targetRepos.values()]
  targetRepos.clear()
  chatGrants.clear()
  await Promise.all(repos.map((r) => r.close().catch(() => {})))
}

function findVault(raw: string, activeDir: string): { dir: string; name: string; active: boolean } | null {
  const wanted = raw.trim()
  if (!wanted) return null
  const low = wanted.toLowerCase()
  const looksLikePath = path.isAbsolute(wanted) || /^[a-zA-Z]:[\\/]/.test(wanted) || wanted.startsWith('~') || wanted.includes('\\') || wanted.includes('/')
  const resolved = looksLikePath ? normDir(expandHome(wanted)) : ''
  const { vaults } = listVaults()
  for (const v of vaults) {
    if (looksLikePath && normDir(v.path) === resolved) return { dir: v.path, name: v.name, active: v.active }
    if (!looksLikePath && (v.name.toLowerCase() === low || path.basename(v.path).toLowerCase() === low)) {
      return { dir: v.path, name: v.name, active: v.active }
    }
  }
  if (looksLikePath && resolved === normDir(activeDir)) {
    return { dir: activeDir, name: path.basename(activeDir), active: true }
  }
  return null
}

export async function resolveVaultTarget(
  ctx: ToolContext,
  args: Record<string, unknown>,
  activeRepo: VaultRepo,
  action: string,
): Promise<VaultTarget> {
  const activeDir = activeRepo.vaultDir
  const raw = typeof args.vault === 'string' ? args.vault.trim() : ''
  if (!raw) return { ok: true, repo: activeRepo, dir: activeDir, name: path.basename(activeDir), active: true }

  const found = findVault(raw, activeDir)
  if (!found) {
    const names = listVaults()
      .vaults.map((v) => `${v.name} (${v.path})`)
      .join(', ')
    return { ok: false, error: `Unknown vault "${raw}". Registered vaults: ${names || '(none)'}. Call vault_list to see them.` }
  }
  if (found.active) return { ok: true, repo: activeRepo, dir: activeDir, name: found.name, active: true }

  const listing = listVaults().vaults.find((v) => normDir(v.path) === normDir(found.dir))
  if (!listing || !listing.valid) {
    return {
      ok: false,
      error: `Vault "${found.name}" is not readable right now (folder missing or flowr.yaml invalid). Run vault_inspect on ${found.dir}.`,
    }
  }

  const key = normDir(found.dir)
  const chatKey = ctx.chatId
  const granted = chatKey ? (chatGrants.get(chatKey)?.has(key) ?? false) : false
  if (!isVaultTrusted(found.dir) && !granted) {
    if (typeof ctx.requestApproval !== 'function') {
      return {
        ok: false,
        error: `${action} in vault "${found.name}" needs the user's confirmation, but no approval channel is available here — nothing was changed.`,
      }
    }
    const req: ApprovalRequest = {
      id: `vault_access_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      command: `vault_access ${found.dir}`,
      prefix: 'vault_access',
      title: `Let the agent work in vault "${found.name}" (${found.dir})?`,
      note: `The agent wants to ${action} there. "Allow once" lets it work in this vault for the rest of this chat; "Always allow" trusts the vault (revoke in Settings → System → Vaults). The open vault is not changed.`,
      description: `Agent access to vault "${found.name}"`,
    }
    let decision: ApprovalDecision
    try {
      decision = await ctx.requestApproval(req)
    } catch {
      decision = 'deny'
    }
    if (decision !== 'allow_once' && decision !== 'allow_always') {
      return { ok: false, error: `The user did not approve the agent working in vault "${found.name}" — nothing was changed.` }
    }
    if (decision === 'allow_always') {
      setVaultTrusted(found.dir, true)
    } else if (chatKey) {
      let set = chatGrants.get(chatKey)
      if (!set) {
        set = new Set()
        chatGrants.set(chatKey, set)
      }
      set.add(key)
    }
  }

  return { ok: true, repo: vaultRepoFor(found.dir), dir: found.dir, name: found.name, active: false }
}
