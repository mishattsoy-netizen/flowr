import { describe, expect, it } from 'vitest'
import { pumpSse, type SseFrame } from './sse'

/** Response whose body streams the given string chunks in order. */
function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

async function collect(chunks: string[]): Promise<SseFrame[]> {
  const frames: SseFrame[] = []
  await pumpSse(streamResponse(chunks), (f) => frames.push(f))
  return frames
}

describe('pumpSse', () => {
  it('parses consecutive data frames and stops at [DONE]', async () => {
    const frames = await collect([
      'data: {"status":"thinking"}\n\n',
      'data: {"content":"Hel"}\n\n',
      'data: {"content":"lo"}\n\n',
      'data: {"type":"done","final":"Hello"}\n\n',
      'data: [DONE]\n\n',
      'data: {"content":"after done"}\n\n',
    ])
    expect(frames).toEqual([
      { status: 'thinking' },
      { content: 'Hel' },
      { content: 'lo' },
      { type: 'done', final: 'Hello' },
    ])
  })

  it('handles frames split across chunks at any byte boundary', async () => {
    const all = 'data: {"content":"a"}\n\ndata: {"type":"tool_call","id":"c1","name":"read_content","args":{}}\n\ndata: [DONE]\n\n'
    for (const cut of [5, 17, 23, 40, 71, all.length - 6]) {
      const frames = await collect([all.slice(0, cut), all.slice(cut)])
      expect(frames).toHaveLength(2)
      expect(frames[1]).toMatchObject({ type: 'tool_call', id: 'c1', name: 'read_content' })
    }
  })

  it('skips malformed JSON frames without dropping the rest', async () => {
    const frames = await collect(['data: {not json}\n\n', 'data: {"content":"ok"}\n\n'])
    expect(frames).toEqual([{ content: 'ok' }])
  })

  it('ignores comments, blank lines and non-data lines', async () => {
    const frames = await collect([': keep-alive\n\n', 'event: message\n\n', 'data: {"content":"x"}\n\n'])
    expect(frames).toEqual([{ content: 'x' }])
  })

  it('keeps the last frame when the stream ends without a trailing blank line', async () => {
    const frames = await collect(['data: {"content":"x"}\n\ndata: {"content":"tail"}'])
    expect(frames).toEqual([{ content: 'x' }, { content: 'tail' }])
  })

  it('resolves on an empty body', async () => {
    expect(await collect([])).toEqual([])
  })
})
