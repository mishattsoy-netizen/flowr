import * as fs from 'node:fs'
import type { VaultService } from '@/lib/vault/service'
import { readReliabilityState } from '@/lib/vault/reliabilityState'
import { listRecoveredTurns } from '@/lib/agent/turnJournal'
import { readReviewQueue } from '@/lib/agent/memoryReview'
import { readTrackedProcesses } from '@/lib/agent/processRegistry'
import { getTurnSessionRegistry } from '@/lib/agent/sessions'
import { localModelState } from '@/lib/agent/localModelState'
import { readEnv as readVaultEnv } from '@/lib/vault/env'

/** Startup / preflight health check (Slice 5d.4). Pure-ish: injectable probes for tests. */

export type HealthStatus = 'ok' | 'warn' | 'error'

export type HealthFixId =
  | 'rebuild_index'
  | 'repair_config'
  | 'open_models'
  | 'open_providers'
  | 'open_system'
  | 'retry_memory'
  | 'clear_memory'
  | 'cleanup_orphans'

export interface HealthFix {
  id: HealthFixId
  label: string
}

export interface HealthCheck {
  id: 'vault' | 'index' | 'config' | 'provider' | 'model' | 'memory' | 'shell' | 'turns'
  label: string
  status: HealthStatus
  message: string
  fix?: HealthFix
}

export interface HealthReport {
  ok: boolean
  checkedAt: string
  safeMode: boolean
  checks: HealthCheck[]
  interrupted: Array<{ chatId: string; turnId: string; prompt: string; updatedAt: number; textPreview: string }>
  memoryQueue: {
    queued: number
    failed: number
    jobs: Array<{ id: string; chatId: string; attempts: number; lastError?: string }>
  }
  orphans: number[]
}

export interface HealthDeps {
  probeProvider?: boolean
  readEnv?: (vaultDir: string) => Record<string, string>
  localState?: typeof localModelState
  fetchImpl?: typeof fetch
  now?: () => Date
  /** Test hook: override process liveness probe. */
  processAlive?: (pid: number) => boolean
}

