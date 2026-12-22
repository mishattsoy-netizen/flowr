import { promises as fs } from 'node:fs'
import {
  MediaError,
  ensureWhisperModel,
  mediaModelPath,
  WHISPER_MODELS,
  type WhisperModelName,
} from './tools'
import { WHISPER_MODEL_BYTES } from './modelSizes'

export type DownloadStatus = 'running' | 'done' | 'error' | 'cancelled'

export interface ModelDownloadJob {
  id: string
  model: WhisperModelName
  status: DownloadStatus
  received: number
  totalBytes: number
  pct: number
  startedAt: number
  finishedAt?: number
  error?: string
}

interface InternalJob extends ModelDownloadJob {
  key: string
  vaultDir: string
  controller: AbortController
}

interface Registry {
  jobs: Map<string, InternalJob>
}

const globalKey = '__flowrMediaDownloadJobs'
const g = globalThis as unknown as Record<string, Registry | undefined>
const registry: Registry = (g[globalKey] ??= { jobs: new Map<string, InternalJob>() })

function keyFor(vaultDir: string, model: WhisperModelName): string {
  return `${vaultDir}::${model}`
}

function snapshot(j: InternalJob): ModelDownloadJob {
  return {
    id: j.id,
    model: j.model,
    status: j.status,
    received: j.received,
    totalBytes: j.totalBytes,
    pct: j.pct,
    startedAt: j.startedAt,
    ...(j.finishedAt ? { finishedAt: j.finishedAt } : {}),
    ...(j.error ? { error: j.error } : {}),
  }
}

function prune(now = Date.now()): void {
  for (const [key, j] of registry.jobs) {
    if (j.status !== 'running' && j.finishedAt && now - j.finishedAt > 12_000) registry.jobs.delete(key)
  }
}

async function isInstalled(vaultDir: string, model: WhisperModelName): Promise<boolean> {
  try {
    const st = await fs.stat(mediaModelPath(vaultDir, model))
    return st.size > 0
  } catch {
    return false
  }
}

/**
 * Start (or return the existing) server-side Whisper model download. The HTTP request returns
 * immediately; progress lives in the job registry so closing Settings or reloading the page
 * doesn't stop the download.
 */
export async function startModelDownload(vaultDir: string, model: WhisperModelName): Promise<ModelDownloadJob> {
  prune()
  if (!(WHISPER_MODELS as readonly string[]).includes(model)) {
    throw new MediaError('Unknown Whisper model.', 'invalid_model')
  }
  const key = keyFor(vaultDir, model)
  const existing = registry.jobs.get(key)
  if (existing && existing.status === 'running') return snapshot(existing)
  if (existing && existing.status !== 'running') registry.jobs.delete(key)
  const totalBytes = WHISPER_MODEL_BYTES[model]
  if (await isInstalled(vaultDir, model)) {
    // Already installed: report a completed job so the UI refreshes to the installed state.
    const now = Date.now()
    const done: ModelDownloadJob = {
      id: `done-${model}-${now}`,
      model,
      status: 'done',
      received: totalBytes,
      totalBytes,
      pct: 100,
      startedAt: now,
      finishedAt: now,
    }
    return done
  }
  const controller = new AbortController()
  const job: InternalJob = {
    key,
    vaultDir,
    id: `${model}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`,
    model,
    status: 'running',
    received: 0,
    totalBytes,
    pct: 0,
    startedAt: Date.now(),
    controller,
  }
  registry.jobs.set(key, job)
  void (async () => {
    try {
      await ensureWhisperModel(vaultDir, model, {
        signal: controller.signal,
        onProgress: (received, total) => {
          const cur = registry.jobs.get(key)
          if (!cur || cur.id !== job.id || cur.status !== 'running') return
          cur.received = received
          cur.totalBytes = total && total > 0 ? total : totalBytes
          cur.pct = cur.totalBytes > 0 ? Math.min(100, Math.round((received / cur.totalBytes) * 1000) / 10) : 0
        },
      })
      const cur = registry.jobs.get(key)
      if (cur && cur.id === job.id) {
        if (controller.signal.aborted) {
          cur.status = 'cancelled'
          cur.error = 'Download cancelled.'
        } else {
          cur.status = 'done'
          cur.received = cur.totalBytes
          cur.pct = 100
        }
        cur.finishedAt = Date.now()
      }
    } catch (err) {
      const cur = registry.jobs.get(key)
      if (!cur || cur.id !== job.id) return
      const cancelled = controller.signal.aborted || (err instanceof MediaError && err.code === 'cancelled')
      cur.status = cancelled ? 'cancelled' : 'error'
      cur.error = cancelled ? 'Download cancelled.' : err instanceof Error ? err.message : String(err)
      cur.finishedAt = Date.now()
    }
  })()
  return snapshot(job)
}

/** Request cancellation; the download loop aborts and removes the partial file. */
export function cancelModelDownload(vaultDir: string, model: WhisperModelName): ModelDownloadJob | null {
  prune()
  const key = keyFor(vaultDir, model)
  const job = registry.jobs.get(key)
  if (!job) return null
  if (job.status === 'running') {
    job.controller.abort()
    job.status = 'cancelled'
    job.error = 'Download cancelled.'
    job.finishedAt = Date.now()
  }
  return snapshot(job)
}

export function getModelDownload(vaultDir: string, model: WhisperModelName): ModelDownloadJob | null {
  prune()
  const job = registry.jobs.get(keyFor(vaultDir, model))
  return job ? snapshot(job) : null
}

export function listModelDownloads(vaultDir: string): ModelDownloadJob[] {
  prune()
  return [...registry.jobs.values()].filter((j) => j.vaultDir === vaultDir).map(snapshot)
}

/** Test helper: clear in-memory job registry. */
export function resetModelDownloadsForTests(): void {
  for (const j of registry.jobs.values()) {
    if (j.status === 'running') {
      try {
        j.controller.abort()
      } catch {
        /* ignore */
      }
    }
  }
  registry.jobs.clear()
}
