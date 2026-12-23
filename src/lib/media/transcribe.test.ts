import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  detectProvider,
  formatTimestamp,
  formatTranscriptForTool,
  parseVtt,
  parseWhisperJson,
  parseWhisperText,
  pickCaptionTrack,
  transcribeAttachment,
  transcribeUrl,
  transcriptCacheKey,
  type MediaConfig,
  type TranscribeDeps,
} from './transcribe'
import { MediaError, mediaModelPath, type RunResult } from './tools'
import { storeAttachment } from '@/lib/vault/attachments'

const BASE_CFG: MediaConfig = { whisper_model: 'base', language: '', max_duration_min: 120 }

let vaultDir = ''
beforeEach(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowr-media-'))
})
afterEach(async () => {
  await fs.rm(vaultDir, { recursive: true, force: true })
})

const ok = (stdout = '', stderr = ''): RunResult => ({ code: 0, stdout, stderr })

const VTT = `WEBVTT

00:00:00.000 --> 00:00:02.000
Hello and welcome.

00:00:02.000 --> 00:00:04.000
Hello and welcome.

00:00:04.000 --> 00:00:06.500
Today we build
`

describe('caption parsing and track selection', () => {
  it('detects providers and formats timestamps', () => {
    expect(detectProvider('https://www.youtube.com/watch?v=abc')).toBe('youtube')
    expect(detectProvider('https://youtu.be/abc')).toBe('youtube')
    expect(detectProvider('https://x.com/user/status/1')).toBe('x')
    expect(detectProvider('https://www.instagram.com/reel/xyz')).toBe('instagram')
    expect(detectProvider('https://www.tiktok.com/@u/video/1')).toBe('tiktok')
    expect(detectProvider('https://example.com/audio.mp3')).toBe('direct')
    expect(formatTimestamp(0)).toBe('0:00')
    expect(formatTimestamp(65)).toBe('1:05')
    expect(formatTimestamp(3725)).toBe('1:02:05')
  })

  it('prefers manual original captions and auto original captions, never translated tracks', () => {
    const meta = {
      language: 'cs',
      subtitles: { en: [], cs: [] },
      automatic_captions: { en: [], cs: [] },
    }
    expect(pickCaptionTrack(meta)).toEqual({ lang: 'cs', auto: false, manual: true })
    expect(pickCaptionTrack({ language: 'cs', automatic_captions: { cs: [], en: [] } })).toEqual({ lang: 'cs', auto: true, manual: false })
    // Only translated auto captions exist → do not pretend it is original speech.
    expect(pickCaptionTrack({ language: 'cs', automatic_captions: { en: [] } })).toBeNull()
    // Requesting another language may use an explicit manual track, never auto-translated.
    expect(pickCaptionTrack({ language: 'cs', subtitles: { en: [] }, automatic_captions: { en: [] } }, 'en')).toEqual({ lang: 'en', auto: false, manual: true })
    expect(pickCaptionTrack({ language: 'cs', automatic_captions: { en: [] } }, 'en')).toBeNull()
    // Without metadata, explicit request wins, then manual/auto English fallback.
    expect(pickCaptionTrack({ automatic_captions: { en: [], de: [] } })).toEqual({ lang: 'en', auto: true, manual: false })
    expect(pickCaptionTrack({}, 'de')).toBeNull()
  })

  it('parses VTT and removes duplicate cues', () => {
    const segs = parseVtt(VTT)
    expect(segs).toHaveLength(2)
    expect(segs[0]).toMatchObject({ startSec: 0, endSec: 2, text: 'Hello and welcome.' })
    expect(segs[1]).toMatchObject({ startSec: 4, endSec: 6.5, text: 'Today we build' })
  })

  it('parses whisper.cpp JSON (offsets/timestamps) and text fallback', () => {
    const raw = JSON.stringify({
      result: { language: 'en' },
      transcription: [
        { offsets: { from: 0, to: 1500 }, text: ' Hello there.' },
        { offsets: { from: 1500, to: 3000 }, text: ' General Kenobi.' },
      ],
    })
    const j = parseWhisperJson(raw)
    expect(j.language).toBe('en')
    expect(j.segments).toHaveLength(2)
    expect(j.segments[1]).toMatchObject({ startSec: 1.5, endSec: 3, text: 'General Kenobi.' })
    expect(parseWhisperJson('not json').segments).toEqual([])
    const t = parseWhisperText('[00:00:01.000 --> 00:00:02.500]  Hi\nsecond line')
    expect(t[0]).toMatchObject({ startSec: 1, endSec: 2.5, text: 'Hi second line' })
  })
})

