import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import JSZip from 'jszip'

export type MediaToolName = 'yt-dlp' | 'ffmpeg' | 'ffprobe' | 'whisper'
export type MediaToolSource = 'managed' | 'env' | 'path' | 'missing'

export interface MediaToolInfo {
  name: MediaToolName
  available: boolean
  path: string | null
  source: MediaToolSource
  version?: string
  /** On-disk bytes when the binary lives in the vault or an env override; system PATH tools have no size here. */
  sizeBytes?: number
}

export interface MediaToolsReport {
  ytDlp: MediaToolInfo
  ffmpeg: MediaToolInfo
  ffprobe: MediaToolInfo
  whisper: MediaToolInfo
  platform: string
  arch: string
}

export const WHISPER_RELEASE = 'b5907'
export const WHISPER_MODELS = ['tiny', 'base', 'small', 'medium', 'large-v3-turbo'] as const
export type WhisperModelName = (typeof WHISPER_MODELS)[number]

const YTDLP_URLS: Record<string, string> = {
  win32: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
  darwin: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
  linux: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp',
}

const WHISPER_URLS: Record<string, string> = {
  'win32-x64': `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE}/whisper-bin-x64.zip`,
  'win32-arm64': `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE}/whisper-bin-win-cpu-arm64.zip`,
  'linux-x64': `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE}/whisper-bin-ubuntu-x64.tar.gz`,
  'linux-arm64': `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE}/whisper-bin-ubuntu-arm64.tar.gz`,
}

const FFMPEG_WIN_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'

export const MEDIA_MODEL_MAX_BYTES: Record<WhisperModelName, number> = {
  tiny: 120 * 1024 * 1024,
  base: 220 * 1024 * 1024,
  small: 650 * 1024 * 1024,
  medium: 1900 * 1024 * 1024,
  'large-v3-turbo': 2200 * 1024 * 1024,
}

export class MediaError extends Error {
  readonly code: string
  constructor(message: string, code = 'media_error') {
    super(message)
    this.name = 'MediaError'
    this.code = code
  }
}

export function mediaToolsDir(vaultDir: string): string {
  return path.join(vaultDir, '.flowr', 'tools')
}

export function mediaCacheDir(vaultDir: string): string {
  return path.join(vaultDir, '.flowr', 'cache', 'media')
}

export function mediaModelPath(vaultDir: string, model: WhisperModelName): string {
  return path.join(mediaCacheDir(vaultDir), 'models', `ggml-${model}.bin`)
}

export function mediaToolsEnv(): NodeJS.ProcessEnv {
  return process.env
}

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut?: boolean
  aborted?: boolean
}

const MAX_CHILD_OUTPUT = 4 * 1024 * 1024

/** Run a binary with args (no shell). Output is bounded; timeout and AbortSignal kill the child. */
export function runMediaCommand(
  bin: string,
  args: string[],
  opts: { timeoutMs?: number; signal?: AbortSignal; cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(bin, args, {
        cwd: opts.cwd,
        env: opts.env ?? process.env,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      reject(err)
      return
    }
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let aborted = false
    let settled = false
    const trim = (cur: string, chunk: Buffer) => {
      if (cur.length >= MAX_CHILD_OUTPUT) return cur
      const next = cur + chunk.toString('utf8')
      return next.length > MAX_CHILD_OUTPUT ? next.slice(0, MAX_CHILD_OUTPUT) : next
    }
    child.stdout?.on('data', (c: Buffer) => {
      stdout = trim(stdout, c)
    })
    child.stderr?.on('data', (c: Buffer) => {
      stderr = trim(stderr, c)
    })
    const kill = () => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }
    const timer =
      opts.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            kill()
          }, opts.timeoutMs)
        : null
    const onAbort = () => {
      aborted = true
      kill()
    }
    if (opts.signal) {
      if (opts.signal.aborted) onAbort()
      else opts.signal.addEventListener('abort', onAbort, { once: true })
    }
    const finish = (result: RunResult) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }
    child.on('error', (err) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      reject(err)
    })
    child.on('close', (code) => {
      finish({ code, stdout, stderr, ...(timedOut ? { timedOut } : {}), ...(aborted ? { aborted } : {}) })
    })
  })
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

