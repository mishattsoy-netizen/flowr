import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { AttachmentMeta } from '@/lib/attachments/types'
import { isLiveTranscriptionModel } from './liveCapability'
import { readEnv } from '@/lib/vault/env'
import {
  MediaError,
  type MediaToolInfo,
  type RunResult,
  WHISPER_MODELS,
  type WhisperModelName,
  detectMediaTools,
  ensureFfmpeg,
  ensureWhisperBinary,
  ensureWhisperModel,
  ensureYtDlp,
  mediaCacheDir,
  mediaModelPath,
  runMediaCommand,
} from './tools'

export type MediaProvider = 'youtube' | 'x' | 'instagram' | 'tiktok' | 'direct' | 'web'

export interface MediaConfig {
  whisper_model: string
  language?: string
  max_duration_min?: number
  cookies_file?: string
}

export interface TranscriptSegment {
  startSec: number
  endSec: number
  text: string
}

export interface TranscriptSource {
  provider: MediaProvider
  title?: string
  url?: string
  uploader?: string
  durationSec?: number
  language?: string
  attachmentId?: string
  attachmentName?: string
}

export interface TranscriptResult {
  version: 1
  source: TranscriptSource
  method: 'captions' | 'whisper' | 'cloud'
  engine: 'youtube-captions' | 'whisper.cpp' | 'gemini'
  model?: string
  language?: string
  text: string
  segments: TranscriptSegment[]
  notice?: string
  cachedAt?: number
}

export interface TranscribeDeps {
  signal?: AbortSignal
  onStatus?: (label: string, progress?: boolean) => void
  /** Tests inject a fake command runner / tool resolver; production uses real binaries. */
  run?: (bin: string, args: string[], opts?: { timeoutMs?: number; signal?: AbortSignal; cwd?: string }) => Promise<RunResult>
  detectTools?: () => Promise<{ ytDlp: MediaToolInfo; ffmpeg: MediaToolInfo; ffprobe: MediaToolInfo; whisper: MediaToolInfo }>
  ensureYtDlp?: () => Promise<string>
  ensureFfmpeg?: () => Promise<{ ffmpeg: string; ffprobe: string }>
  ensureWhisper?: () => Promise<string>
  ensureModel?: (model: WhisperModelName) => Promise<string>
}

const CAPTION_DOWNLOAD_TIMEOUT = 90_000
const AUDIO_DOWNLOAD_TIMEOUT = 600_000
const META_TIMEOUT = 60_000

export function detectProvider(rawUrl: string): MediaProvider {
  let u: URL
  try {
    u = new URL(rawUrl)
  } catch {
    return 'web'
  }
  const host = u.hostname.replace(/^www\./, '').toLowerCase()
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'youtube'
  if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com') || host.endsWith('.x.com')) return 'x'
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'instagram'
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok'
  if (/\.(mp3|wav|m4a|ogg|flac|mp4|webm|mov)(\?|$)/i.test(u.pathname)) return 'direct'
  return 'web'
}

function normalizeLang(lang: string | undefined): string {
  return (lang || '').trim().toLowerCase().replace('_', '-')
}

function baseLang(lang: string): string {
  return normalizeLang(lang).split('-')[0] || ''
}

/** Pick an original-language caption track (manual preferred over auto); never a translated track. */
export function pickCaptionTrack(
  meta: { language?: string; original_language?: string; subtitles?: Record<string, unknown>; automatic_captions?: Record<string, unknown> },
  requestedLanguage?: string,
): { lang: string; auto: boolean; manual: boolean } | null {
  const orig = normalizeLang(meta.language || meta.original_language)
  const req = normalizeLang(requestedLanguage && requestedLanguage !== 'auto' ? requestedLanguage : '')
  const manualKeys = Object.keys(meta.subtitles || {})
  const autoKeys = Object.keys(meta.automatic_captions || {})
  const findKey = (keys: string[], target: string): string | undefined => {
    const t = normalizeLang(target)
    if (!t) return undefined
    return (
      keys.find((k) => normalizeLang(k) === t) ??
      keys.find((k) => baseLang(k) === baseLang(t) && baseLang(t) !== '') ??
      undefined
    )
  }
  if (orig) {
    const manual = findKey(manualKeys, orig)
    if (manual) return { lang: manual, auto: false, manual: true }
    const auto = findKey(autoKeys, orig)
    if (auto) return { lang: auto, auto: true, manual: false }
    // If the user explicitly asked for another language AND it has a manual track, allow it;
    // never use an auto-translated track as if it were the original speech.
    if (req && baseLang(req) !== baseLang(orig)) {
      const m = findKey(manualKeys, req)
      if (m) return { lang: m, auto: false, manual: true }
    }
    return null
  }
  // No original language metadata: prefer an explicit request, else manual en/first, else auto en/first.
  if (req) {
    const manual = findKey(manualKeys, req)
    if (manual) return { lang: manual, auto: false, manual: true }
    const auto = findKey(autoKeys, req)
    if (auto) return { lang: auto, auto: true, manual: false }
  }
  const manualEn = findKey(manualKeys, 'en')
  if (manualEn) return { lang: manualEn, auto: false, manual: true }
  if (manualKeys.length) return { lang: manualKeys[0], auto: false, manual: true }
  const autoEn = findKey(autoKeys, 'en')
  if (autoEn) return { lang: autoEn, auto: true, manual: false }
  if (autoKeys.length) return { lang: autoKeys[0], auto: true, manual: false }
  return null
}