describe('transcribeUrl', () => {
  it('uses original YouTube captions first, caches them, and avoids audio download', async () => {
    const calls: Array<{ bin: string; args: string[] }> = []
    const deps: TranscribeDeps = {
      ensureYtDlp: async () => 'yt-dlp',
      run: async (bin, args) => {
        calls.push({ bin, args })
        if (args.includes('-J')) {
          return ok(
            JSON.stringify({
              title: 'Cooking demo',
              uploader: 'Chef',
              duration: 90,
              language: 'cs',
              subtitles: { cs: [{ ext: 'vtt' }], en: [{ ext: 'vtt' }] },
              automatic_captions: { cs: [], en: [] },
            }),
          )
        }
        if (args.includes('--write-subs')) {
          const out = args[args.indexOf('--output') + 1].replace('%(ext)s', 'vtt')
          await fs.mkdir(path.dirname(out), { recursive: true })
          await fs.writeFile(out, VTT)
          expect(args).toContain('--sub-langs')
          expect(args[args.indexOf('--sub-langs') + 1]).toBe('cs')
          expect(args).not.toContain('--write-auto-subs')
          return ok()
        }
        throw new Error(`unexpected command: ${bin} ${args.join(' ')}`)
      },
    }
    const res = await transcribeUrl({ vaultDir, url: 'https://youtube.com/watch?v=abc', config: BASE_CFG, deps })
    expect(res.method).toBe('captions')
    expect(res.engine).toBe('youtube-captions')
    expect(res.source).toMatchObject({ provider: 'youtube', title: 'Cooking demo', uploader: 'Chef', durationSec: 90, language: 'cs' })
    expect(res.language).toBe('cs')
    expect(res.notice).toMatch(/captions/i)
    expect(res.segments.map((s) => s.text)).toEqual(['Hello and welcome.', 'Today we build'])
    expect(calls).toHaveLength(2)
    expect(calls.some((c) => c.args.includes('-f'))).toBe(false)
    // Second call is a cache hit — no commands run.
    const callsBefore = calls.length
    const again = await transcribeUrl({ vaultDir, url: 'https://youtube.com/watch?v=abc', config: BASE_CFG, deps })
    expect(calls.length).toBe(callsBefore)
    expect(again.cachedAt).toBeTruthy()
    // Changing the model doesn't invalidate captions cache (only whisper results are model-specific).
    const res2 = await transcribeUrl({ vaultDir, url: 'https://youtube.com/watch?v=abc', config: { ...BASE_CFG, whisper_model: 'tiny' }, deps })
    expect(res2.method).toBe('captions')
    expect(calls.length).toBe(callsBefore)
  })

  it('falls back to audio download + ffmpeg 16k mono + whisper.cpp and caches by language/model', async () => {
    const calls: Array<{ bin: string; args: string[] }> = []
    let modelPathArg = ''
    const deps: TranscribeDeps = {
      ensureYtDlp: async () => 'yt-dlp',
      ensureFfmpeg: async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }),
      ensureWhisper: async () => 'whisper-cli',
      ensureModel: async (m) => `/models/ggml-${m}.bin`,
      run: async (bin, args) => {
        calls.push({ bin, args })
        if (bin === 'yt-dlp' && args.includes('-J')) {
          return ok(JSON.stringify({ title: 'Talk', duration: 45, language: 'en', subtitles: {}, automatic_captions: {} }))
        }
        if (bin === 'yt-dlp' && args.includes('bestaudio/best')) {
          const out = args[args.indexOf('--output') + 1].replace('%(ext)s', 'webm')
          await fs.mkdir(path.dirname(out), { recursive: true })
          await fs.writeFile(out, Buffer.from('fake audio'))
          expect(args).toContain('--max-filesize')
          return ok()
        }
        if (bin === 'ffmpeg') {
          expect(args).toEqual(expect.arrayContaining(['-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le']))
          const out = args[args.length - 1]
          await fs.writeFile(out, Buffer.from('RIFFfake'))
          return ok()
        }
        if (bin === 'whisper-cli') {
          modelPathArg = args[args.indexOf('-m') + 1]
          expect(args).toEqual(expect.arrayContaining(['-oj', '-otxt', '-l', 'auto']))
          const base = args[args.indexOf('-of') + 1]
          await fs.writeFile(
            `${base}.json`,
            JSON.stringify({
              result: { language: 'en' },
              transcription: [
                { offsets: { from: 0, to: 1000 }, text: ' First part.' },
                { offsets: { from: 1000, to: 2000 }, text: ' Second part.' },
              ],
            }),
          )
          return ok()
        }
        return ok()
      },
    }
    const res = await transcribeUrl({ vaultDir, url: 'https://youtu.be/xyz', config: BASE_CFG, deps })
    expect(res.method).toBe('whisper')
    expect(res.engine).toBe('whisper.cpp')
    expect(res.model).toBe('base')
    expect(modelPathArg).toBe('/models/ggml-base.bin')
    expect(res.segments.map((s) => s.text)).toEqual(['First part.', 'Second part.'])
    expect(res.notice).toMatch(/No original-language captions found/i)
    expect(res.notice).toMatch(/Transcribed locally/i)
    expect(formatTranscriptForTool(res)).toContain('Method: local Whisper (whisper.cpp, model base)')
    expect(formatTranscriptForTool(res)).toContain('[0:00] First part.')
    const vignette = formatTranscriptForTool(res, 25)
    expect(vignette).toContain('Transcript truncated here for display')
    expect(vignette.length).toBeLessThan(500)
    // Same input is a cache hit now.
    const n = calls.length
    const cached = await transcribeUrl({ vaultDir, url: 'https://youtu.be/xyz', config: BASE_CFG, deps })
    expect(cached.method).toBe('whisper')
    expect(calls.length).toBe(n)
  })

  it('surfaces honest errors for private links, rate limits, duration limits and invalid urls', async () => {
    const base = { vaultDir, config: BASE_CFG }
    await expect(transcribeUrl({ ...base, url: 'not a url' })).rejects.toMatchObject({ code: 'invalid_url' })
    const privateDeps: TranscribeDeps = {
      ensureYtDlp: async () => 'yt-dlp',
      run: async () => ({ code: 1, stdout: '', stderr: 'ERROR: Private video. Sign in if you’ve been granted access' }),
    }
    await expect(transcribeUrl({ ...base, url: 'https://youtube.com/watch?v=p', deps: privateDeps })).rejects.toMatchObject({ code: 'login_required' })
    const rateDeps: TranscribeDeps = {
      ensureYtDlp: async () => 'yt-dlp',
      run: async () => ({ code: 1, stdout: '', stderr: 'ERROR: HTTP Error 429: Too Many Requests' }),
    }
    await expect(transcribeUrl({ ...base, url: 'https://youtube.com/watch?v=r', deps: rateDeps })).rejects.toMatchObject({ code: 'rate_limit' })
    const longDeps: TranscribeDeps = {
      ensureYtDlp: async () => 'yt-dlp',
      run: async () => ok(JSON.stringify({ title: 'Long', duration: 9000, language: 'en', subtitles: {}, automatic_captions: {} })),
    }
    await expect(transcribeUrl({ ...base, url: 'https://youtube.com/watch?v=long', deps: longDeps })).rejects.toMatchObject({ code: 'too_long' })
    const playDead: Promise<unknown> = transcribeUrl({ ...base, url: 'https://youtube.com/watch?v=cancel', deps: { ensureYtDlp: async () => 'yt-dlp', run: async () => ({ code: null, stdout: '', stderr: '', aborted: true }) } })
    await expect(playDead).rejects.toMatchObject({ code: 'cancelled' })
    expect(new MediaError('x', 'x').code).toBe('x')
  })

  it('caches keys include language', () => {
    expect(transcriptCacheKey('url:x', { language: 'cs' })).not.toBe(transcriptCacheKey('url:x', { language: 'en' }))
    expect(mediaModelPath('C:/v', 'tiny')).toContain(path.join('.flowr', 'cache', 'media', 'models', 'ggml-tiny.bin'))
  })
})

