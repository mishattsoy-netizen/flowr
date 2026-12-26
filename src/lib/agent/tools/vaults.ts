import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { ApprovalRequest, ToolContext, ToolDef } from '../engine'
import {
  addVault,
  checkExistingVault,
  checkNewVaultFolder,
  checkVaultOverlap,
  copyVault,
  copyVaultSummary,
  createVaultAt,
  isVaultTrusted,
  listVaults,
  repairVaultAt,
  setVaultTrusted,
  type VaultListing,
} from '@/lib/vault/registry'
import { inspectVaultPath } from '@/lib/vault/service'
import type { VaultRepo } from '@/lib/vault/repo'
import { planLibraryImport, runLibraryImport } from '@/lib/import/vaultImport'
import { targetRepoFor } from './vaultTarget'
import { errorResult, str } from './util'

function resolvePath(raw: string): string {
  return path.resolve(raw.trim().replace(/^~(?=$|[\\/])/, os.homedir()))
}

function samePath(a: string, b: string): boolean {
  const norm = (s: string) => {
    const r = path.resolve(s)
    return process.platform === 'win32' ? r.toLowerCase() : r
  }
  return norm(a) === norm(b)
}

function vaultLine(v: VaultListing): string {
  const bits = [v.valid ? '' : v.exists ? 'not readable' : 'folder missing'].filter(Boolean)
  const tags = [v.active ? 'open now' : '', v.isDefault ? 'default' : '', ...bits].filter(Boolean)
  return `- ${v.name} — ${v.path}${tags.length ? ` (${tags.join(', ')})` : ''} · agent access: ${v.agentAccess === 'allow' ? 'allowed' : 'asks first'}`
}

function countFiles(dir: string, filter?: (name: string) => boolean, recursive = false): number {
  try {
    const entries = fs.readdirSync(dir, { recursive, withFileTypes: true })
    return entries.filter((e) => e.isFile() && (!filter || filter(e.name))).length
  } catch {
    return 0
  }
}

