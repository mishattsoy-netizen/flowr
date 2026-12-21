import { ModelError } from './types'

export const DEFAULT_TIMEOUT_MS = 120_000
/** Local models can spend minutes thinking/streaming on consumer GPUs; 10 min of *silence* is the timeout. */
export const LOCAL_IDLE_TIMEOUT_MS = 10 * 60_000

/**
 * Abort signal = caller's signal + a timeout. `dispose()` clears the timer.
 * Distinguish the two afterwards via `callerSignal?.aborted`.
 */
export function timeoutSignal(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; dispose: () => void; reset: () => void } {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | null = null
  const arm = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), timeoutMs)
    // Node's timer keeps the event loop alive otherwise.
    if (typeof (timer as { unref?: () => void }).unref === 'function') (timer as { unref: () => void }).unref()
  }
  arm()
  const onAbort = () => controller.abort()
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort()
    else callerSignal.addEventListener('abort', onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    // Call reset() whenever a chunk arrives: the timeout is an *idle* timeout, so slow local
    // models that keep producing reasoning/answer tokens are never cut off mid-generation.
    reset: arm,
    dispose: () => {
      if (timer) clearTimeout(timer)
      callerSignal?.removeEventListener('abort', onAbort)
    },
  }
}

/**
 * Read a byte stream line by line. `onLine` returning `false` stops reading
 * (the stream is cancelled). Handles CRLF and a final line without newline.
 */
export async function readStreamLines(
  body: ReadableStream<Uint8Array>,
  onLine: (line: string) => boolean | void,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let stopped = false
  const handle = (raw: string) => {
    if (stopped) return
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (line === '') return
    if (onLine(line) === false) stopped = true
  }
  try {
    while (!stopped) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      let idx: number
      while (!stopped && (idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx)
        buf = buf.slice(idx + 1)
        handle(line)
      }
    }
    buf += decoder.decode()
    if (!stopped && buf.trim()) handle(buf)
  } catch (err) {
    await reader.cancel().catch(() => {})
    throw err
  } finally {
    if (stopped) await reader.cancel().catch(() => {})
    else {
      try {
        reader.releaseLock()
      } catch {
        /* stream already cancelled by the error path */
      }
    }
  }
}

/**
 * Server-Sent Events: call `onData(payload)` for each `data:` line.
 * Comments (`: ping`) and other fields are ignored; `[DONE]` terminates.
 * Returns the number of data payloads delivered.
 */
export async function readSSE(body: ReadableStream<Uint8Array>, onData: (payload: string) => void): Promise<number> {
  let count = 0
  await readStreamLines(body, (line) => {
    if (line.startsWith(':')) return
    if (!line.startsWith('data:')) return
    const payload = line.slice(5).trim()
    if (!payload) return
    if (payload === '[DONE]') return false
    count++
    onData(payload)
  })
  return count
}

/** Newline-delimited JSON (Ollama): call `onJson` for each non-empty line. */
export async function readNdjson(body: ReadableStream<Uint8Array>, onJson: (line: string) => void): Promise<number> {
  let count = 0
  await readStreamLines(body, (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    count++
    onJson(trimmed)
  })
  return count
}

/** Best-effort human message out of a provider error body (never echoes keys). */
export function extractErrorMessage(raw: string): string {
  const short = raw.replace(/\s+/g, ' ').trim()
  if (!short) return ''
  try {
    const json = JSON.parse(raw) as unknown
    if (json && typeof json === 'object') {
      const obj = json as Record<string, unknown>
      const err = obj.error
      if (typeof err === 'string' && err.trim()) return err.trim().slice(0, 300)
      if (err && typeof err === 'object') {
        const msg = (err as Record<string, unknown>).message
        if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 300)
      }
      for (const key of ['message', 'detail', 'error_description']) {
        const v = obj[key]
        if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 300)
      }
    }
  } catch {
    /* not JSON */
  }
  return short.slice(0, 300)
}

/** Turn a non-2xx response into a classified ModelError. */
export async function httpModelError(provider: string, res: Response): Promise<ModelError> {
  let detail = ''
  try {
    detail = extractErrorMessage(await res.text())
  } catch {
    /* body unreadable */
  }
  const message = detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status} ${res.statusText}`.trim()
  return new ModelError(provider, message, { status: res.status, retryable: res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500 })
}

/** Wrap a thrown fetch/stream error (network, timeout, abort) as a ModelError. */
export function toModelError(
  provider: string,
  err: unknown,
  opts: { baseUrl?: string; callerSignal?: AbortSignal; timeoutMs?: number },
): ModelError {
  if (err instanceof ModelError) return err
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } }
  if (e?.name === 'AbortError' || opts.callerSignal?.aborted) {
    if (opts.callerSignal?.aborted) return new ModelError(provider, 'Request cancelled', { retryable: false })
    const secs = Math.round((opts.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000)
    return new ModelError(provider, `Timed out after ${secs}s — the provider did not answer in time`, { retryable: true })
  }
  const cause = e?.cause?.code || e?.cause?.message || e?.message || 'connection failed'
  const where = opts.baseUrl ? ` at ${opts.baseUrl}` : ''
  return new ModelError(provider, `Cannot reach ${provider}${where}: ${cause}`, { retryable: true })
}