describe('transcribeAttachment', () => {
  it('transcribes uploaded audio via ffmpeg + whisper and caches by asset id', async () => {
    const att = await storeAttachment(vaultDir, { name: 'voice.wav', bytes: Buffer.from('RIFF....WAVEfmt fake') })
    expect(att.kind).toBe('audio')
    let whisperCalls = 0
    const calls: string[][] = []
    const deps: TranscribeDeps = {
      ensureFfmpeg: async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }),
      ensureWhisper: async () => 'whisper-cli',
      ensureModel: async (m) => `/models/ggml-${m}.bin`,
      run: async (bin, args) => {
        calls.push([bin, ...args])
        if (bin === 'ffprobe') return ok('3.5\n')
        if (bin === 'ffmpeg') {
          await fs.writeFile(args[args.length - 1], Buffer.from('RIFF'))
          return ok()
        }
        if (bin === 'whisper-cli') {
          whisperCalls += 1
          const base = args[args.indexOf('-of') + 1]
          expect(args).toEqual(expect.arrayContaining(['-l', 'cs']))
          await fs.writeFile(`${base}.json`, JSON.stringify({ transcription: [{ offsets: { from: 0, to: 1000 }, text: ' Ahoj světe.' }] }))
          return ok()
        }
        return ok()
      },
    }
    const res = await transcribeAttachment({ vaultDir, asset: att, config: { ...BASE_CFG, language: 'cs' }, deps })
    expect(res.method).toBe('whisper')
    expect(res.source).toMatchObject({ provider: 'direct', title: 'voice.wav', attachmentName: 'voice.wav', durationSec: 3.5 })
    expect(res.segments[0].text).toBe('Ahoj světe.')
    expect(calls.find((c) => c[0] === 'ffmpeg')).toEqual(expect.arrayContaining(['-ar', '16000', '-ac', '1']))
    await transcribeAttachment({ vaultDir, asset: att, config: { ...BASE_CFG, language: 'cs' }, deps })
    expect(whisperCalls).toBe(1)
    const wrongKind = { ...att, kind: 'text' as const }
    await expect(transcribeAttachment({ vaultDir, asset: wrongKind, config: BASE_CFG, deps })).rejects.toMatchObject({ code: 'wrong_attachment_kind' })
  })
})

describe('live dictation capability', () => {
  it('cloud Gemini transcription is live-capable, local models only tiny/base/small', async () => {
    const { isLiveTranscriptionModel } = await import('./liveCapability')
    expect(isLiveTranscriptionModel('gemini:gemini-transcribe-1')).toBe(true)
    expect(isLiveTranscriptionModel('GEMINI:gemini-3.5-flash-lite')).toBe(true)
    expect(isLiveTranscriptionModel('tiny')).toBe(true)
    expect(isLiveTranscriptionModel('base')).toBe(true)
    expect(isLiveTranscriptionModel('small')).toBe(true)
    expect(isLiveTranscriptionModel('medium')).toBe(false)
    expect(isLiveTranscriptionModel('large-v3-turbo')).toBe(false)
    // Empty / unknown values fall back to local base on the server → live-capable.
    expect(isLiveTranscriptionModel('')).toBe(true)
    expect(isLiveTranscriptionModel(undefined)).toBe(true)
  })
})