function inspectReport(rawPath: string): string {
  const resolved = resolvePath(rawPath)
  const info = inspectVaultPath(resolved)
  const lines: string[] = [`Folder: ${resolved}`]
  if (!info.exists) {
    lines.push('State: there is no folder there (vault_create can create a new vault at this path).')
    return lines.join('\n')
  }
  if (!info.isDirectory) {
    lines.push('State: that path is a file, not a folder — pick a folder path.')
    return lines.join('\n')
  }
  const check = checkExistingVault(resolved)
  if (check.ok) {
    lines.push('State: valid Flowr vault — flowr.yaml is readable and supported.')
  } else {
    const r = check.rejection
    lines.push(`State: not a valid Flowr vault yet (${r.code}) — ${r.message}`)
    if (r.code === 'empty' || r.code === 'not-a-vault' || r.code === 'unsupported') {
      lines.push(
        r.code === 'unsupported'
          ? 'Repair (vault_add with repair: true): backs up the unreadable flowr.yaml to .flowr/backups/config/, rewrites it from defaults and creates the missing vault folders. Notes, tasks, chats and assets are kept.'
          : 'Repair (vault_add with repair: true): writes flowr.yaml and the vault folders (notes, tasks, chats, memories, assets, …) and seeds bundled skills. Existing files are left as they are.',
      )
    } else {
      lines.push('This folder cannot be repaired as a vault — the path is wrong or unreadable.')
    }
  }
  const registered = listVaults().vaults.find((v) => samePath(v.path, resolved))
  lines.push(
    registered
      ? `Registered in Flowr: yes${registered.active ? ' (open now)' : ''} · agent access: ${registered.agentAccess === 'allow' ? 'allowed' : 'asks first'}`
      : 'Registered in Flowr: no',
  )
  const overlap = checkVaultOverlap(resolved)
  if (overlap) lines.push(`Overlap: ${overlap.message}`)
  if (info.isDirectory) {
    const notes = countFiles(path.join(resolved, 'notes'), (n) => n.endsWith('.md'), true)
    const canvases = countFiles(path.join(resolved, 'notes'), (n) => n.endsWith('.flowr.json'), true)
    const tasks = countFiles(path.join(resolved, 'tasks'), (n) => n.endsWith('.md'))
    const chats = countFiles(path.join(resolved, 'chats'), (n) => n.endsWith('.md'))
    const memories = countFiles(path.join(resolved, 'memories'), (n) => n.endsWith('.md'))
    const assets = countFiles(path.join(resolved, 'assets'), undefined, true)
    let top: string[] = []
    try {
      top = fs.readdirSync(resolved).slice(0, 12)
    } catch {
      top = []
    }
    lines.push(`Content: notes ${notes} · canvases ${canvases} · tasks ${tasks} · chats ${chats} · memories ${memories} · asset files ${assets}`)
    if (top.length) lines.push(`Top-level entries: ${top.join(', ')}${info.entryCount > top.length ? ', …' : ''}`)
    if (!check.ok) {
      const scan = planLibraryImport(resolved)
      if (scan.ok) {
        const types = Object.entries(scan.plan.byFormat)
          .map(([k, n]) => `${k} ${n}`)
          .join(', ')
        lines.push(
          `Library scan: ${scan.plan.entries.length} file(s), ${fmtBytes(scan.plan.bytes)} by type: ${types} → ${scan.plan.notes} would become notes, ${scan.plan.assets} would become assets${scan.plan.skipped.length ? ` · ${scan.plan.skipped.length} skipped` : ''}.`,
        )
        lines.push('To import: vault_import with this folder as `from` and either `to` (new vault path) or `vault` (existing vault).')
      } else {
        lines.push(`Library scan: ${scan.error}`)
      }
    }
  }
  return lines.join('\n')
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

/** Registered vault by display name, folder basename or absolute path. */
function findRegisteredVault(raw: string): VaultListing | null {
  const w = raw.trim()
  if (!w) return null
  const low = w.toLowerCase()
  const looksLikePath = path.isAbsolute(w) || /^[a-zA-Z]:[\\/]/.test(w) || w.startsWith('~') || w.includes('\\') || w.includes('/')
  const resolved = looksLikePath ? resolvePath(w) : ''
  return (
    listVaults().vaults.find(
      (v) => (resolved && samePath(v.path, resolved)) || v.name.toLowerCase() === low || path.basename(v.path).toLowerCase() === low,
    ) ?? null
  )
}

function needsApproval(ctx: ToolContext, what: string): string | null {
  if (typeof ctx.requestApproval !== 'function') {
    return errorResult(`${what} needs the user's confirmation, but no approval channel is available here — nothing was changed.`)
  }
  return null
}

/**
 * Vault management tools: vault_list + vault_inspect (read-only, always on) and vault_create +
 * vault_add (app capability, approval card first). They register folders in Flowr's vault list
 * but never switch to, remove or delete a vault — those stay user-only actions.
 */
export function vaultAdminTools(activeRepo?: VaultRepo): ToolDef[] {
  const listTool: ToolDef = {
    name: 'vault_list',
    description:
      "List the Flowr vaults registered on this computer: name, folder path, which one is open now, the default, whether the folder is readable and the agent's access (allowed = trusted, asks first = an approval card appears before the agent creates, adds or works in it). Read-only. Call this before cross-vault work or vault management so you use real vault names and paths.",
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    parallelSafe: true,
    async execute() {
      const { vaults } = listVaults()
      return [
        `Flowr vaults (${vaults.length}) — open now: ${vaults.find((v) => v.active)?.name ?? '(unknown)'}:`,
        ...vaults.map(vaultLine),
        '',
        'Only the open vault is loaded in the app. Other vaults are folders on disk: inspect one with vault_inspect, add it with vault_add (repair: true makes a folder that is not a valid vault yet into one), or create a fresh vault with vault_create. The agent never switches, removes or deletes vaults — the user does that in Flowr.',
      ].join('\n')
    },
  }

  const inspectTool: ToolDef = {
    name: 'vault_inspect',
    description:
      'Inspect a folder on disk outside the open vault (read-only, changes nothing): whether it is a valid Flowr vault, what is wrong when it is not (missing folder, no flowr.yaml, empty folder, unreadable or unsupported flowr.yaml), whether it is already registered, whether it overlaps another vault, and counts of notes, canvases, tasks, chats, memories and asset files. Run this first when the user asks to add, repair or convert a folder, or to create a vault there.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute folder path to inspect (a vault folder or a plain folder of files).' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    parallelSafe: true,
    async execute(args) {
      const rawPath = str(args, 'path')
      if (!rawPath) return errorResult('path is required — the folder to inspect.')
      return inspectReport(rawPath)
    },
  }

  const createTool: ToolDef = {
    name: 'vault_create',
    description:
      "Create a new Flowr vault folder on disk and add it to Flowr's vault list WITHOUT switching to it (the current vault stays open). The folder must be missing or empty and must not sit inside another vault or contain one. The user first sees an approval card with the exact path; 'Always allow' also trusts the new vault for the agent. Use for a fresh vault (e.g. one the user wants filled from a content library). Never deletes or switches vaults.",
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute folder path for the new vault (must be missing or empty).' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    capability: 'app',
    async execute(args, ctx) {
      const rawPath = str(args, 'path')
      if (!rawPath) return errorResult('path is required — the folder for the new vault.')
      const resolved = resolvePath(rawPath)
      const home = path.resolve(os.homedir())
      if (resolved === path.parse(resolved).root || samePath(resolved, home)) {
        return errorResult('Pick a folder in the user\'s projects tree — never a drive root or the home folder itself.')
      }
      const overlap = checkVaultOverlap(rawPath)
      if (overlap) return errorResult(overlap.message)
      const check = checkNewVaultFolder(rawPath)
      if (!check.ok) return errorResult(`Cannot create a vault there — ${check.rejection.message}`)
      let decision: Awaited<ReturnType<NonNullable<ToolContext['requestApproval']>>> | null = null
      if (!isVaultTrusted(check.path)) {
        const missing = needsApproval(ctx, 'vault_create')
        if (missing) return missing
        const req: ApprovalRequest = {
          id: `vault_create_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
          command: `vault_create ${check.path}`,
          prefix: 'vault_create',
          title: `Create a new Flowr vault at ${check.path}?`,
          note: 'Flowr will create the vault folders (notes, tasks, chats, memories, assets, …), a default flowr.yaml and AGENTS.md, and add it to the vault list. The current vault stays open; nothing existing is changed.',
          description: `Create vault at ${check.path}`,
        }
        decision = await ctx.requestApproval!(req)
        if (decision !== 'allow_once' && decision !== 'allow_always') {
          return errorResult('The user did not approve creating the vault — nothing was changed.')
        }
      }
      const res = await createVaultAt(check.path)
      if (!res.ok) return errorResult(`Could not create the vault — ${res.rejection.message}`)
      if (decision === 'allow_always') setVaultTrusted(res.path, true)
      const trusted = isVaultTrusted(res.path)
      return `Created vault "${path.basename(res.path)}" at ${res.path} and added it to the vault list${trusted ? ' (agent access: allowed)' : ''}. It stays closed — the user can switch to it from the vault switcher.`
    },
  }

  const addTool: ToolDef = {
    name: 'vault_add',
    description:
      'Add an existing folder on disk to Flowr\'s vault list WITHOUT switching to it. Run vault_inspect first. If the folder is not a valid Flowr vault yet (no flowr.yaml, empty folder, unreadable or unsupported flowr.yaml), pass repair: true: Flowr rewrites a missing or broken flowr.yaml from defaults (the broken file is backed up under .flowr/backups/config/), creates the missing vault folders and seeds bundled skills — notes, tasks, chats and assets are never modified or deleted. The user approves a card with the exact path (and the repairs) first; "Always allow" also trusts that vault for the agent.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path of the existing folder to add.' },
        repair: { type: 'boolean', description: 'Fix flowr.yaml and the vault skeleton first when the folder is not a valid vault yet.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    capability: 'app',
    async execute(args, ctx) {
      const rawPath = str(args, 'path')
      if (!rawPath) return errorResult('path is required — the folder to add.')
      const resolved = resolvePath(rawPath)
      const repair = args.repair === true
      const overlap = checkVaultOverlap(rawPath)
      if (overlap) return errorResult(overlap.message)
      const check = checkExistingVault(rawPath)
      const listed = listVaults().vaults.some((v) => samePath(v.path, resolved))
      if (check.ok) {
        if (listed) return 'That folder is already a Flowr vault and is in the vault list — nothing to add.'
      } else {
        if (check.rejection.code === 'missing' || check.rejection.code === 'not-a-folder') {
          return errorResult(`Cannot add that folder — ${check.rejection.message}`)
        }
        if (listed) {
          return errorResult(`That folder is already in the vault list but is not readable (${check.rejection.message}) Run vault_inspect and tell the user before changing anything.`)
        }
        if (!repair) {
          return errorResult(
            `Not a valid Flowr vault yet (${check.rejection.code}): ${check.rejection.message} Nothing was changed. Run vault_inspect, tell the user what is wrong, then call vault_add with repair: true to write flowr.yaml and the vault folders first (existing files stay).`,
          )
        }
      }
      let decision: Awaited<ReturnType<NonNullable<ToolContext['requestApproval']>>> | null = null
      if (!isVaultTrusted(resolved)) {
        const missing = needsApproval(ctx, 'vault_add')
        if (missing) return missing
        const req: ApprovalRequest = {
          id: `vault_add_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
          command: `vault_add${check.ok ? '' : ' --repair'} ${resolved}`,
          prefix: 'vault_add',
          title: `${check.ok ? 'Add existing vault' : 'Repair and add vault'} at ${resolved}?`,
          note: check.ok
            ? 'Flowr will add this folder to the vault list. The current vault stays open; nothing in the folder is changed.'
            : 'Flowr will make this folder a valid vault first: write flowr.yaml from defaults (a broken flowr.yaml is backed up under .flowr/backups/config/), create the missing vault folders and seed bundled skills. Notes, tasks, chats and assets are kept as they are.',
          description: `${check.ok ? 'Add' : 'Repair and add'} vault at ${resolved}`,
        }
        decision = await ctx.requestApproval!(req)
        if (decision !== 'allow_once' && decision !== 'allow_always') {
          return errorResult('The user did not approve adding the vault — nothing was changed.')
        }
      }
      let actions: string[] = []
      let backup: string | null = null
      if (!check.ok) {
        const rep = await repairVaultAt(resolved)
        if (!rep.ok) return errorResult(`Repair failed — ${rep.rejection.message}`)
        actions = rep.actions
        backup = rep.backup
      }
      const added = addVault(resolved)
      if (!added.ok) return errorResult(`Could not add the vault — ${added.rejection.message}`)
      if (decision === 'allow_always') setVaultTrusted(resolved, true)
      const lines = [
        `Added vault "${path.basename(resolved)}" at ${resolved} to the vault list${isVaultTrusted(resolved) ? ' (agent access: allowed)' : ''}. It stays closed — the user can switch to it from the vault switcher.`,
      ]
      if (actions.length) lines.push(`Repairs: ${actions.join('; ')}.`)
      if (backup) lines.push(`The broken flowr.yaml was saved at ${backup}.`)
      return lines.join(' ')
    },
  }

  const copyTool: ToolDef = {
    name: 'vault_copy',
    description:
      "Clone a registered Flowr vault to a new folder on disk and add the copy to the vault list — the source vault and the open vault are unchanged. Copies settings (flowr.yaml), notes, canvases, tasks, memories, brain, skills, plugins, design systems, profiles, assets, .flowr/.env keys and .flowr/backups. Never copies .git, caches, logs, runtime state or the search index, and leaves chats out unless chats: true. The destination folder must be missing or empty and must not overlap another vault. The user approves a card with the exact paths and size first; 'Always allow' also trusts the new vault. For transferring chats into an existing vault later, copy items with read_content + create_content(vault) instead.",
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Source vault: registered vault name or absolute path.' },
        to: { type: 'string', description: 'Absolute path for the new vault folder (missing or empty folder).' },
        chats: { type: 'boolean', description: 'Also copy chats/ (off by default — chats stay out of a clone unless asked).' },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
    capability: 'app',
    async execute(args, ctx) {
      const fromRaw = str(args, 'from')
      const toRaw = str(args, 'to')
      if (!fromRaw || !toRaw) return errorResult('from (source vault name or path) and to (new folder path) are required.')
      const src = findRegisteredVault(fromRaw)
      if (!src) {
        const names = listVaults()
          .vaults.map((v) => `${v.name} (${v.path})`)
          .join(', ')
        return errorResult(`Unknown source vault "${fromRaw}". Registered vaults: ${names || '(none)'}. Call vault_list first.`)
      }
      if (!src.valid) return errorResult(`Source vault "${src.name}" is not readable right now (folder missing or flowr.yaml invalid) — run vault_inspect on ${src.path}.`)
      const destResolved = resolvePath(toRaw)
      const home = path.resolve(os.homedir())
      if (destResolved === path.parse(destResolved).root || samePath(destResolved, home)) {
        return errorResult('Pick a folder in the user\'s projects tree — never a drive root or the home folder itself.')
      }
      const overlap = checkVaultOverlap(toRaw)
      if (overlap) return errorResult(overlap.message)
      const toCheck = checkNewVaultFolder(toRaw)
      if (!toCheck.ok) return errorResult(`Cannot copy the vault there — ${toCheck.rejection.message}`)
      const chats = args.chats === true
      const plan = copyVaultSummary(src.path, { chats })
      let decision: Awaited<ReturnType<NonNullable<ToolContext['requestApproval']>>> | null = null
      if (!isVaultTrusted(toCheck.path)) {
        const missing = needsApproval(ctx, 'vault_copy')
        if (missing) return missing
        const req: ApprovalRequest = {
          id: `vault_copy_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
          command: `vault_copy "${src.path}" "${toCheck.path}"${chats ? ' --chats' : ''}`,
          prefix: 'vault_copy',
          title: `Copy vault "${src.name}" to ${toCheck.path}?`,
          note: `Copies ${plan.files} file${plan.files === 1 ? '' : 's'} (${fmtBytes(plan.bytes)}): settings, notes, canvases, tasks, memories, brain, skills, plugins, design, profiles, assets, .flowr/.env keys and backups. .git, caches, logs, runtime state and the search index stay out. ${chats ? 'Chats ARE included.' : 'Chats are left out (pass chats: true to include them).'} The source vault and the open vault are not changed.`,
          description: `Clone vault "${src.name}" to ${toCheck.path}`,
        }
        decision = await ctx.requestApproval!(req)
        if (decision !== 'allow_once' && decision !== 'allow_always') {
          return errorResult('The user did not approve copying the vault — nothing was changed.')
        }
      }
      const res = await copyVault(src.path, toCheck.path, { chats })
      if (!res.ok) return errorResult(`Copy failed — ${res.rejection.message}`)
      if (decision === 'allow_always') setVaultTrusted(res.path, true)
      return `Copied vault "${src.name}" to ${res.path} (${res.files} file${res.files === 1 ? '' : 's'}, ${fmtBytes(res.bytes)}) and added it to the vault list${isVaultTrusted(res.path) ? ' (agent access: allowed)' : ''}. The source vault and the open vault are unchanged.${chats ? ' Chats were included.' : ' Chats were left out — call vault_copy with chats: true to include them.'} The copy stays closed — the user can switch to it from the vault switcher.`
    },
  }

  const importTool: ToolDef = {
    name: 'vault_import',
    description:
      'Import a content library folder into a Flowr vault. Markdown, text, HTML, docx, xlsx, pptx, epub and csv/tsv files are converted into notes under notes/<same folders> (relative images and links point at the copied assets; wiki links between library notes become Flowr note links); images and every other file are copied into assets/<same folders>. Hidden entries, node_modules and symlinks are skipped. Target either a NEW vault with `to` (created, filled and registered — the "make a vault from my library" flow) OR an existing registered vault with `vault` (name or path; the open vault works too). The source folder is only read; files already in the target are never overwritten (a numeric suffix is added). The user approves a card naming both folders and the file counts first; "Always allow" also trusts the target vault. Never deletes or switches vaults.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Absolute path of the content library folder to import.' },
        to: { type: 'string', description: 'Absolute path for a NEW vault folder to create and fill (must be missing or empty). Omit when importing into an existing vault.' },
        vault: { type: 'string', description: 'Existing registered vault to import into (name or path; the open vault works too). Omit when creating a new vault with `to`.' },
      },
      required: ['from'],
      additionalProperties: false,
    },
    capability: 'app',
    timeoutMs: 120_000,
    async execute(args, ctx) {
      const fromRaw = str(args, 'from')
      const toRaw = str(args, 'to')
      const vaultRaw = str(args, 'vault')
      if (!fromRaw) return errorResult('from is required — the content library folder to import.')
      if (toRaw && vaultRaw) return errorResult('Pass either `to` (create a new vault) OR `vault` (an existing vault), not both.')
      if (!toRaw && !vaultRaw) {
        return errorResult('Say where the content goes: `to` = absolute path for a NEW vault, or `vault` = an existing registered vault (name or path).')
      }
      const home = path.resolve(os.homedir())
      const sourceDir = resolvePath(fromRaw)
      if (sourceDir === path.parse(sourceDir).root || samePath(sourceDir, home)) {
        return errorResult('Pick the library folder itself — never a drive root or the home folder.')
      }
      const planned = planLibraryImport(sourceDir)
      if (!planned.ok) return errorResult(planned.error)
      const plan = planned.plan

      let destDir: string
      let destName: string
      let createNew = false
      if (toRaw) {
        const destResolved = resolvePath(toRaw)
        if (destResolved === path.parse(destResolved).root || samePath(destResolved, home)) {
          return errorResult('Pick a folder in the user\'s projects tree for the new vault — never a drive root or the home folder itself.')
        }
        const overlap = checkVaultOverlap(toRaw)
        if (overlap) return errorResult(overlap.message)
        const toCheck = checkNewVaultFolder(toRaw)
        if (!toCheck.ok) return errorResult(`Cannot create a vault there — ${toCheck.rejection.message}`)
        destDir = toCheck.path
        destName = path.basename(destDir)
        createNew = true
      } else {
        const listed = findRegisteredVault(vaultRaw as string)
        if (!listed) {
          const names = listVaults()
            .vaults.map((v) => `${v.name} (${v.path})`)
            .join(', ')
          return errorResult(`Unknown vault "${vaultRaw}". Registered vaults: ${names || '(none)'}. Call vault_list first.`)
        }
        if (!listed.valid) return errorResult(`Vault "${listed.name}" is not readable right now — run vault_inspect on ${listed.path}.`)
        destDir = listed.path
        destName = listed.name
        const a = path.resolve(sourceDir)
        const b = path.resolve(destDir)
        if (a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep)) {
          return errorResult('The library folder must be outside the target vault — it cannot be the vault itself, sit inside it or contain it.')
        }
      }

      const fmtList = Object.entries(plan.byFormat)
        .map(([k, n]) => `${k} ${n}`)
        .join(', ')
      const skippedNote = plan.skipped.length ? ` Skipped ${plan.skipped.length} hidden/system entr${plan.skipped.length === 1 ? 'y' : 'ies'}.` : ''
      let decision: Awaited<ReturnType<NonNullable<ToolContext['requestApproval']>>> | null = null
      if (!isVaultTrusted(destDir)) {
        const missing = needsApproval(ctx, 'vault_import')
        if (missing) return missing
        const req: ApprovalRequest = {
          id: `vault_import_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
          command: `vault_import "${sourceDir}" -> "${destDir}"`,
          prefix: 'vault_import',
          title: createNew
            ? `Create vault "${destName}" at ${destDir} from library "${path.basename(sourceDir)}"?`
            : `Import library "${path.basename(sourceDir)}" into vault "${destName}" (${destDir})?`,
          note: `${plan.entries.length} file(s), ${fmtBytes(plan.bytes)} (${fmtList}): ${plan.notes} become notes under notes/, ${plan.assets} are copied to assets/.${skippedNote} ${createNew ? 'The new vault is created, filled, registered and stays closed.' : `Files are added to vault "${destName}"; existing items are never overwritten and the source folder is only read.`}`,
          description: `Import content library into ${createNew ? 'a new vault' : `vault "${destName}"`}`,
        }
        decision = await ctx.requestApproval!(req)
        if (decision !== 'allow_once' && decision !== 'allow_always') {
          return errorResult('The user did not approve the import — nothing was changed.')
        }
      }

      let repo: VaultRepo
      if (createNew) {
        const created = await createVaultAt(destDir)
        if (!created.ok) return errorResult(`Could not create the vault — ${created.rejection.message}`)
        destDir = created.path
        repo = targetRepoFor(destDir)
      } else {
        const isActive = listVaults().vaults.some((v) => v.active && samePath(v.path, destDir))
        if (isActive) {
          if (!activeRepo) return errorResult(`Vault "${destName}" is the open vault, but no open-vault handle is available here — import into another vault or ask the user.`)
          repo = activeRepo
        } else {
          repo = targetRepoFor(destDir)
        }
      }

      const result = await runLibraryImport(plan, { repo, vaultDir: destDir })
      if (decision === 'allow_always') setVaultTrusted(destDir, true)
      const skipped = result.skipped.length
        ? ` Skipped ${result.skipped.length}: ${result.skipped
            .slice(0, 5)
            .map((s) => `${s.rel} (${s.reason})`)
            .join('; ')}${result.skipped.length > 5 ? ', …' : ''}.`
        : ''
      const truncated = result.truncated.length ? ` Truncated (source too long): ${result.truncated.slice(0, 5).join(', ')}.` : ''
      return `Imported "${path.basename(sourceDir)}" into ${createNew ? `new vault "${destName}" at ${destDir}` : `vault "${destName}"`}: ${result.notes.length} note(s) created under notes/, ${result.assets.length} asset(s) copied to assets/${isVaultTrusted(destDir) ? ' (agent access: allowed)' : ''}.${skipped}${truncated}${createNew ? ' The vault is registered and stays closed — the user can switch to it from the vault switcher.' : ''}`
    },
  }

  return [listTool, inspectTool, createTool, addTool, copyTool, importTool]
}
