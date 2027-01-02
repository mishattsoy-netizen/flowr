import { describe, expect, it } from 'vitest'
import { SessionBusyError, TurnSessionRegistry } from './sessions'

describe('TurnSessionRegistry', () => {
  it('enforces a single local slot and queues the next chat with an honest status', async () => {
    const reg = new TurnSessionRegistry()
    const s1 = reg.register({ chatId: 'k_a', turnId: 't1', kind: 'local' })
    const slot1 = await reg.acquire(s1)
    expect(slot1.granted).toBe(true)
    expect(reg.activeCount('local')).toBe(1)

    const s2 = reg.register({ chatId: 'k_b', turnId: 't2', kind: 'local' })
    const statuses: string[] = []
    let resolved = false
    const p2 = reg.acquire(s2, { onQueued: (l) => statuses.push(l) }).then((slot) => {
      resolved = true
      return slot
    })
    expect(statuses).toEqual(['Waiting for the active reply to finish…'])
    expect(s2.status).toBe('queued')
    expect(reg.queuedCount()).toBe(1)
    expect(resolved).toBe(false)

    slot1.release()
    const slot2 = await p2
    expect(slot2.granted).toBe(true)
    expect(slot2.queued).toBe(true)
    expect(reg.activeCount('local')).toBe(1)
    slot2.release()
    expect(reg.activeCount('local')).toBe(0)
  })

  it('allows cloud chats in parallel up to the cap and queues beyond it', async () => {
    const reg = new TurnSessionRegistry({ cloudCap: 2 })
    const a = reg.register({ chatId: 'k_1', turnId: 't1', kind: 'cloud' })
    const b = reg.register({ chatId: 'k_2', turnId: 't2', kind: 'cloud' })
    const sa = await reg.acquire(a)
    const sb = await reg.acquire(b)
    expect(sa.granted && sb.granted).toBe(true)
    expect(reg.activeCount('cloud')).toBe(2)
    const c = reg.register({ chatId: 'k_3', turnId: 't3', kind: 'cloud' })
    let cResolved = false
    const pc = reg.acquire(c, { onQueued: (l) => expect(l).toContain('available slot') }).then((s) => {
      cResolved = true
      return s
    })
    expect(reg.queuedCount()).toBe(1)
    expect(cResolved).toBe(false)
    sa.release()
    const sc = await pc
    expect(sc.granted).toBe(true)
    sc.release()
    sb.release()
  })

  it('stops only the targeted chat and aborting a queued turn resolves as not granted', async () => {
    const reg = new TurnSessionRegistry()
    const a = reg.register({ chatId: 'k_a', turnId: 't1', kind: 'local' })
    const slotA = await reg.acquire(a)
    const b = reg.register({ chatId: 'k_b', turnId: 't2', kind: 'local' })
    const pB = reg.acquire(b)
    const stopped = reg.stop({ chatId: 'k_b' })
    expect(stopped?.chatId).toBe('k_b')
    expect(a.abortController.signal.aborted).toBe(false)
    expect(b.abortController.signal.aborted).toBe(true)
    const slotB = await pB
    expect(slotB.granted).toBe(false)
    // stopping by turn id also works for temp/new chats with no chatId
    const temp = reg.register({ chatId: null, turnId: 'tmp-1', kind: 'cloud' })
    expect(reg.stop({ turnId: 'tmp-1' })?.turnId).toBe('tmp-1')
    expect(temp.abortController.signal.aborted).toBe(true)
    slotA.release()
  })

  it('rejects a second live turn for the same chat and releases cleanly on finish', async () => {
    const reg = new TurnSessionRegistry()
    const s = reg.register({ chatId: 'k_same', turnId: 't1', kind: 'cloud' })
    const slot = await reg.acquire(s)
    expect(() => reg.register({ chatId: 'k_same', turnId: 't2', kind: 'cloud' })).toThrow(SessionBusyError)
    slot.release()
    reg.finish(s, 'done')
    expect(() => reg.register({ chatId: 'k_same', turnId: 't2', kind: 'cloud' })).not.toThrow()
  })

  it('queues steer notes for a live session and drains them once', () => {
    const reg = new TurnSessionRegistry()
    const s = reg.register({ chatId: 'k_a', turnId: 't1', kind: 'cloud' })
    expect(reg.steer({ chatId: 'k_a' }, '  also check the tests  ')).toBe(true)
    expect(reg.steer({ turnId: 't1' }, 'and the README')).toBe(true)
    expect(reg.steer({ chatId: 'k_a' }, '   ')).toBe(false)
    expect(reg.drainSteer(s)).toEqual(['also check the tests', 'and the README'])
    expect(reg.drainSteer(s)).toEqual([])
    // Nothing live for this chat: the caller should send a normal message instead.
    expect(reg.steer({ chatId: 'k_zzz' }, 'hello')).toBe(false)
    // A stopped session cannot be steered any more.
    reg.stop({ chatId: 'k_a' })
    expect(reg.steer({ chatId: 'k_a' }, 'too late')).toBe(false)
  })
})