function parseTimestamp(raw: string): number {
  const s = raw.trim().replace(',', '.')
  const parts = s.split(':').map(Number)
  if (parts.some((n) => Number.isNaN(n))) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] || 0
}

export function formatTimestamp(sec: number): string {
  const total = Math.max(0, Math.round(sec))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

function cleanCaptionText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Parse a WebVTT caption file into segments, removing rolling duplicate cues and headers. */
export function parseVtt(vtt: string): TranscriptSegment[] {
  const lines = vtt.replace(/\r\n?/g, '\n').split('\n')
  const segments: TranscriptSegment[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const m = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{3})/.exec(line)
    if (!m) {
      i += 1
      continue
    }
    const startSec = parseTimestamp(m[1])
    const endSec = parseTimestamp(m[2])
    const textLines: string[] = []
    i += 1
    while (i < lines.length && lines[i].trim() !== '') {
      if (/^\s*(NOTE|STYLE|REGION)\b/.test(lines[i])) break
      if (/^\s*\d+\s*$/.test(lines[i]) && i + 1 < lines.length && lines[i + 1].includes('-->')) break
      textLines.push(cleanCaptionText(lines[i]))
      i += 1
    }
    const text = textLines.filter(Boolean).join(' ').trim()
    if (!text) continue
    const prev = segments[segments.length - 1]
    if (prev && text === prev.text) continue
    // YouTube auto-captions sometimes emit an overlapping grown line ("A", "A B"); keep the fuller one.
    if (prev && text.startsWith(prev.text) && startSec <= prev.endSec + 0.5) {
      prev.text = text
      prev.endSec = Math.max(prev.endSec, endSec)
      continue
    }
    if (prev && prev.text.startsWith(text) && startSec <= prev.endSec + 0.5) {
      prev.endSec = Math.max(prev.endSec, endSec)
      continue
    }
    segments.push({ startSec, endSec, text })
  }
  return segments
}

/** Parse whisper.cpp `-oj` JSON (supports both transcription[] and segments[] shapes). */
export function parseWhisperJson(raw: string): { segments: TranscriptSegment[]; language?: string; text: string } {
  let j: Record<string, unknown>
  try {
    j = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return { segments: [], text: '', }
  }
  const langRaw = (j.result as { language?: string } | undefined)?.language
  const arr = (Array.isArray(j.transcription) ? j.transcription : Array.isArray(j.segments) ? j.segments : []) as Array<Record<string, unknown>>
  const segments: TranscriptSegment[] = []
  for (const item of arr) {
    const text = cleanCaptionText(typeof item.text === 'string' ? item.text : '')
    if (!text) continue
    let startSec = 0
    let endSec = 0
    const offsets = item.offsets as { from?: number; to?: number } | undefined
    const timestamps = item.timestamps as { from?: string; to?: string } | undefined
    if (offsets && typeof offsets.from === 'number') startSec = offsets.from / 1000
    else if (timestamps?.from) startSec = parseTimestamp(timestamps.from)
    if (offsets && typeof offsets.to === 'number') endSec = offsets.to / 1000
    else if (timestamps?.to) endSec = parseTimestamp(timestamps.to)
    segments.push({ startSec, endSec, text })
  }
  const text = segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim()
  return { segments, text, ...(typeof langRaw === 'string' && langRaw ? { language: langRaw } : {}) }
}

export function parseWhisperText(raw: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  for (const line of raw.replace(/\r?\n/g, '\n').split('\n')) {
    const m = /^\[(\d{2}:\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[.,]\d{3})\]\s*(.*)$/.exec(line.trim())
    if (m) {
      if (m[3].trim()) segments.push({ startSec: parseTimestamp(m[1]), endSec: parseTimestamp(m[2]), text: cleanCaptionText(m[3]) })
      continue
    }
    // Plain whisper.cpp -otxt output: continuation/plain lines belong to the previous segment.
    const extra = cleanCaptionText(line)
    if (!extra) continue
    if (segments.length) segments[segments.length - 1].text = `${segments[segments.length - 1].text} ${extra}`.trim()
    else segments.push({ startSec: 0, endSec: 0, text: extra })
  }
  return segments
}

export function transcriptText(segments: TranscriptSegment[], opts: { timestamps?: boolean } = {}): string {
  const withTs = opts.timestamps !== false
  const lines: string[] = []
  let lastText = ''
  for (const seg of segments) {
    if (!seg.text || seg.text === lastText) continue
    lastText = seg.text
    lines.push(withTs ? `[${formatTimestamp(seg.startSec)}] ${seg.text}` : seg.text)
  }
  return lines.join('\n')
}

export function transcriptCacheKey(sourceKey: string, opts: { language?: string }): string {
  const lang = normalizeLang(opts.language || 'auto')
  return createHash('sha256').update(`${sourceKey}|${lang}`).digest('hex').slice(0, 24)
}

