import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import type { VaultService } from '@/lib/vault/service'
import type { HealthReport } from '@/lib/health'
import { buildDiagnostics } from '@/lib/diagnostics'
import { clearReliabilityKey } from '@/lib/vault/reliabilityState'
import { VAULT_DIRS, ensureVaultDirs } from '@/lib/vault/repo/init'
import { listLibraryBundles, seedBundledSkills } from '@/lib/skills/install'
import { cleanupOrphanAttachments, cleanupTempAttachments } from '@/lib/vault/attachments'
import { discardTurnJournal, listRecoveredTurns } from '@/lib/agent/turnJournal'
import { errorResult, str } from './util'

const REPAIR_ACTIONS = [
  'rebuild_index',
  'repair_config',
  'clear_web_cache',
  'clear_tool_results_cache',
  'clear_orphan_attachments',
  'discard_turn_journal',
  'reseed_missing_dirs',
  'reseed_core_skills',
] as const

type RepairAction = (typeof REPAIR_ACTIONS)[number]

/** Actions that delete or overwrite user-visible state → the user confirms on an approval card first. */
const NEEDS_APPROVAL: Record<RepairAction, { title: string; note: string } | null> = {
  rebuild_index: null,
  reseed_missing_dirs: null,
  reseed_core_skills: null,
  repair_config: {
    title: 'Repair flowr.yaml?',
    note: 'Rewrites flowr.yaml with valid defaults (the broken file is backed up under .flowr/backups/). Settings that were readable are kept.',
  },
  clear_web_cache: {
    title: 'Clear the web cache?',
    note: 'Deletes cached web pages under .flowr/cache/web/ — nothing in notes or chats is touched; pages will be fetched again when needed.',
  },
  clear_tool_results_cache: {
    title: 'Clear the tool-results cache?',
    note: 'Deletes spilled oversized tool outputs under .flowr/cache/tool-results/ and saved step outputs under .flowr/cache/tool-details/ — nothing in notes or chats is touched (old “Full output” step links stop working).',
  },
  clear_orphan_attachments: {
    title: 'Clean up orphan attachments?',
    note: 'Deletes temporary uploads and files in assets/chat/ that no chat references any more.',
  },
  discard_turn_journal: {
    title: 'Discard interrupted reply drafts?',
    note: 'Drops the saved in-progress drafts of interrupted replies — they will not be resumable in chat.',
  },
}

function countFiles(dir: string): number {
  let n = 0
  const walk = (d: string) => {
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(d, e.name))
      else n += 1
    }
  }
  walk(dir)
  return n
}

function clearDir(dir: string): number {
  const removed = countFiles(dir)
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    /* best effort */
  }
  fs.mkdirSync(dir, { recursive: true })
  return removed
}

