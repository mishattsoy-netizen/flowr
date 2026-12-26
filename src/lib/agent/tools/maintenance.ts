import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import {
  archiveCategories,
  auditVault,
  readLastMaintenance,
  type MaintenanceAudit,
  type MaintenanceCategoryId,
} from '@/lib/vault/maintenance'
import { errorResult, strArray } from './util'

const VALID: MaintenanceCategoryId[] = [
  'empty_notes',
  'duplicate_notes',
  'stale_notes',
  'unused_assets',
  'old_chats',
  'old_tasks',
]

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatAudit(audit: MaintenanceAudit, lastRun: ReturnType<typeof readLastMaintenance>): string {
  const lines: string[] = []
  lines.push(
    audit.healthy
      ? `VAULT AUDIT — healthy: nothing to tidy (${audit.generatedAt.slice(0, 16).replace('T', ' ')} UTC).`
      : `VAULT AUDIT — ${audit.totalItems} item${audit.totalItems === 1 ? '' : 's'} to tidy${audit.totalBytes ? ` · ${fmtBytes(audit.totalBytes)}` : ''}.`,
  )
  if (!audit.healthy) {
    for (const c of audit.categories) {
      if (c.count === 0) continue
      const size = c.bytes ? ` · ${fmtBytes(c.bytes)}` : ''
      lines.push(`- ${c.id} — ${c.label}: ${c.count}${size} (${c.description})`)
      for (const it of c.items.slice(0, 4)) lines.push(`    ${it.path}${it.reason ? ` — ${it.reason}` : ''}`)
      if (c.count > 4) lines.push(`    … ${c.count - 4} more`)
    }
  }
  lines.push(
    'Archiving moves files into .flowr/archive/<timestamp>/ (never deletes them; move them back to undo) and rebuilds the index. Ask the user which categories to archive — vault_tidy shows an approval card with the exact counts.',
  )
  if (lastRun) {
    lines.push(`Last tidy: ${lastRun.at.slice(0, 16).replace('T', ' ')} UTC · ${lastRun.moved} moved → ${lastRun.archivedTo}`)
  }
  return lines.join('\n')
}

/**
 * Vault maintenance tools: vault_audit (read-only) and vault_tidy (approval-gated archive).
 * vault_audit is always available; vault_tidy is an app-capability tool.
 */
export function maintenanceTools(repo: VaultRepo): ToolDef[] {
  const vaultDir = repo.vaultDir
  return [
    {
      name: 'vault_audit',
      description:
        'Run a read-only vault maintenance audit: empty notes, duplicate notes (exact copies, newest kept), stale unlinked notes (90+ days), unused assets/images (7+ days, unreferenced), old non-starred chats (180+ days), finished old tasks (90+ days). Returns counts, bytes and a short preview per category plus the last tidy run. Nothing is changed. Call this when the user asks to clean up / organize the vault, or after a big import.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      parallelSafe: true,
      async execute() {
        return formatAudit(auditVault(vaultDir), readLastMaintenance(vaultDir))
      },
    },
    {
      name: 'vault_tidy',
      description:
        'Archive selected audit categories into .flowr/archive/<timestamp>/ (files are moved, never deleted; undo by moving them back) and rebuild the search index. Always run vault_audit first and pass only categories the user agreed to. Categories: empty_notes, duplicate_notes, stale_notes, unused_assets, old_chats, old_tasks. A confirmation card with the exact counts appears first; if the user declines, nothing changes. Prefer this over deleting files; never use run_command for cleanup.',
      parameters: {
        type: 'object',
        properties: {
          categories: {
            type: 'array',
            items: { type: 'string', enum: [...VALID] },
            description: 'Audit categories to archive (e.g. ["unused_assets", "duplicate_notes"]).',
          },
        },
        required: ['categories'],
      },
      capability: 'app',
      async execute(args, ctx) {
        const raw = strArray(args, 'categories') ?? []
        const categories = [...new Set(raw.filter((c): c is MaintenanceCategoryId => VALID.includes(c as MaintenanceCategoryId)))]
        if (!categories.length) {
          return errorResult(`categories is required — pick from: ${VALID.join(', ')}. Run vault_audit first.`)
        }
        const audit = auditVault(vaultDir)
        const selected = audit.categories.filter((c) => categories.includes(c.id) && c.count > 0)
        if (!selected.length) {
          return 'Nothing to archive in those categories — the audit found no matching items. Run vault_audit to see the current state.'
        }
        const total = selected.reduce((n, c) => n + c.count, 0)
        const bytes = selected.reduce((n, c) => n + c.bytes, 0)
        if (typeof ctx.requestApproval !== 'function') {
          return errorResult('vault_tidy needs the user\'s confirmation, but no approval channel is available here — nothing was changed.')
        }
        const req: ApprovalRequest = {
          id: `tidy_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
          command: `vault_tidy ${categories.join(', ')}`,
          prefix: `vault_tidy:${categories.join(',')}`,
          title: `Tidy vault: archive ${total} item${total === 1 ? '' : 's'}?`,
          note: `${selected.map((c) => `${c.label}: ${c.count}`).join(' · ')}${bytes ? ` · ${fmtBytes(bytes)}` : ''}. Files move to .flowr/archive/<timestamp>/ — nothing is deleted; move them back to undo.`,
          description: `Archive vault maintenance candidates: ${categories.join(', ')}`,
        }
        const decision = await ctx.requestApproval(req)
        if (decision !== 'allow_once' && decision !== 'allow_always') {
          return errorResult('The user did not approve the tidy — nothing was changed.')
        }
        const res = archiveCategories(vaultDir, categories)
        if (!res.ok || !res.run) return errorResult(res.error ?? 'Tidy failed.')
        try {
          repo.rebuildIndex()
        } catch {
          /* best effort */
        }
        const movedBy = res.run.categories
          .filter((c) => c.moved > 0)
          .map((c) => `${c.label}: ${c.moved}`)
          .join(' · ')
        return `Archived ${res.run.moved} item${res.run.moved === 1 ? '' : 's'} → ${res.run.archivedTo}/ (${movedBy || 'nothing moved'}). Search index rebuilt. Undo: move the files back from ${res.run.archivedTo}/.`
      },
    },
  ]
}
