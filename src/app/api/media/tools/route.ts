import { getVault } from '@/lib/vault/service'
import {
  MediaError,
  detectMediaTools,
  ensureFfmpeg,
  ensureWhisperBinary,
  ensureWhisperModel,
  ensureYtDlp,
  mediaModelPath,
  mediaStorageUsage,
  WHISPER_MODELS,
  type WhisperModelName,
} from '@/lib/media/tools'
import { WHISPER_MODEL_BYTES } from '@/lib/media/modelSizes'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import type { FlowrConfig } from '@/lib/vault/schemas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

function isWhisperModelName(v: unknown): v is WhisperModelName {
  return typeof v === 'string' && (WHISPER_MODELS as readonly string[]).includes(v)
}

function machineRecommendation() {
  const memGB = Math.max(1, Math.round(os.totalmem() / (1024 * 1024 * 1024)))
  const cores = os.cpus().length || 1
  const model: WhisperModelName =
    memGB >= 64 ? 'large-v3-turbo' : memGB >= 32 ? 'medium' : memGB >= 16 ? 'small' : memGB >= 8 ? 'base' : 'tiny'
  return {
    model,
    memoryGB: memGB,
    cores,
    reason: `${memGB} GB RAM · ${cores} CPU threads (conservative CPU-friendly pick; larger models work if you have time and memory).`,
  }
}

async function buildStatus(vaultDir: string, cfg: Pick<FlowrConfig, 'media'>) {
  const report = await detectMediaTools(vaultDir)
  const model = (cfg.media?.whisper_model ?? 'base') as WhisperModelName
  const modelPath = mediaModelPath(vaultDir, model)
  let modelBytes = 0
  try {
    modelBytes = (await fs.stat(modelPath)).size
  } catch {
    /* missing */
  }
  const modelDir = path.join(vaultDir, '.flowr', 'cache', 'media', 'models')
  const downloaded: Record<string, number> = {}
  for (const name of WHISPER_MODELS) {
    try {
      downloaded[name] = (await fs.stat(path.join(modelDir, `ggml-${name}.bin`))).size
    } catch {
      downloaded[name] = 0
    }
  }
  const storage = await mediaStorageUsage(vaultDir)
  return {
    tools: report,
    whisperModel: { name: model, ready: modelBytes > 0, bytes: modelBytes },
    whisperModels: WHISPER_MODELS.map((name) => ({
      name,
      bytes: WHISPER_MODEL_BYTES[name],
      downloadedBytes: downloaded[name],
      downloaded: downloaded[name] > 0,
    })),
    storage,
    recommendation: machineRecommendation(),
    config: cfg.media,
  }
}

/** GET /api/media/tools — tool detection + Whisper model readiness for the current vault. */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return json({ error: 'No vault is open.' }, 400)
  const cfg = await svc.repo.getConfig()
  return json(await buildStatus(svc.vaultDir, cfg))
}

/** POST /api/media/tools — prepare tools, or stream a single Whisper model download (SSE). */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    let body: { kind?: string; model?: string } = {}
    try {
      body = (await req.json()) as { kind?: string; model?: string }
    } catch {
      body = {}
    }
    const kind = body.kind || 'prepare'
    const cfg = await svc.repo.getConfig()
    const vaultDir = svc.vaultDir

    if (kind === 'download-model') {
      const wanted = body.model || cfg.media?.whisper_model || 'base'
      if (!isWhisperModelName(wanted)) return json({ error: 'Unknown Whisper model.' }, 400)
      const modelName = wanted
      const expected = WHISPER_MODEL_BYTES[modelName]
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (obj: unknown) => {
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
            } catch {
              /* client disconnected */
            }
          }
          try {
            if (req.signal.aborted) throw new MediaError('Cancelled.', 'cancelled')
            send({ type: 'start', model: modelName, totalBytes: expected })
            let lastAt = 0
            let lastPct = -1
            await ensureWhisperModel(vaultDir, modelName, {
              signal: req.signal,
              onProgress: (received, total) => {
                const tot = total ?? expected
                const pct = tot > 0 ? Math.min(100, (received / tot) * 100) : 0
                const now = Date.now()
                if (now - lastAt >= 120 || Math.floor(pct) !== lastPct || received >= tot) {
                  lastAt = now
                  lastPct = Math.floor(pct)
                  send({ type: 'progress', model: modelName, received, totalBytes: tot, pct: Math.round(pct * 10) / 10 })
                }
              },
            })
            send({ type: 'done', model: modelName, status: await buildStatus(vaultDir, cfg) })
          } catch (err) {
            send({
              type: 'error',
              error: err instanceof MediaError ? err.message : err instanceof Error ? err.message : String(err),
              code: err instanceof MediaError ? err.code : 'download_failed',
            })
          } finally {
            try {
              controller.close()
            } catch {
              /* already closed */
            }
          }
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      })
    }

    const modelName = (body.model || cfg.media?.whisper_model || 'base') as WhisperModelName
    const done: string[] = []
    if (kind === 'yt-dlp' || kind === 'prepare') {
      await ensureYtDlp(vaultDir)
      done.push('yt-dlp')
    }
    if (kind === 'whisper' || kind === 'prepare') {
      await ensureWhisperBinary(vaultDir)
      done.push('whisper.cpp')
    }
    if (kind === 'model') {
      await ensureWhisperModel(vaultDir, modelName)
      done.push(`model ${modelName}`)
    }
    if (kind === 'ffmpeg' || kind === 'prepare') {
      await ensureFfmpeg(vaultDir)
      done.push('ffmpeg')
    }
    return json({ ok: true, done, ...(await buildStatus(vaultDir, cfg)) })
  } catch (err) {
    if (err instanceof MediaError) return json({ error: err.message, code: err.code }, 400)
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}

/** DELETE /api/media/tools?model=small — remove an installed Whisper model file (never the last one). */
export async function DELETE(req: Request): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    const wanted = new URL(req.url).searchParams.get('model') || ''
    if (!isWhisperModelName(wanted)) return json({ error: 'Unknown Whisper model.' }, 400)
    const modelDir = path.join(svc.vaultDir, '.flowr', 'cache', 'media', 'models')
    const installed: WhisperModelName[] = []
    for (const name of WHISPER_MODELS) {
      try {
        await fs.access(path.join(modelDir, `ggml-${name}.bin`))
        installed.push(name)
      } catch {
        /* not installed */
      }
    }
    if (!installed.includes(wanted)) return json({ error: `${wanted} is not installed.` }, 404)
    if (installed.length <= 1) {
      return json({ error: 'Keep at least one installed Whisper model — the only installed model can’t be removed.' }, 400)
    }
    await fs.rm(path.join(modelDir, `ggml-${wanted}.bin`), { force: true })
    await fs.rm(path.join(modelDir, `ggml-${wanted}.bin.part`), { force: true }).catch(() => {})
    const cfg = await svc.repo.getConfig()
    return json({ ok: true, removed: wanted, ...(await buildStatus(svc.vaultDir, cfg)) })
  } catch (err) {
    if (err instanceof MediaError) return json({ error: err.message, code: err.code }, 400)
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}