function formatHealth(d: Awaited<ReturnType<typeof buildDiagnostics>>): string {
  const h = d.health as HealthReport
  const cfg = (d.config ?? null) as Record<string, unknown> | null
  const lines: string[] = []
  lines.push(
    `FLOWR HEALTH — ${h.ok ? 'OK (no errors)' : 'ISSUES FOUND'} · app ${d.appVersion} · ${d.electron} · ${d.platform} ${d.arch} · node ${d.node}`,
  )
  lines.push(`Vault: "${String(d.vaultName ?? '')}"${h.safeMode ? ' · SAFE MODE active' : ''}`)
  if (cfg) {
    lines.push(
      `Config: ${String(cfg.provider)}/${String(cfg.model)} · effort ${String(cfg.effort ?? 'default')} · thinking ${String(cfg.thinking ?? 'default')} · preset ${String(cfg.agentPreset)} · memory saving ${String(cfg.memorySaving)} · web ${String(cfg.webBackend)} · shell ${String(cfg.shellPolicy)}`,
    )
  } else {
    lines.push('Config: flowr.yaml could not be read (repair_config rewrites it from defaults and backs up the broken file).')
  }
  lines.push('Checks:')
  for (const c of h.checks) {
    lines.push(`- [${c.status}] ${c.label} — ${c.message}${c.fix ? ` (UI fix: ${c.fix.id})` : ''}`)
  }
  lines.push(
    `Interrupted replies: ${h.interrupted.length}${h.interrupted.length ? ` (${h.interrupted.slice(0, 3).map((t) => `chat ${t.chatId}`).join(', ')}${h.interrupted.length > 3 ? ', …' : ''})` : ''}`,
  )
  lines.push(
    `Memory review queue: ${h.memoryQueue.queued} queued, ${h.memoryQueue.failed} failed${h.memoryQueue.failed ? ` — ${h.memoryQueue.jobs.filter((j) => j.lastError).slice(0, 2).map((j) => j.lastError).join(' | ')}` : ''}`,
  )
  lines.push(`Orphan background processes: ${h.orphans.length ? h.orphans.join(', ') : 'none'}`)
  lines.push(`Env keys present (names only): ${(d.envKeys as string[] | undefined)?.join(', ') || 'none'}`)
  const backups = d.backups as { count?: number } | undefined
  lines.push(`Backups: ${backups?.count ?? 0}`)
  const logs = d.logs as { shellTail?: string[]; memoryTail?: string[] } | undefined
  if (logs?.shellTail?.length) lines.push(`Shell log tail (redacted):\n${logs.shellTail.slice(-5).join('\n')}`)
  if (logs?.memoryTail?.length) lines.push(`Memory log tail (redacted):\n${logs.memoryTail.slice(-5).join('\n')}`)
  lines.push(`Repairs available with flowr_repair: ${REPAIR_ACTIONS.join(', ')}`)
  return lines.join('\n')
}

/**
 * Flowr self-knowledge tools: flowr_health (read-only diagnostics) and flowr_repair (safe maintenance).
 * flowr_health is always available; flowr_repair is an app-capability tool (Default/Max presets).
 */
