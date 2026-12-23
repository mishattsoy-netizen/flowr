import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { getVault } from '@/lib/vault/service'
import { transcribeAudioFile } from '@/lib/media/transcribe'
import { MediaError } from '@/lib/media/tools'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/**
 * POST /api/ai/chat/transcribe — voice-message button transcription.
 * Accepts a multipart upload (`audio` file from MediaRecorder) and transcribes it with the
 * configured transcription model (media.whisper_model: local whisper.cpp or `gemini:<model>`).
 * Returns `{ text, method, engine, model }`; errors come back as `{ error }` with a 4xx status.
 */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault()
    if (!svc) return json({ error: 'No vault is open.' }, 400)
    const form = await req.formData().catch(() => null)
    const audio = form?.get('audio')
    if (!audio || typeof audio === 'string') {
      return json({ error: 'No audio was uploaded.' }, 400)
    }
    if (audio.size === 0) return json({ error: 'The recording was empty — nothing to transcribe.' }, 400)
    if (audio.size > 60 * 1024 * 1024) return json({ error: 'The recording is too large to transcribe.' }, 400)

    const config = await svc.repo.getConfig()
    const tmpDir = path.join(svc.vaultDir, '.flowr', 'cache', 'media', 'tmp')
    await fs.mkdir(tmpDir, { recursive: true })
    const mime = (audio.type || '').toLowerCase()
    const ext = mime.includes('wav') ? 'wav' : mime.includes('ogg') ? 'ogg' : mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' : 'webm'
    const filePath = path.join(tmpDir, `voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`)
    await fs.writeFile(filePath, Buffer.from(await audio.arrayBuffer()))
    try {
      const result = await transcribeAudioFile({
        vaultDir: svc.vaultDir,
        filePath,
        name: 'Voice message',
        config: config.media,
      })
      return json({
        text: result.text,
        method: result.method,
        engine: result.engine,
        model: result.model,
        language: result.language ?? null,
      })
    } finally {
      await fs.rm(filePath, { force: true }).catch(() => {})
    }
  } catch (err) {
    if (err instanceof MediaError) return json({ error: err.message, code: err.code }, 422)
    const message = err instanceof Error ? err.message : 'Transcription failed.'
    return json({ error: message }, 500)
  }
}