export function transcriptCachePath(vaultDir: string, key: string): string {
  return path.join(mediaCacheDir(vaultDir), 'transcripts', `${key}.json`)
}

async function readCached(cachePath: string, model: string): Promise<TranscriptResult | null> {
  try {
    const raw = await fs.readFile(cachePath, 'utf8')
    const j = JSON.parse(raw) as TranscriptResult
    if (!j || j.version !== 1 || !j.segments) return null
    if ((j.method === 'whisper' || j.method === 'cloud') && j.model && j.model !== model) return null
    return { ...j, cachedAt: j.cachedAt ?? Date.now() }
  } catch {
    return null
  }
}

async function writeCached(cachePath: string, result: TranscriptResult): Promise<void> {
  await fs.mkdir(path.dirname(cachePath), { recursive: true })
  await fs.writeFile(cachePath, JSON.stringify({ ...result, cachedAt: Date.now() }), 'utf8')
}

function classifyYtDlpError(stderr: string, url: string): MediaError {
  const s = stderr.toLowerCase()
  const provider = detectProvider(url)
  if (/sign in|login required|private video|members-only|age-restricted|confirm your age|cookies/.test(s)) {
    return new MediaError('This link is private, age-restricted, or requires a login — Flowr won’t bypass that. Use a public link or upload the file instead.', 'login_required')
  }
  if (/rate.?limit|too many requests|http error 429|not a bot/.test(s)) {
    return new MediaError(`${provider === 'youtube' ? 'YouTube' : 'The site'} is rate-limiting requests right now. Wait a bit and try again, or upload the file directly.`, 'rate_limit')
  }
  if (/unsupported url|is not a valid url|no video/i.test(s)) {
    return new MediaError('That link isn’t supported or doesn’t point to a video/audio post.', 'unsupported_url')
  }
  if (/video unavailable|has been removed|not available in your country|geo.?restricted/.test(s)) {
    return new MediaError('The video is unavailable or region-restricted from here.', 'unavailable')
  }
  if (/timed out|timeout/.test(s)) return new MediaError('The site took too long to respond.', 'timeout')
  const tail = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || 'unknown error'
  return new MediaError(`Couldn’t access the link: ${tail.slice(0, 220)}`, 'access_failed')
}

function isCancelled(signal: AbortSignal | undefined, res?: RunResult): boolean {
  return !!signal?.aborted || !!res?.aborted
}

function throwIfCancelled(signal: AbortSignal | undefined, res?: RunResult): void {
  if (isCancelled(signal, res)) throw new MediaError('Cancelled.', 'cancelled')
}

async function findDownloaded(dir: string, prefix: string, exts: string[]): Promise<string | null> {
  const entries = await fs.readdir(dir).catch(() => [] as string[])
  const matches = entries
    .filter((n) => n.startsWith(prefix) && !n.endsWith('.part') && exts.some((e) => n.toLowerCase().endsWith(e)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  return matches.length ? path.join(dir, matches[matches.length - 1]) : null
}

async function probeDuration(ffprobe: string, file: string, run: NonNullable<TranscribeDeps['run']>, signal?: AbortSignal): Promise<number | undefined> {
  if (!ffprobe) return undefined
  try {
    const res = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { timeoutMs: 15_000, signal })
    const n = Number(res.stdout.trim())
    return Number.isFinite(n) && n > 0 ? n : undefined
  } catch {
    return undefined
  }
}

function maxDurationSec(config: MediaConfig): number {
  const min = config.max_duration_min && config.max_duration_min > 0 ? config.max_duration_min : 120
  return Math.min(360, Math.max(1, min)) * 60
}

function applyDurationGuard(durationSec: number | undefined, config: MediaConfig): void {
  const max = maxDurationSec(config)
  if (durationSec && durationSec > max) {
    throw new MediaError(
      `Media is ${Math.round(durationSec / 60)} minutes long; the limit is ${Math.round(max / 60)} minutes. Raise it in Settings → Models → Media transcription if you really need it.`,
      'too_long',
    )
  }
}

async function ffmpegToWav(ffmpeg: string, input: string, wav: string, run: NonNullable<TranscribeDeps['run']>, signal?: AbortSignal): Promise<void> {
  const res = await run(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav],
    { timeoutMs: 300_000, signal },
  )
  throwIfCancelled(signal, res)
  if (res.code !== 0 || !(await fs.stat(wav).catch(() => null))) {
    throw new MediaError(`Couldn’t convert the audio for transcription: ${(res.stderr || 'ffmpeg failed').trim().slice(0, 240)}`, 'audio_convert_failed')
  }
}

export type TranscriptionModelSpec =
  | { kind: 'local'; model: WhisperModelName }
  | { kind: 'cloud'; provider: 'gemini'; model: string }

/** Parse `media.whisper_model` into a local Whisper model or a cloud transcription model. */
export function parseTranscriptionModel(raw: unknown): TranscriptionModelSpec {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if ((WHISPER_MODELS as readonly string[]).includes(name)) return { kind: 'local', model: name as WhisperModelName }
  if (/^gemini:/i.test(name)) {
    const model = name.slice(name.indexOf(':') + 1).trim()
    if (model) return { kind: 'cloud', provider: 'gemini', model }
  }
  return { kind: 'local', model: 'base' }
}

