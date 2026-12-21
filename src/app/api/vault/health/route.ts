import { createModelClient } from '@/lib/agent/models'
import { clearReviewQueue, resetReviewAttempts, resumeMemoryReviewQueue } from '@/lib/agent/memoryReview'
import { cleanupOrphanProcesses } from '@/lib/agent/processRegistry'
import { readEnv as readVaultEnv } from '@/lib/vault/env'
import { patchReliabilityState, clearReliabilityKey } from '@/lib/vault/reliabilityState'
import { checkVaultHealth } from '@/lib/health'
import { getVault } from '@/lib/vault/service'
import { getTurnSessionRegistry } from '@/lib/agent/sessions'
import type { HealthReport } from '@/lib/health'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function withoutLiveJournals(report: HealthReport): HealthReport {
  const registry = getTurnSessionRegistry()
  const liveId = (chatId: string): boolean => {
    const s = registry.findByChat(chatId)
    return !!s && !['done', 'error', 'aborted'].includes(s.status)
  }
  if (!report.interrupted.some((t) => liveId(t.chatId))) return report
  const interrupted = report.interrupted.filter((t) => !liveId(t.chatId))
  const checks = report.checks.flatMap((c) => {
    if (c.id !== 'turns') return [c]
    if (!interrupted.length) return []
    return [
      {
        ...c,
        message: `${interrupted.length} interrupted repl${interrupted.length === 1 ? 'y is' : 'ies are'} waiting in chat to resume or discard.`,
      },
    ]
  })
  return { ...report, interrupted, checks }
}

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/** GET /api/vault/health — preflight health report for the status strip. */
export async function GET(): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) {
      return json({
        ok: false,
        checkedAt: new Date().toISOString(),
        safeMode: false,
        checks: [
          {
            id: 'vault',
            label: 'Vault folder',
            status: 'error',
            message: 'No vault is open — open or create a vault first.',
            fix: { id: 'open_system', label: 'Open System' },
          },
        ],
        interrupted: [],
        memoryQueue: { queued: 0, failed: 0, jobs: [] },
        orphans: [],
      })
    }
    return json(withoutLiveJournals(await checkVaultHealth(svc)))
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}

/** POST /api/vault/health — run one recovery action: retry/clear memory, cleanup orphans, rebuild, repair config. */
export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {}
  try {
    const j = (await req.json()) as unknown
    if (j && typeof j === 'object' && !Array.isArray(j)) body = j as Record<string, unknown>
  } catch {
    /* allow empty body */
  }
  const action = typeof body.action === 'string' ? body.action : ''
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    const { repo, vaultDir } = svc
    switch (action) {
      case 'cleanup_orphans': {
        const result = cleanupOrphanProcesses(vaultDir, { kill: true })
        patchReliabilityState(vaultDir, {
          lastCleanup: { at: new Date().toISOString(), killed: result.killed, deadCleared: result.found.length - result.alive.length },
        })
        break
      }
      case 'retry_memory': {
        await resetReviewAttempts(vaultDir)
        await resumeMemoryReviewQueue(repo, vaultDir, { createModel: createModelClient, readEnv: readVaultEnv })
        break
      }
      case 'clear_memory': {
        await clearReviewQueue(vaultDir)
        break
      }
      case 'rebuild_index': {
        repo.rebuildIndex()
        clearReliabilityKey(vaultDir, 'safeMode')
        break
      }
      case 'repair_config': {
        const cfg = await repo.updateConfig({})
        // Ensure the written YAML is valid; updateConfig already snapshots the broken file.
        if (!cfg) return json({ error: 'Config could not be repaired.' }, 500)
        break
      }
      default:
        return json({ error: `Unknown action: ${action || '(none)'}` }, 400)
    }
    return json(withoutLiveJournals(await checkVaultHealth(svc)))
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}
