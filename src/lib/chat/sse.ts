/** Client-side SSE reader for POST /api/ai/chat. Pure-ish, no React, easy to test. */

export type SseFrame = Record<string, unknown>

/**
 * Read `data: {...}\n\n` frames from a fetch Response body and call onFrame for
 * each parsed JSON object until `data: [DONE]`. Chunks may split anywhere.
 */
export async function pumpSse(res: Response, onFrame: (frame: SseFrame) => void): Promise<void> {
  const reader = res.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''
  let done = false
  while (!done) {
    const chunk = await reader.read()
    if (chunk.done) break
    buffer += decoder.decode(chunk.value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      if (processBlock(block, onFrame)) {
        done = true
        break
      }
    }
  }
  if (!done && buffer.trim()) processBlock(buffer, onFrame)
  if (done) {
    try {
      await reader.cancel()
    } catch {
      // stream already closed
    }
  }
}

function processBlock(block: string, onFrame: (frame: SseFrame) => void): boolean {
  for (const line of block.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const data = trimmed.slice(5).trim()
    if (!data || data === '[DONE]') return data === '[DONE]'
    try {
      const parsed = JSON.parse(data) as unknown
      if (parsed && typeof parsed === 'object') onFrame(parsed as SseFrame)
    } catch {
      // ignore malformed frame
    }
  }
  return false
}
