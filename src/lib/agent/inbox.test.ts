import { describe, expect, it } from 'vitest'
import { ApprovalBridge } from './approvalBridge'
import { buildInbox } from './inbox'
import { TurnSessionRegistry } from './sessions'

function request(id: string, command = 'echo hi') {
  return { id, command, prefix: command.split(' ')[0], description: 'Runs a test command' }
}

describe('buildInbox', () => {
  it('lists live sessions and maps pending approvals to their chat', async () => {
    const registry = new TurnSessionRegistry()
    const bridge = new ApprovalBridge()
    const session = registry.register({ chatId: 'k_abc', turnId: 't1', kind: 'local' })
    await registry.acquire(session)
    session.status = 'waiting_approval'
    session.approvalIds.add('ap1')
    // Keep the request pending (never resolved).
    void bridge.request(request('ap1'))
    void bridge.request(request('ap_orphan'))

    const inbox = buildInbox(registry, bridge)
    expect(inbox.sessions).toEqual([
      { chatId: 'k_abc', status: 'waiting_approval', kind: 'local', startedAt: session.startedAt },
    ])
    expect(inbox.approvals.map((a) => [a.id, a.chatId, a.command, a.prefix])).toEqual([
      ['ap1', 'k_abc', 'echo hi', 'echo'],
      ['ap_orphan', null, 'echo hi', 'echo'],
    ])
  })

  it('drops a finished session and a resolved approval', async () => {
    const registry = new TurnSessionRegistry()
    const bridge = new ApprovalBridge()
    const session = registry.register({ chatId: 'k_abc', turnId: 't1', kind: 'cloud' })
    void registry.acquire(session)
    session.approvalIds.add('ap1')
    void bridge.request(request('ap1'))

    expect(buildInbox(registry, bridge).approvals).toHaveLength(1)
    expect(bridge.resolve('ap1', 'allow_once')).toBe(true)
    registry.finish(session, 'done')

    const inbox = buildInbox(registry, bridge)
    expect(inbox.sessions).toEqual([])
    expect(inbox.approvals).toEqual([])
  })

  it('skips unsaved (chatId-less) sessions', () => {
    const registry = new TurnSessionRegistry()
    const bridge = new ApprovalBridge()
    const session = registry.register({ chatId: null, turnId: 't_tmp', kind: 'local' })
    void registry.acquire(session)
    expect(buildInbox(registry, bridge)).toEqual({ sessions: [], approvals: [], interrupted: [] })
  })
})
