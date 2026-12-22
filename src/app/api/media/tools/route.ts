import { getVault } from '@/lib/vault/service'
import { MediaError, detectMediaTools, ensureFfmpeg, ensureWhisperBinary, ensureWhisperModel, ensureYtDlp, mediaModelPath, mediaStorageUsage, WHISPER_MODELS, type WhisperModelName } from '@/lib/media/tools'
import { WHISPER_MODEL_BYTES } from '@/lib/media/modelSizes'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

/** GET /api/media/tools — tool detection + Whisper model readiness for the current vault. */
export async function GET(): Promise<Response> {
  const svc = await getVault()
  if (!svc) return json({ error: 'No vault is open.' }, 400)
  const cfg = await svc.repo.getConfig()
  const report = await detectMediaTools(svc.vaultDir)
  const model = (cfg.media?.whisper_model ?? 'base') as WhisperModelName
  const modelPath = mediaModelPath(svc.vaultDir, model)
  let modelBytes = 0
  try {
    modelBytes = (await fs.stat(modelPath)).size
  } catch {
    /* missing */
  }
  const modelDir = path.join(svc.vaultDir, '.flowr', 'cache', 'media', 'models')
  const downloaded: Record<string, number> = {}
  for (const name of WHISPER_MODELS) {
    try {
      downloaded[name] = (await fs.stat(path.join(modelDir, `ggml-${name}.bin`))).size
    } catch {
      downloaded[name] = 0
    }
  }
  const storage = await mediaStorageUsage(svc.vaultDir)
  return json({
    tools: report,
    whisperModel: { name: model, ready: modelBytes > 0, bytes: modelBytes },
    whisperModels: WHISPER_MODELS.map((name) => ({
      name,
      bytes: WHISPER_MODEL_BYTES[name],
      downloadedBytes: downloaded[name],
      downloaded: downloaded[name] > 0,
    })),
    storage,
    config: cfg.media,
  })
}

/** POST /api/media/tools — download missing free tools/model into the vault (explicit user action). */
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
    const modelName = (body.model || cfg.media?.whisper_model || 'base') as WhisperModelName
    const done: string[] = []
    if (kind === 'yt-dlp' || kind === 'prepare') {
      await ensureYtDlp(svc.vaultDir)
      done.push('yt-dlp')
    }
    if (kind === 'whisper' || kind === 'prepare') {
      await ensureWhisperBinary(svc.vaultDir)
      done.push('whisper.cpp')
    }
    if (kind === 'model' || kind === 'prepare') {
      await ensureWhisperModel(svc.vaultDir, modelName)
      done.push(`model ${modelName}`)
    }
    if (kind === 'ffmpeg' || kind === 'prepare') {
      await ensureFfmpeg(svc.vaultDir)
      done.push('ffmpeg')
    }
    const report = await detectMediaTools(svc.vaultDir)
    return json({ ok: true, done, tools: report })
  } catch (err) {
    if (err instanceof MediaError) return json({ error: err.message, code: err.code }, 400)
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
}