function parseGeminiTranscript(raw: string): TranscriptSegment[] {
  const text = raw.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/i, '').trim()
  if (!text) return []
  const segs: TranscriptSegment[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\[?((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{3})?)\]?\s*[-–—:]?\s+(.*)$/.exec(line.trim())
    if (m && m[2].trim()) {
      const start = parseTimestamp(m[1])
      const prev = segs[segs.length - 1]
      if (prev) prev.endSec = Math.max(prev.endSec, start)
      segs.push({ startSec: start, endSec: start, text: cleanCaptionText(m[2]) })
    } else if (line.trim()) {
      const clean = cleanCaptionText(line)
      if (!clean) continue
      const prev = segs[segs.length - 1]
      if (prev && !/^\[?\d/.test(line.trim())) prev.text = `${prev.text} ${clean}`.trim()
      else segs.push({ startSec: 0, endSec: 0, text: clean })
    }
  }
  if (!segs.length) segs.push({ startSec: 0, endSec: 0, text: cleanCaptionText(text) })
  return segs
}

/** Cloud transcription through a Gemini voice/transcribe model (generateContent + inline audio). */
async function transcribeWithGemini(opts: {
  vaultDir: string
  wav: string
  model: string
  language?: string
  signal?: AbortSignal
  onStatus?: TranscribeDeps['onStatus']
}): Promise<{ segments: TranscriptSegment[]; text: string; language?: string }> {
  const env = readEnv(opts.vaultDir)
  const key = env.GEMINI_API_KEY?.trim()
  if (!key) {
    throw new MediaError('GEMINI_API_KEY is not set — add it in Settings → Providers or pick an installed local Whisper model.', 'missing_api_key')
  }
  opts.onStatus?.(`Transcribing with ${opts.model} (Gemini API)…`, true)
  const bytes = await fs.readFile(opts.wav)
  const prompt =
    'Transcribe the speech in this audio verbatim. Output only the transcript, preserving paragraphs. ' +
    'Prefix each paragraph with [MM:SS] timestamps when possible. Do not summarize or translate.' +
    (opts.language && opts.language !== 'auto' ? ` Spoken language: ${opts.language}.` : '')
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          { inlineData: { mimeType: 'audio/wav', data: bytes.toString('base64') } },
        ],
      },
    ],
  }
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  if (opts.signal) {
    if (opts.signal.aborted) throw new MediaError('Cancelled.', 'cancelled')
    opts.signal.addEventListener('abort', onAbort, { once: true })
  }
  const timer = setTimeout(() => ctrl.abort(), 300_000)
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(opts.model)}:generateContent?key=${encodeURIComponent(key)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    const raw = await res.text()
    let j: Record<string, unknown> = {}
    try {
      j = JSON.parse(raw) as Record<string, unknown>
    } catch {
      j = {}
    }
    if (!res.ok) {
      const msg = (j.error as { message?: string } | undefined)?.message || `HTTP ${res.status}`
      if (res.status === 401 || res.status === 403) throw new MediaError('Gemini rejected the API key — check it in Settings → Providers.', 'auth_error')
      if (res.status === 429) throw new MediaError('Gemini is rate-limiting transcription right now. Wait a bit or use a local Whisper model.', 'rate_limit')
      throw new MediaError(`Gemini transcription failed: ${String(msg).slice(0, 220)}`, 'cloud_transcribe_failed')
    }
    const cands = (j.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined) ?? []
    const text = cands
      .flatMap((c) => c.content?.parts ?? [])
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('\n')
      .trim()
    const segments = parseGeminiTranscript(text)
    if (!segments.length) throw new MediaError('Gemini returned no transcription text.', 'empty_transcript')
    return { segments, text: segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim() }
  } catch (err) {
    if (err instanceof MediaError) throw err
    if (opts.signal?.aborted) throw new MediaError('Cancelled.', 'cancelled')
    if (ctrl.signal.aborted) throw new MediaError('Cloud transcription timed out.', 'timeout')
    throw new MediaError(`Cloud transcription failed: ${err instanceof Error ? err.message : String(err)}`, 'cloud_transcribe_failed')
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

async function transcribeWithWhisper(opts: {
  vaultDir: string
  wav: string
  config: MediaConfig
  language?: string
  durationSec?: number
  signal?: AbortSignal
  onStatus?: TranscribeDeps['onStatus']
  run: NonNullable<TranscribeDeps['run']>
  ensureWhisper: () => Promise<string>
  ensureModel: (model: WhisperModelName) => Promise<string>
}): Promise<{ segments: TranscriptSegment[]; language?: string; model: WhisperModelName; text: string }> {
  const spec = parseTranscriptionModel(opts.config.whisper_model)
  const model: WhisperModelName = spec.kind === 'local' ? spec.model : 'base'
  opts.onStatus?.(`Preparing local transcription (whisper.cpp ${model})…`, false)
  const [bin, modelPath] = await Promise.all([opts.ensureWhisper(), opts.ensureModel(model)])
  const outDir = path.join(mediaCacheDir(opts.vaultDir), 'tmp')
  await fs.mkdir(outDir, { recursive: true })
  const base = path.join(outDir, `whisper-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`)
  const lang = (opts.language || opts.config.language || '').trim()
  const threads = Math.max(2, Math.min(8, os.cpus().length || 4))
  const args = ['-m', modelPath, '-f', opts.wav, '-oj', '-otxt', '-of', base, '-t', String(threads), '-l', lang && lang !== 'auto' ? lang : 'auto']
  opts.onStatus?.('Transcribing audio locally (whisper.cpp)…', true)
  const timeoutMs = Math.max(600_000, Math.min(3_600_000, (opts.durationSec || 0) * 1500 + 600_000))
  const res = await opts.run(bin, args, { timeoutMs, signal: opts.signal })
  throwIfCancelled(opts.signal, res)
  if (res.timedOut) throw new MediaError('Local transcription timed out. Try a shorter clip or a smaller Whisper model.', 'timeout')
  if (res.code !== 0) {
    const err = (res.stderr || res.stdout || '').trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 240)
    throw new MediaError(`whisper.cpp failed: ${err || `exit code ${res.code}`}`, 'whisper_failed')
  }
  let parsed: { segments: TranscriptSegment[]; language?: string; text: string } | null = null
  try {
    const raw = await fs.readFile(`${base}.json`, 'utf8')
    const j = parseWhisperJson(raw)
    if (j.segments.length) parsed = j
  } catch {
    /* try txt / stdout */
  }
  if (!parsed) {
    try {
      const raw = await fs.readFile(`${base}.txt`, 'utf8')
      const seg = parseWhisperText(raw)
      if (seg.length) parsed = { segments: seg, text: seg.map((s) => s.text).join(' ').trim() }
    } catch {
      /* try stdout */
    }
  }
  if (!parsed) {
    // Only stdout can carry a transcript — stderr is whisper.cpp diagnostics and must never be parsed as speech.
    const seg = parseWhisperText(res.stdout || '')
    if (seg.length) parsed = { segments: seg, text: seg.map((s) => s.text).join(' ').trim() }
  }
  await fs.rm(`${base}.json`, { force: true }).catch(() => {})
  await fs.rm(`${base}.txt`, { force: true }).catch(() => {})
  if (!parsed || !parsed.segments.length) throw new MediaError('Local transcription returned no speech.', 'empty_transcript')
  return { ...parsed, model }
}