export function flowrTools(repo: VaultRepo): ToolDef[] {
  const vaultDir = repo.vaultDir
  const svc = { repo, vaultDir } as unknown as VaultService
  return [
    {
      name: 'flowr_health',
      description:
        'Run Flowr\'s own health check and diagnostics: vault writable, search index, flowr.yaml validity, provider key / local server, memory review queue, interrupted replies, orphan background processes, backups, recent redacted logs. Read-only. Call this when the user reports Flowr behaving badly (errors, broken settings, missing skills, stuck replies) before proposing or running a repair.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      parallelSafe: true,
      async execute() {
        const d = await buildDiagnostics(svc)
        return formatHealth(d)
      },
    },
    {
      name: 'flowr_repair',
      description:
        'Run one safe Flowr repair action. Actions: rebuild_index (rebuild the search index), repair_config (rewrite an invalid flowr.yaml from defaults, backs up the broken file), clear_web_cache, clear_tool_results_cache, clear_orphan_attachments (temp uploads + unreferenced assets/chat files), discard_turn_journal (drop interrupted reply drafts), reseed_missing_dirs (recreate missing vault folders), reseed_core_skills (reinstall missing core skills). Actions that delete or overwrite state (repair_config, clear_*, discard_turn_journal) ask the user on an approval card first — if they decline, nothing changes. Always run flowr_health before and after so you can confirm the fix.',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...REPAIR_ACTIONS],
            description: 'Which repair to run.',
          },
        },
        required: ['action'],
      },
      capability: 'app',
      async execute(args, ctx) {
        const action = (str(args, 'action') ?? '') as RepairAction
        if (!REPAIR_ACTIONS.includes(action)) {
          return errorResult(`Unknown action "${action || '(none)'}". Valid actions: ${REPAIR_ACTIONS.join(', ')}.`)
        }
        const approval = NEEDS_APPROVAL[action]
        if (approval) {
          if (typeof ctx.requestApproval !== 'function') {
            return errorResult(
              `flowr_repair ${action} needs the user's confirmation, but no approval channel is available here — nothing was changed.`,
            )
          }
          const req: ApprovalRequest = {
            id: `repair_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
            command: `flowr_repair ${action}`,
            prefix: `flowr_repair:${action}`,
            title: approval.title,
            note: approval.note,
            description: `Run Flowr repair: ${action}`,
          }
          const decision = await ctx.requestApproval(req)
          if (decision !== 'allow_once' && decision !== 'allow_always') {
            return errorResult(`The user did not approve flowr_repair ${action} — nothing was changed.`)
          }
        }
        try {
          switch (action) {
            case 'rebuild_index': {
              repo.rebuildIndex()
              clearReliabilityKey(vaultDir, 'safeMode')
              return `Rebuilt the search index — ${repo.docCount()} items indexed. Safe mode cleared.`
            }
            case 'repair_config': {
              const cfg = await repo.updateConfig({})
              if (!cfg) return errorResult('flowr.yaml could not be repaired.')
              return 'Repaired flowr.yaml — rewritten with valid defaults; the broken file was backed up under .flowr/backups/.'
            }
            case 'clear_web_cache': {
              const removed = clearDir(path.join(vaultDir, '.flowr', 'cache', 'web'))
              return `Cleared the web cache — ${removed} cached file${removed === 1 ? '' : 's'} removed.`
            }
            case 'clear_tool_results_cache': {
              const removed = clearDir(path.join(vaultDir, '.flowr', 'cache', 'tool-results'))
              const removedDetails = clearDir(path.join(vaultDir, '.flowr', 'cache', 'tool-details'))
              const total = removed + removedDetails
              return `Cleared the tool-results cache — ${total} spilled output file${total === 1 ? '' : 's'} removed.`
            }
            case 'clear_orphan_attachments': {
              const orphanAssets = await cleanupOrphanAttachments(vaultDir)
              const temp = await cleanupTempAttachments(vaultDir)
              return `Cleaned up attachments — ${orphanAssets.length} unreferenced chat asset${orphanAssets.length === 1 ? '' : 's'} and ${temp} temporary upload${temp === 1 ? '' : 's'} removed.`
            }
            case 'discard_turn_journal': {
              const turns = listRecoveredTurns(vaultDir)
              if (!turns.length) return 'No interrupted reply journals to discard.'
              for (const t of turns) discardTurnJournal(vaultDir, t.chatId)
              return `Discarded ${turns.length} interrupted reply journal${turns.length === 1 ? '' : 's'} — those drafts will not be resumable.`
            }
            case 'reseed_missing_dirs': {
              const before = VAULT_DIRS.filter((d) => !fs.existsSync(path.join(vaultDir, d)))
              await ensureVaultDirs(vaultDir)
              return before.length
                ? `Recreated ${before.length} missing vault folder${before.length === 1 ? '' : 's'}: ${before.join(', ')}.`
                : 'All vault folders already exist — nothing to reseed.'
            }
            case 'reseed_core_skills': {
              const core = listLibraryBundles().find((b) => b.bundle === 'core')?.skills ?? []
              const missing = core.map((s) => s.name).filter((name) => !fs.existsSync(path.join(vaultDir, 'skills', name, 'SKILL.md')))
              if (!missing.length) return 'All core skills are already installed — nothing to reseed.'
              const cfg = await repo.getConfig()
              const seeded = cfg.skills.seeded.filter((n) => !missing.includes(n))
              await repo.updateConfig({ skills: { seeded } })
              const installed = seedBundledSkills(vaultDir, ['core'])
              return `Reseeded core skills: ${installed.join(', ') || '(nothing installed — check the bundled skills library)'}.`
            }
          }
        } catch (err) {
          return errorResult(`flowr_repair ${action} failed: ${err instanceof Error ? err.message : String(err)}`)
        }
      },
    },
  ]
}
