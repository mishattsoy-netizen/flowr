import { describe, expect, it } from 'vitest'
import { createSteerHandler } from './chatReliabilityRoutes'
import { TurnSessionRegistry } from './sessions'

function post(body: unknown): Request {
  return new Request('http://localhost/api/ai/chat/steer', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /api/ai/chat/steer', () => {
  it('queues a note for the live turn and reports when nothing is running', async () => {
    const sessions = new TurnSessionRegistry()
    const s = sessions.register({ chatId: 'chat-1', turnId: 't1', kind: 'cloud' })
    const handler = createSteerHandler({ sessions })

    const okRes = await handler(post({ chatId: 'chat-1', text: '  focus on the parser first  ' }))
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({ ok: true, steered: true })
    expect(sessions.drainSteer(s)).toEqual(['focus on the parser first'])

    const noneRes = await handler(post({ chatId: 'chat-x', text: 'hi' }))
    expect(await noneRes.json()).toEqual({ ok: true, steered: false })

    expect((await handler(post({ chatId: 'chat-1' }))).status).toBe(400)
    expect((await handler(post({ text: 'no target' }))).status).toBe(400)
    expect((await handler(new Request('http://localhost/api/ai/chat/steer', { method: 'POST', body: 'not json' }))).status).toBe(400)
  })
})