async function probeVersion(bin: string, kind: MediaToolName): Promise<string | undefined> {
  try {
    const args = kind === 'ffmpeg' || kind === 'ffprobe' ? ['-version'] : kind === 'whisper' ? ['--version'] : ['--version']
    const res = await runMediaCommand(bin, args, { timeoutMs: 5000 })
    if (res.code !== 0 && !res.stdout && !res.stderr) return undefined
    const line = `${res.stdout}\n${res.stderr}`.split(/\r?\n/).find((l) => l.trim())
    return line ? line.trim().slice(0, 100) : undefined
  } catch {
    return undefined
  }
}

async function locate(
  vaultDir: string,
  kind: MediaToolName,
  managedCandidates: string[],
  pathCandidates: string[],
): Promise<MediaToolInfo> {
  const envKey = kind === 'yt-dlp' ? 'FLOWR_YTDLP_PATH' : kind === 'ffmpeg' ? 'FLOWR_FFMPEG_PATH' : kind === 'ffprobe' ? 'FLOWR_FFPROBE_PATH' : 'FLOWR_WHISPER_PATH'
  const envPath = process.env[envKey]
  if (envPath && (await fileExists(envPath))) {
    const st = await fs.stat(envPath).catch(() => null)
    return { name: kind, available: true, path: envPath, source: 'env', version: await probeVersion(envPath, kind), ...(st ? { sizeBytes: st.size } : {}) }
  }
  for (const p of managedCandidates) {
    if (await fileExists(p)) {
      const st = await fs.stat(p).catch(() => null)
      return { name: kind, available: true, path: p, source: 'managed', version: await probeVersion(p, kind), ...(st ? { sizeBytes: st.size } : {}) }
    }
  }
  for (const name of pathCandidates) {
    try {
      const res = await runMediaCommand(name, kind === 'ffmpeg' || kind === 'ffprobe' ? ['-version'] : ['--version'], { timeoutMs: 4000 })
      if (res.code === 0 || res.stdout || res.stderr) {
        const versionLine = `${res.stdout}\n${res.stderr}`.split(/\r?\n/).find((l) => l.trim())
        return { name: kind, available: true, path: name, source: 'path', version: versionLine?.trim().slice(0, 100) }
      }
    } catch {
      /* try next */
    }
  }
  return { name: kind, available: false, path: null, source: 'missing' }
}

/** Detect managed binaries first, then env overrides, then PATH. */
export async function detectMediaTools(vaultDir: string): Promise<MediaToolsReport> {
  const toolsDir = mediaToolsDir(vaultDir)
  const ext = process.platform === 'win32' ? '.exe' : ''
  const whisperDir = path.join(toolsDir, 'whisper')
  const [ytDlp, ffmpeg, ffprobe, whisper] = await Promise.all([
    locate(vaultDir, 'yt-dlp', [path.join(toolsDir, `yt-dlp${ext}`)], ['yt-dlp']),
    locate(vaultDir, 'ffmpeg', [path.join(toolsDir, `ffmpeg${ext}`)], ['ffmpeg']),
    locate(vaultDir, 'ffprobe', [path.join(toolsDir, `ffprobe${ext}`)], ['ffprobe']),
    locate(
      vaultDir,
      'whisper',
      [path.join(whisperDir, `whisper-cli${ext}`), path.join(whisperDir, `main${ext}`), path.join(toolsDir, `whisper-cli${ext}`), path.join(toolsDir, `main${ext}`)],
      ['whisper-cli', 'whisper-cpp', 'main'],
    ),
  ])
  if (whisper.available && whisper.source === 'managed' && whisper.path) {
    // GUI row shows the full unpacked footprint (exe + DLLs), not just the launcher exe.
    whisper.sizeBytes = await dirBytes(path.dirname(whisper.path))
  }
  return { ytDlp, ffmpeg, ffprobe, whisper, platform: process.platform, arch: process.arch }
}

export interface DownloadOptions {
  maxBytes: number
  timeoutMs?: number
  signal?: AbortSignal
  onProgress?: (received: number, total: number | null) => void
}