const CLOUD_KEYS: Record<string, string[]> = {
  openrouter: ['OPENROUTER_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
}

function providerLabel(provider: string): string {
  if (provider === 'lmstudio') return 'LM Studio'
  if (provider === 'ollama') return 'Ollama'
  if (provider === 'openrouter') return 'OpenRouter'
  if (provider === 'gemini') return 'Gemini'
  return provider
}

export async function checkVaultHealth(vault: VaultService, deps: HealthDeps = {}): Promise<HealthReport> {
  const { repo, vaultDir } = vault
  const checks: HealthCheck[] = []
  const state = readReliabilityState(vaultDir)

  // 1) Vault writable
  let writable = true
  try {
    fs.accessSync(vaultDir, fs.constants.W_OK)
  } catch {
    writable = false
  }
  checks.push(
    writable
      ? { id: 'vault', label: 'Vault folder', status: 'ok', message: 'Vault folder is writable.' }
      : {
          id: 'vault',
          label: 'Vault folder',
          status: 'error',
          message: 'The vault folder is read-only or locked — Flowr cannot save changes.',
          fix: { id: 'open_system', label: 'Open System' },
        },
  )

  // 2) Index usable / safe mode flag
  let indexOk = true
  let docCount = 0
  try {
    docCount = repo.docCount()
  } catch (err) {
    indexOk = false
    checks.push({
      id: 'index',
      label: 'Search index',
      status: 'error',
      message: `Search index is unavailable: ${err instanceof Error ? err.message : String(err)}`,
      fix: { id: 'rebuild_index', label: 'Rebuild index' },
    })
  }
  if (indexOk) {
    if (state.safeMode) {
      checks.push({
        id: 'index',
        label: 'Search index',
        status: 'warn',
        message: `Index was rebuilt after a problem: ${state.safeMode.reason}`,
        fix: { id: 'rebuild_index', label: 'Rebuild index' },
      })
    } else {
      checks.push({ id: 'index', label: 'Search index', status: 'ok', message: `Search index is ready (${docCount} items).` })
    }
  }

  // 3) Config validity
  let cfg = null as Awaited<ReturnType<typeof repo.getConfig>> | null
  try {
    cfg = await repo.getConfig()
  } catch (err) {
    checks.push({
      id: 'config',
      label: 'Settings file',
      status: 'error',
      message: `flowr.yaml could not be read: ${err instanceof Error ? err.message : String(err)}`,
      fix: { id: 'repair_config', label: 'Repair config' },
    })
  }
  if (cfg) {
    if (state.configIssue) {
      checks.push({
        id: 'config',
        label: 'Settings file',
        status: 'warn',
        message: `flowr.yaml was invalid (${state.configIssue.message.slice(0, 120)}). Defaults are active; a backup was saved.`,
        fix: { id: 'repair_config', label: 'Repair config' },
      })
    } else {
      checks.push({ id: 'config', label: 'Settings file', status: 'ok', message: 'flowr.yaml is valid.' })
    }
  }

  // 4) Provider / model checks
  if (cfg) {
    const provider = cfg.model.provider
    const label = providerLabel(provider)
    const env = (deps.readEnv ?? readVaultEnv)(vaultDir)
    if (!cfg.model.model?.trim()) {
      checks.push({
        id: 'model',
        label: 'Model',
        status: 'error',
        message: 'No model is selected.',
        fix: { id: 'open_models', label: 'Choose model' },
      })
    } else if (provider === 'ollama' || provider === 'lmstudio') {
      const base = provider === 'ollama' ? cfg.local.ollama_url : cfg.local.lmstudio_url
      let reachable = true
      if (deps.probeProvider !== false) {
        try {
          const fetchImpl = deps.fetchImpl ?? fetch
          const url = provider === 'ollama' ? `${base.replace(/\/$/, '')}/api/tags` : `${base.replace(/\/$/, '')}/v1/models`
          const res = await fetchImpl(url, { signal: AbortSignal.timeout(1500) })
          reachable = res.ok
        } catch {
          reachable = false
        }
      }
      if (!reachable) {
        checks.push({
          id: 'provider',
          label: 'Provider',
          status: 'warn',
          message: `${label} isn’t reachable at ${base}. Start its local server to chat.`,
          fix: { id: 'open_models', label: 'Check local server' },
        })
      } else {
        checks.push({ id: 'provider', label: 'Provider', status: 'ok', message: `${label} is reachable.` })
        try {
          const st = await (deps.localState ?? localModelState)(provider, base, cfg.model.model)
          if (st && !st.loaded && !st.loading) {
            checks.push({
              id: 'model',
              label: 'Model',
              status: 'warn',
              message: `${cfg.model.model} is available but not loaded yet — it will load on the first message.`,
              fix: { id: 'open_models', label: 'Open Models' },
            })
          } else {
            checks.push({ id: 'model', label: 'Model', status: 'ok', message: `${cfg.model.model} is ready.` })
          }
        } catch {
          checks.push({ id: 'model', label: 'Model', status: 'ok', message: `${cfg.model.model} selected.` })
        }
      }
    } else {
      const names = CLOUD_KEYS[provider] ?? []
      const missing = names.length > 0 && !names.some((k) => (env[k] ?? '').trim())
      if (missing) {
        checks.push({
          id: 'provider',
          label: 'Provider',
          status: 'warn',
          message: `${label} API key is missing.`,
          fix: { id: 'open_providers', label: 'Open Providers' },
        })
      } else {
        checks.push({ id: 'provider', label: 'Provider', status: 'ok', message: `${label} key is configured.` })
      }
      checks.push({ id: 'model', label: 'Model', status: 'ok', message: `${cfg.model.model} selected.` })
    }
  }

  // 5) Memory review queue
  let queueSummary: HealthReport['memoryQueue'] = { queued: 0, failed: 0, jobs: [] }
  try {
    const q = await readReviewQueue(vaultDir)
    const jobs = q.jobs.map((j) => ({
      id: j.id,
      chatId: j.chatId,
      attempts: j.attempts ?? 0,
      ...(j.lastError ? { lastError: j.lastError } : {}),
    }))
    const failed = jobs.filter((j) => !!j.lastError).length
    queueSummary = { queued: jobs.length, failed, jobs }
    if (failed > 0) {
      checks.push({
        id: 'memory',
        label: 'Memory review',
        status: 'warn',
        message: `${failed} memory review job${failed === 1 ? '' : 's'} failed and ${queueSummary.queued} queued.`,
        fix: { id: 'retry_memory', label: 'Retry review' },
      })
    } else if (jobs.length > 0) {
      checks.push({
        id: 'memory',
        label: 'Memory review',
        status: 'ok',
        message: `${jobs.length} memory review job${jobs.length === 1 ? '' : 's'} queued.`,
      })
    }
  } catch {
    /* queue file unreadable → treat as empty */
  }

  // 6) Orphan shell processes
  let orphans: number[] = []
  try {
    const tracked = readTrackedProcesses(vaultDir)
    const aliveFn = deps.processAlive
    orphans = tracked.filter((p) => (aliveFn ? aliveFn(p.pid) : isAlive(p.pid))).map((p) => p.pid)
    if (orphans.length > 0) {
      checks.push({
        id: 'shell',
        label: 'Background commands',
        status: 'warn',
        message: `${orphans.length} background command${orphans.length === 1 ? '' : 's'} from a previous run may still be running.`,
        fix: { id: 'cleanup_orphans', label: 'Clean up' },
      })
    }
  } catch {
    /* ignore */
  }
  // 7) Interrupted turns (informational in the report; open chat shows the recovery card)
  const activeChats = new Set(
    getTurnSessionRegistry()
      .snapshot()
      .filter((s) => !['done', 'error', 'aborted'].includes(s.status) && s.chatId)
      .map((s) => s.chatId as string),
  )
  const interrupted = listRecoveredTurns(vaultDir)
    // A journal exists for the whole duration of a live reply — only turns that are no longer
    // running belong in the warning / sidebar dot / banner.
    .filter((t) => !activeChats.has(t.chatId))
    .map((t) => ({
      chatId: t.chatId,
      turnId: t.turnId,
      prompt: t.prompt.slice(0, 200),
      updatedAt: t.updatedAt,
      textPreview: t.text.slice(0, 160),
    }))
  if (interrupted.length > 0) {
    checks.push({
      id: 'turns',
      label: 'Interrupted replies',
      status: 'warn',
      message: `${interrupted.length} interrupted repl${interrupted.length === 1 ? 'y is' : 'ies are'} waiting in chat to resume or discard.`,
    })
  }

  return {
    ok: checks.every((c) => c.status !== 'error'),
    checkedAt: (deps.now?.() ?? new Date()).toISOString(),
    safeMode: !!state.safeMode,
    checks,
    interrupted,
    memoryQueue: queueSummary,
    orphans,
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}
