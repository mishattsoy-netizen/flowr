import { describe, it, expect } from 'vitest'
import { ApprovalBridge } from './approvalBridge'
import { createApprovalHandler } from './approvalRoute'
import type { ApprovalRequest } from './engine'

const req = (id: string): ApprovalRequest => ({ id, command: 'git status', prefix: 'git status' })
const post = (payload: unknown) =>
  new Request('http://localhost/api/ai/chat/approval', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })

describe('ApprovalBridge', () => {
  it('resolves a pending request once', async () => {
    const b = new ApprovalBridge()
    const p = b.request(req('a'))
    expect(b.has('a')).toBe(true)
    expect(b.resolve('a', 'allow_once')).toBe(true)
    await expect(p).resolves.toBe('allow_once')
    expect(b.resolve('a', 'deny')).toBe(false)
    expect(b.pendingCount()).toBe(0)
  })

  it('resolves deny on abort signal', async () => {
    const b = new ApprovalBridge()
    const ctrl = new AbortController()
    const p = b.request(req('b'), ctrl.signal)
    ctrl.abort()
    await expect(p).resolves.toBe('deny')
    expect(b.pendingCount()).toBe(0)
  })

  it('already-aborted signal resolves deny immediately', async () => {
    const b = new ApprovalBridge()
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(b.request(req('c'), ctrl.signal)).resolves.toBe('deny')
    expect(b.pendingCount()).toBe(0)
  })

  it('denyAll only touches listed ids when given', async () => {
    const b = new ApprovalBridge()
    const p1 = b.request(req('x1'))
    const p2 = b.request(req('x2'))
    b.denyAll(['x1'])
    await expect(p1).resolves.toBe('deny')
    expect(b.has('x2')).toBe(true)
    b.denyAll()
    await expect(p2).resolves.toBe('deny')
    expect(b.pendingCount()).toBe(0)
  })
})

describe('POST /api/ai/chat/approval', () => {
  it('resolves a pending approval with a valid decision', async () => {
    const b = new ApprovalBridge()
    const POST = createApprovalHandler({ bridge: b })
    const p = b.request(req('id-1'), undefined, 'chat-1')
    const res = await POST(post({ id: 'id-1', chatId: 'chat-1', decision: 'allow_always' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, id: 'id-1', decision: 'allow_always' })
    await expect(p).resolves.toBe('allow_always')
  })

  it('400 on bad bodies, 404 on unknown ids', async () => {
    const b = new ApprovalBridge()
    const POST = createApprovalHandler({ bridge: b })
    expect((await POST(new Request('http://x', { method: 'POST', body: 'not json' }))).status).toBe(400)
    expect((await POST(post({ decision: 'deny' }))).status).toBe(400)
    expect((await POST(post({ id: 'x', decision: 'maybe' }))).status).toBe(400)
    expect((await POST(post({ id: 'x', decision: 'deny' }))).status).toBe(400) // chatId required
    expect((await POST(post({ id: 'missing', chatId: 'chat-1', decision: 'deny' }))).status).toBe(404)
  })

  it('refuses a decision from another chat (approval ownership, 5o.5)', async () => {
    const b = new ApprovalBridge()
    const POST = createApprovalHandler({ bridge: b })
    const p = b.request(req('id-own'), undefined, 'chat-a')
    const wrong = await POST(post({ id: 'id-own', chatId: 'chat-b', decision: 'allow_once' }))
    expect(wrong.status).toBe(404)
    expect(b.has('id-own')).toBe(true) // still waiting
    const right = await POST(post({ id: 'id-own', chatId: 'chat-a', decision: 'deny' }))
    expect(right.status).toBe(200)
    await expect(p).resolves.toBe('deny')
  })
})