export interface TranscribeUrlOptions {
  vaultDir: string
  url: string
  config: MediaConfig
  language?: string
  force?: boolean
  deps?: TranscribeDeps
}

export async function transcribeUrl(opts: TranscribeUrlOptions): Promise<TranscriptResult> {
  const { vaultDir, url, config } = opts
  const deps = opts.deps ?? {}
  const signal = deps.signal
  const onStatus = deps.onStatus
  const run = deps.run ?? runMediaCommand
  const language = (opts.language || config.language || '').trim()
  const provider = detectProvider(url)
  const cacheKey = transcriptCacheKey(`url:${url}`, { language })
  const cachePath = transcriptCachePath(vaultDir, cacheKey)
  if (!opts.force) {
    const hit = await readCached(cachePath, config.whisper_model || 'base')
    if (hit) return hit
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
    if (!/^https?:$/.test(parsedUrl.protocol)) throw new Error('bad protocol')
  } catch {
    throw new MediaError('Provide a valid http(s) URL, or attach an audio/video file instead.', 'invalid_url')
  }

  onStatus?.('Fetching captions…', false)
  const ensureYtdlp = deps.ensureYtDlp ?? (() => ensureYtDlp(vaultDir, signal))
  const ytDlpBin = await ensureYtdlp()
  const metaArgs = ['-J', '--skip-download', '--no-playlist', '--no-warnings', '--socket-timeout', '20']
  if (config.cookies_file) {
    const cookies = config.cookies_file.trim()
    if (cookies) metaArgs.push('--cookies', cookies)
  }
  metaArgs.push(url)
  const metaRes = await run(ytDlpBin, metaArgs, { timeoutMs: META_TIMEOUT, signal })
  throwIfCancelled(signal, metaRes)
  if (metaRes.timedOut) throw new MediaError('The site took too long to respond.', 'timeout')
  if (metaRes.code !== 0) throw classifyYtDlpError(metaRes.stderr || metaRes.stdout, url)
  let meta: Record<string, unknown>
  try {
    meta = JSON.parse(metaRes.stdout) as Record<string, unknown>
  } catch {
    throw new MediaError('Couldn’t read the site’s metadata response.', 'metadata_failed')
  }
  if (meta._type === 'playlist' || Array.isArray(meta.entries)) {
    throw new MediaError('Playlists aren’t supported — transcribe one video link at a time.', 'playlist')
  }
  const durationRaw = Number(meta.duration)
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : undefined
  applyDurationGuard(durationSec, config)
  const source: TranscriptSource = {
    provider,
    ...(typeof meta.title === 'string' && meta.title ? { title: meta.title } : {}),
    url,
    ...(typeof meta.uploader === 'string' && meta.uploader ? { uploader: meta.uploader } : typeof meta.channel === 'string' && meta.channel ? { uploader: meta.channel } : {}),
    ...(durationSec ? { durationSec } : {}),
    ...(typeof meta.language === 'string' && meta.language ? { language: meta.language } : {}),
  }

  const tmpDir = path.join(mediaCacheDir(vaultDir), 'tmp', `run-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`)
  await fs.mkdir(tmpDir, { recursive: true })
  try {
    const track = pickCaptionTrack(
      {
        ...(typeof meta.language === 'string' ? { language: meta.language } : {}),
        ...(typeof meta.original_language === 'string' ? { original_language: meta.original_language } : {}),
        ...(meta.subtitles && typeof meta.subtitles === 'object' ? { subtitles: meta.subtitles as Record<string, unknown> } : {}),
        ...(meta.automatic_captions && typeof meta.automatic_captions === 'object' ? { automatic_captions: meta.automatic_captions as Record<string, unknown> } : {}),
      },
      language,
    )
    let captionFailure: string | null = null
    if (track) {
      onStatus?.('Fetching captions…', true)
      const capArgs = [
        '--skip-download',
        '--no-playlist',
        '--no-warnings',
        track.auto ? '--write-auto-subs' : '--write-subs',
        '--sub-langs',
        track.lang,
        '--sub-format',
        'vtt',
        '--output',
        path.join(tmpDir, 'cap.%(ext)s'),
        '--socket-timeout',
        '20',
      ]
      if (config.cookies_file) capArgs.push('--cookies', config.cookies_file.trim())
      capArgs.push(url)
      const capRes = await run(ytDlpBin, capArgs, { timeoutMs: CAPTION_DOWNLOAD_TIMEOUT, signal })
      throwIfCancelled(signal, capRes)
      const capFile = await findDownloaded(tmpDir, 'cap', ['.vtt', '.srt'])
      if (capRes.code === 0 && capFile) {
        const raw = await fs.readFile(capFile, 'utf8')
        const segments = parseVtt(raw)
        if (segments.length) {
          const result: TranscriptResult = {
            version: 1,
            source: { ...source, language: track.lang },
            method: 'captions',
            engine: 'youtube-captions',
            language: track.lang,
            text: segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim(),
            segments,
            notice: track.auto ? 'Transcript from YouTube auto-captions (original language track).' : 'Transcript from captions.',
          }
          await writeCached(cachePath, result)
          return result
        }
        captionFailure = 'Caption file had no readable cues; falling back to local transcription.'
      } else {
        const errText = capRes.stderr || capRes.stdout
        if (/rate.?limit|too many requests|http error 429/i.test(errText)) throw classifyYtDlpError(errText, url)
        captionFailure = 'Captions couldn’t be downloaded; falling back to local transcription.'
      }
    } else {
      captionFailure = 'No original-language captions found; falling back to local transcription.'
    }

    // ----- Local Whisper fallback -----
    const ensureFf = deps.ensureFfmpeg ?? (() => ensureFfmpeg(vaultDir, signal))
    const { ffmpeg, ffprobe } = await ensureFf()
    onStatus?.('Downloading audio…', true)
    const audioArgs = ['-f', 'bestaudio/best', '--no-playlist', '--no-warnings', '--max-filesize', '200M', '--socket-timeout', '20', '--output', path.join(tmpDir, 'audio.%(ext)s')]
    if (config.cookies_file) audioArgs.push('--cookies', config.cookies_file.trim())
    audioArgs.push(url)
    const dlRes = await run(ytDlpBin, audioArgs, { timeoutMs: AUDIO_DOWNLOAD_TIMEOUT, signal })
    throwIfCancelled(signal, dlRes)
    if (dlRes.timedOut) throw new MediaError('Audio download timed out.', 'timeout')
    if (dlRes.code !== 0) throw classifyYtDlpError(dlRes.stderr || dlRes.stdout, url)
    const audioFile = await findDownloaded(tmpDir, 'audio', ['.m4a', '.webm', '.mp3', '.opus', '.ogg', '.wav', '.aac', '.flac', '.mp4'])
    if (!audioFile) throw new MediaError('The site didn’t return a downloadable audio stream.', 'download_failed')
    const wav = path.join(tmpDir, 'audio16k.wav')
    onStatus?.('Converting audio for transcription…', false)
    await ffmpegToWav(ffmpeg, audioFile, wav, run, signal)
    const actualDuration = durationSec ?? (await probeDuration(ffprobe, audioFile, run, signal))
    applyDurationGuard(actualDuration, config)
    const spec = parseTranscriptionModel(config.whisper_model)
    let result: TranscriptResult
    if (spec.kind === 'cloud') {
      const out = await transcribeWithGemini({
        vaultDir,
        wav,
        model: spec.model,
        language: language && language !== 'auto' ? language : undefined,
        signal,
        onStatus,
      })
      result = {
        version: 1,
        source: { ...source, ...(actualDuration ? { durationSec: actualDuration } : {}) },
        method: 'cloud',
        engine: 'gemini',
        model: config.whisper_model || `gemini:${spec.model}`,
        language: out.language || (language && language !== 'auto' ? language : undefined),
        text: out.text,
        segments: out.segments,
        notice: captionFailure
          ? `${captionFailure} Transcribed via Gemini API (${spec.model}).`
          : `Transcribed via Gemini API (${spec.model}).`,
      }
    } else {
      const model = spec.model
      const ensureWhisper = deps.ensureWhisper ?? (() => ensureWhisperBinary(vaultDir, signal))
      const ensureModel = deps.ensureModel ?? ((m) => ensureWhisperModel(vaultDir, m, { signal }))
      const out = await transcribeWithWhisper({
        vaultDir,
        wav,
        config,
        language,
        durationSec: actualDuration,
        signal,
        onStatus,
        run,
        ensureWhisper,
        ensureModel,
      })
      result = {
        version: 1,
        source: { ...source, ...(actualDuration ? { durationSec: actualDuration } : {}) },
        method: 'whisper',
        engine: 'whisper.cpp',
        model,
        language: out.language || (language && language !== 'auto' ? language : undefined),
        text: out.text,
        segments: out.segments,
        notice: captionFailure ? `${captionFailure} Transcribed locally with whisper.cpp.` : 'Transcribed locally (whisper.cpp).',
      }
    }
    await writeCached(cachePath, result)
    return result
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
}

export interface TranscribeAttachmentOptions {
  vaultDir: string
  asset: AttachmentMeta
  config: MediaConfig
  language?: string
  force?: boolean
  deps?: TranscribeDeps
}

/** Transcribe an uploaded audio/video attachment from the vault. */
export async function transcribeAttachment(opts: TranscribeAttachmentOptions): Promise<TranscriptResult> {
  const { vaultDir, asset, config } = opts
  const deps = opts.deps ?? {}
  const signal = deps.signal
  const run = deps.run ?? runMediaCommand
  if (asset.kind !== 'audio' && asset.kind !== 'video') {
    throw new MediaError('media_transcribe only accepts audio/video attachments (or a URL).', 'wrong_attachment_kind')
  }
  const language = (opts.language || config.language || '').trim()
  const cacheKey = transcriptCacheKey(`asset:${asset.id}`, { language })
  const cachePath = transcriptCachePath(vaultDir, cacheKey)
  if (!opts.force) {
    const hit = await readCached(cachePath, config.whisper_model || 'base')
    if (hit) return hit
  }
  const inputPath = path.join(vaultDir, asset.path)
  if (!(await fs.stat(inputPath).catch(() => null))) {
    throw new MediaError(`The stored file "${asset.name}" is no longer on disk.`, 'missing_file')
  }
  deps.onStatus?.('Preparing audio…', false)
  const ensureFf = deps.ensureFfmpeg ?? (() => ensureFfmpeg(vaultDir, signal))
  const { ffmpeg, ffprobe } = await ensureFf()
  const durationSec = await probeDuration(ffprobe, inputPath, run, signal)
  applyDurationGuard(durationSec, config)
  const tmpDir = path.join(mediaCacheDir(vaultDir), 'tmp', `att-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`)
  await fs.mkdir(tmpDir, { recursive: true })
  const wav = path.join(tmpDir, 'audio16k.wav')
  try {
    await ffmpegToWav(ffmpeg, inputPath, wav, run, signal)
    const spec = parseTranscriptionModel(config.whisper_model)
    let result: TranscriptResult
    if (spec.kind === 'cloud') {
      const out = await transcribeWithGemini({
        vaultDir,
        wav,
        model: spec.model,
        language: language && language !== 'auto' ? language : undefined,
        signal,
        onStatus: deps.onStatus,
      })
      result = {
        version: 1,
        source: {
          provider: 'direct',
          title: asset.name,
          ...(durationSec ? { durationSec } : {}),
          attachmentId: asset.id,
          attachmentName: asset.name,
        },
        method: 'cloud',
        engine: 'gemini',
        model: config.whisper_model || `gemini:${spec.model}`,
        language: out.language || (language && language !== 'auto' ? language : undefined),
        text: out.text,
        segments: out.segments,
        notice: `Transcribed via Gemini API (${spec.model}).`,
      }
    } else {
      const model = spec.model
      const ensureWhisper = deps.ensureWhisper ?? (() => ensureWhisperBinary(vaultDir, signal))
      const ensureModel = deps.ensureModel ?? ((m) => ensureWhisperModel(vaultDir, m, { signal }))
      const out = await transcribeWithWhisper({
        vaultDir,
        wav,
        config,
        language,
        durationSec,
        signal,
        onStatus: deps.onStatus,
        run,
        ensureWhisper,
        ensureModel,
      })
      result = {
        version: 1,
        source: {
          provider: 'direct',
          title: asset.name,
          ...(durationSec ? { durationSec } : {}),
          attachmentId: asset.id,
          attachmentName: asset.name,
        },
        method: 'whisper',
        engine: 'whisper.cpp',
        model,
        language: out.language || (language && language !== 'auto' ? language : undefined),
        text: out.text,
        segments: out.segments,
        notice: 'Transcribed locally (whisper.cpp).',
      }
    }
    await writeCached(cachePath, result)
    return result
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
}

export interface TranscribeAudioFileOptions {
  vaultDir: string
  /** Absolute path to a local audio file (e.g. a composer voice recording temp file). */
  filePath: string
  name?: string
  config: MediaConfig
  language?: string
  deps?: TranscribeDeps
}

/**
 * Transcribe a local audio file with the configured transcription model (media.whisper_model —
 * local whisper.cpp or `gemini:<model>`), without a vault attachment or cache entry. Used by the
 * composer's voice-recording button (POST /api/ai/chat/transcribe).
 */
export async function transcribeAudioFile(opts: TranscribeAudioFileOptions): Promise<TranscriptResult> {
  const { vaultDir, filePath, config } = opts
  const deps = opts.deps ?? {}
  const signal = deps.signal
  const run = deps.run ?? runMediaCommand
  const name = opts.name || path.basename(filePath)
  const language = (opts.language || config.language || '').trim()
  if (!(await fs.stat(filePath).catch(() => null))) {
    throw new MediaError('The recording is no longer on disk.', 'missing_file')
  }
  deps.onStatus?.('Preparing audio…', false)
  const ensureFf = deps.ensureFfmpeg ?? (() => ensureFfmpeg(vaultDir, signal))
  const { ffmpeg, ffprobe } = await ensureFf()
  const durationSec = await probeDuration(ffprobe, filePath, run, signal)
  applyDurationGuard(durationSec, config)
  const tmpDir = path.join(mediaCacheDir(vaultDir), 'tmp', `rec-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`)
  await fs.mkdir(tmpDir, { recursive: true })
  const wav = path.join(tmpDir, 'audio16k.wav')
  const source = { provider: 'direct' as const, title: name, ...(durationSec ? { durationSec } : {}) }
  try {
    await ffmpegToWav(ffmpeg, filePath, wav, run, signal)
    const spec = parseTranscriptionModel(config.whisper_model)
    if (spec.kind === 'cloud') {
      const out = await transcribeWithGemini({
        vaultDir,
        wav,
        model: spec.model,
        language: language && language !== 'auto' ? language : undefined,
        signal,
        onStatus: deps.onStatus,
      })
      return {
        version: 1,
        source,
        method: 'cloud',
        engine: 'gemini',
        model: config.whisper_model || `gemini:${spec.model}`,
        language: out.language || (language && language !== 'auto' ? language : undefined),
        text: out.text,
        segments: out.segments,
        notice: `Transcribed via Gemini API (${spec.model}).`,
      }
    }
    const model = spec.model
    const ensureWhisper = deps.ensureWhisper ?? (() => ensureWhisperBinary(vaultDir, signal))
    const ensureModel = deps.ensureModel ?? ((m) => ensureWhisperModel(vaultDir, m, { signal }))
    const out = await transcribeWithWhisper({
      vaultDir,
      wav,
      config,
      language,
      durationSec,
      signal,
      onStatus: deps.onStatus,
      run,
      ensureWhisper,
      ensureModel,
    })
    return {
      version: 1,
      source,
      method: 'whisper',
      engine: 'whisper.cpp',
      model,
      language: out.language || (language && language !== 'auto' ? language : undefined),
      text: out.text,
      segments: out.segments,
      notice: 'Transcribed locally (whisper.cpp).',
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
}

export function formatTranscriptForTool(result: TranscriptResult, maxChars = 15_000): string {
  const s = result.source
  const lines: string[] = []
  lines.push(`Source: ${s.title || s.attachmentName || s.url || 'media'}`)
  if (s.url) lines.push(`URL: ${s.url}`)
  if (s.uploader) lines.push(`Channel: ${s.uploader}`)
  if (s.durationSec) lines.push(`Duration: ${formatTimestamp(s.durationSec)}`)
  lines.push(
    `Method: ${
      result.method === 'captions'
        ? 'captions'
        : result.method === 'cloud'
          ? `cloud transcription (${result.engine}${result.model ? `, model ${result.model}` : ''})`
          : `local Whisper (whisper.cpp, model ${result.model || 'base'})`
    }`,
  )
  if (result.language) lines.push(`Language: ${result.language}`)
  if (result.notice) lines.push(`Note: ${result.notice}`)
  if (result.cachedAt) lines.push('Cached: yes (reused)')
  lines.push('')
  const body = transcriptText(result.segments, { timestamps: true })
  if (body.length > maxChars) {
    lines.push(body.slice(0, maxChars))
    lines.push(`\n[Transcript truncated here for display — ${body.length.toLocaleString()} chars total, saved in the media cache. Ask about a specific part if needed.]`)
  } else {
    lines.push(body || result.text)
  }
  return lines.join('\n')
}

export async function mediaStatus(vaultDir: string, config: MediaConfig) {
  const report = await detectMediaTools(vaultDir)
  const spec = parseTranscriptionModel(config.whisper_model)
  const modelPath = spec.kind === 'local' ? mediaModelPath(vaultDir, spec.model) : ''
  let modelReady = spec.kind === 'cloud'
  if (spec.kind === 'local') {
    try {
      await fs.stat(modelPath)
      modelReady = true
    } catch {
      /* missing */
    }
  }
  return { tools: report, model: { name: config.whisper_model || 'base', path: modelPath, ready: modelReady } }
}

