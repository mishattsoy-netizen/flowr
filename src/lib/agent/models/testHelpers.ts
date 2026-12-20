import { vi } from 'vitest'

/** ReadableStream of bytes from string chunks (as a provider would stream them). */
export function bodyStream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c))
      controller.close()
    },
  })
}

/** A 200 streaming Response built from raw text chunks. */
export function streamResponse(chunks: string[], headers: Record<string, string> = {}): Response {
  return new Response(bodyStream(chunks), {
    status: 200,
    headers: { 'content-type': 'text/event-stream', ...headers },
  })
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** SSE text chunks from objects (each becomes `data: <json>\n\n`), optional trailing [DONE]. */
export function sse(objOrStrings: Array<unknown>, opts: { done?: boolean } = {}): string[] {
  const out = objOrStrings.map((o) => (typeof o === 'string' ? o : `data: ${JSON.stringify(o)}\n\n`))
  if (opts.done !== false) out.push('data: [DONE]\n\n')
  return out
}

/** NDJSON text chunks from objects (one JSON per line). */
export function ndjson(objs: unknown[]): string[] {
  return objs.map((o) => `${JSON.stringify(o)}\n`)
}

/** A 200 NDJSON streaming Response built from objects. */
export function ndjsonResponse(objs: unknown[]): Response {
  return new Response(bodyStream(ndjson(objs)), { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
}

export function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init),
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

export function lastRequestBody(fn: ReturnType<typeof stubFetch>): Record<string, unknown> {
  const call = fn.mock.calls[fn.mock.calls.length - 1]
  const init = call?.[1]
  return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
}

export function lastRequestHeaders(fn: ReturnType<typeof stubFetch>): Record<string, string> {
  const call = fn.mock.calls[fn.mock.calls.length - 1]
  return (call?.[1]?.headers ?? {}) as Record<string, string>
}