async function downloadToFile(url: string, dest: string, opts: DownloadOptions): Promise<void> {
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  if (opts.signal) {
    if (opts.signal.aborted) throw new MediaError('Cancelled.', 'cancelled')
    opts.signal.addEventListener('abort', onAbort, { once: true })
  }
  const timer = opts.timeoutMs ? setTimeout(() => ctrl.abort(), opts.timeoutMs) : null
  await fs.mkdir(path.dirname(dest), { recursive: true })
  const part = `${dest}.part`
  let handle: fs.FileHandle | null = null
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Flowr/0.1 (local media transcription)' },
    })
    if (!res.ok || !res.body) {
      throw new MediaError(`Download failed (HTTP ${res.status}) from ${new URL(url).hostname}.`, 'download_failed')
    }
    const total = Number(res.headers.get('content-length') || '') || null
    if (total && total > opts.maxBytes) {
      throw new MediaError(`Download is too large (${Math.round(total / (1024 * 1024))} MB).`, 'too_large')
    }
    handle = await fs.open(part, 'w')
    const reader = res.body.getReader()
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      received += value.byteLength
      if (received > opts.maxBytes) {
        await reader.cancel().catch(() => {})
        throw new MediaError(`Download exceeded the ${Math.round(opts.maxBytes / (1024 * 1024))} MB cap.`, 'too_large')
      }
      await handle.write(value)
      opts.onProgress?.(received, total)
    }
    await handle.close()
    handle = null
    await fs.rename(part, dest)
  } catch (err) {
    if (handle) await handle.close().catch(() => {})
    await fs.rm(part, { force: true }).catch(() => {})
    if (err instanceof MediaError) throw err
    if (opts.signal?.aborted) throw new MediaError('Cancelled.', 'cancelled')
    if (ctrl.signal.aborted) throw new MediaError('Download timed out.', 'timeout')
    throw new MediaError(`Download failed: ${err instanceof Error ? err.message : String(err)}`, 'download_failed')
  } finally {
    if (timer) clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

export async function ensureYtDlp(vaultDir: string, signal?: AbortSignal): Promise<string> {
  const report = await detectMediaTools(vaultDir)
  if (report.ytDlp.available && report.ytDlp.path) return report.ytDlp.path
  const url = YTDLP_URLS[process.platform]
  if (!url) throw new MediaError('yt-dlp isn’t installed and auto-install isn’t supported on this platform. Install yt-dlp and put it on PATH.', 'missing_tool')
  const dest = path.join(mediaToolsDir(vaultDir), process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
  await downloadToFile(url, dest, { maxBytes: 80 * 1024 * 1024, timeoutMs: 120_000, signal })
  if (process.platform !== 'win32') await fs.chmod(dest, 0o755).catch(() => {})
  return dest
}

/** Download pinned whisper.cpp release binaries into `.flowr/tools/whisper`. */
export async function ensureWhisperBinary(vaultDir: string, signal?: AbortSignal): Promise<string> {
  const report = await detectMediaTools(vaultDir)
  if (report.whisper.available && report.whisper.path) return report.whisper.path
  if (process.platform === 'darwin') {
    throw new MediaError(
      'whisper.cpp isn’t installed. On macOS run `brew install whisper-cpp` (or place whisper-cli in the vault’s .flowr/tools folder) and try again.',
      'missing_tool',
    )
  }
  const url = WHISPER_URLS[`${process.platform}-${process.arch}`]
  if (!url) {
    throw new MediaError('whisper.cpp isn’t installed and no prebuilt binary is available for this platform. Install whisper.cpp and put whisper-cli on PATH.', 'missing_tool')
  }
  const toolsDir = mediaToolsDir(vaultDir)
  const whisperDir = path.join(toolsDir, 'whisper')
  const archive = path.join(mediaCacheDir(vaultDir), 'downloads', path.basename(url))
  await downloadToFile(url, archive, { maxBytes: 90 * 1024 * 1024, timeoutMs: 180_000, signal })
  await fs.mkdir(whisperDir, { recursive: true })
  if (url.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(await fs.readFile(archive))
    for (const f of Object.values(zip.files)) {
      if (f.dir) continue
      const base = path.basename(f.name)
      // whisper-cli plus its runtime DLLs; skip test/bench/server extras.
      if (!/\.dll$/i.test(base) && !/^whisper-cli\.exe$/i.test(base) && !/^main\.exe$/i.test(base)) continue
      await fs.writeFile(path.join(whisperDir, base), await f.async('nodebuffer'))
    }
  } else {
    // Linux tarball: extract into whisper dir with system tar.
    const res = await runMediaCommand('tar', ['-xzf', archive, '-C', whisperDir, '--strip-components=1'], { timeoutMs: 60_000, signal })
    if (res.code !== 0) throw new MediaError(`Couldn’t extract whisper.cpp: ${res.stderr.slice(0, 300)}`, 'extract_failed')
    // Binaries may live under bin/ or build/bin after stripping.
    const candidates = [path.join(whisperDir, 'whisper-cli'), path.join(whisperDir, 'bin', 'whisper-cli'), path.join(whisperDir, 'main')]
    let found = ''
    for (const c of candidates) {
      if (await fileExists(c)) {
        found = c
        break
      }
    }
    if (!found) {
      const entries = await fs.readdir(whisperDir, { withFileTypes: true }).catch(() => [])
      const sub = entries.filter((e) => e.isDirectory()).map((e) => e.name)
      for (const d of sub) {
        for (const n of ['whisper-cli', 'main']) {
          const c = path.join(whisperDir, d, n)
          if (await fileExists(c)) found = c
        }
      }
    }
    if (!found) throw new MediaError('whisper-cli wasn’t found in the downloaded archive.', 'extract_failed')
    if (found !== path.join(whisperDir, 'whisper-cli')) {
      await fs.copyFile(found, path.join(whisperDir, 'whisper-cli'))
    }
    await fs.chmod(path.join(whisperDir, 'whisper-cli'), 0o755).catch(() => {})
  }
  const bin = path.join(whisperDir, process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli')
  if (!(await fileExists(bin))) throw new MediaError('whisper.cpp download finished but whisper-cli is missing.', 'extract_failed')
  await fs.rm(archive, { force: true }).catch(() => {})
  return bin
}

export async function ensureWhisperModel(
  vaultDir: string,
  model: WhisperModelName,
  opts: { signal?: AbortSignal; onProgress?: (received: number, total: number | null) => void } = {},
): Promise<string> {
  const dest = mediaModelPath(vaultDir, model)
  if (await fileExists(dest)) return dest
  const url = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${model}.bin`
  await downloadToFile(url, dest, {
    maxBytes: MEDIA_MODEL_MAX_BYTES[model],
    timeoutMs: 900_000,
    signal: opts.signal,
    onProgress: opts.onProgress,
  })
  return dest
}

export async function ensureFfmpeg(vaultDir: string, signal?: AbortSignal): Promise<{ ffmpeg: string; ffprobe: string }> {
  const report = await detectMediaTools(vaultDir)
  if (report.ffmpeg.available && report.ffmpeg.path) {
    return { ffmpeg: report.ffmpeg.path, ffprobe: report.ffprobe.available && report.ffprobe.path ? report.ffprobe.path : '' }
  }
  if (process.platform !== 'win32') {
    throw new MediaError('ffmpeg isn’t installed. Install it with your package manager (apt/brew) and try again.', 'missing_tool')
  }
  const toolsDir = mediaToolsDir(vaultDir)
  const archive = path.join(mediaCacheDir(vaultDir), 'downloads', 'ffmpeg-release-essentials.zip')
  await downloadToFile(FFMPEG_WIN_URL, archive, { maxBytes: 180 * 1024 * 1024, timeoutMs: 600_000, signal })
  const zip = await JSZip.loadAsync(await fs.readFile(archive))
  await fs.mkdir(toolsDir, { recursive: true })
  const found: Record<string, string> = {}
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue
    const base = path.basename(f.name).toLowerCase()
    if (base === 'ffmpeg.exe' || base === 'ffprobe.exe') {
      await fs.writeFile(path.join(toolsDir, base), await f.async('nodebuffer'))
      found[base] = path.join(toolsDir, base)
    }
  }
  await fs.rm(archive, { force: true }).catch(() => {})
  if (!found['ffmpeg.exe']) throw new MediaError('ffmpeg download finished but ffmpeg.exe was missing.', 'extract_failed')
  return { ffmpeg: found['ffmpeg.exe'], ffprobe: found['ffprobe.exe'] ?? '' }
}

export function platformSummary(): string {
  return `${os.platform()} ${os.arch()}`
}

async function dirBytes(dir: string): Promise<number> {
  let total = 0
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) total += await dirBytes(full)
      else {
        const st = await fs.stat(full).catch(() => null)
        if (st) total += st.size
      }
    }
  } catch {
    /* missing dir = 0 */
  }
  return total
}

/** Transparent on-disk size of managed media tools + downloaded Whisper models in this vault. */
export async function mediaStorageUsage(vaultDir: string): Promise<{ toolsBytes: number; modelsBytes: number; totalBytes: number }> {
  const toolsBytes = await dirBytes(mediaToolsDir(vaultDir))
  const modelsBytes = await dirBytes(path.join(mediaCacheDir(vaultDir), 'models'))
  return { toolsBytes, modelsBytes, totalBytes: toolsBytes + modelsBytes }
}
