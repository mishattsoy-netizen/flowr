import { describe, expect, it, beforeEach } from 'vitest'
import { generateTaskId } from './store.helpers'
import { useStore } from './store'

describe('task draft ids', () => {
  it('generates vault-native t_ + 8 hex ids, unique across calls', () => {
    const ids = new Set(Array.from({ length: 50 }, () => generateTaskId()))
    expect(ids.size).toBe(50)
    for (const id of ids) expect(id).toMatch(/^t_[0-9a-f]{8}$/)
  })

  it('addTask is idempotent for an existing id (no duplicate task per keystroke)', () => {
    const store = useStore.getState()
    const before = store.tasks.length
    const id = generateTaskId()
    store.addTask({ id, title: 'Buy milk', completed: false } as never)
    store.addTask({ id, title: 'Buy milk and bread', completed: false } as never)
    const tasks = useStore.getState().tasks
    const mine = tasks.filter((t) => t.id === id)
    expect(mine).toHaveLength(1)
    expect(mine[0].title).toBe('Buy milk and bread')
    expect(tasks.length).toBe(before + 1)
    // cleanup
    useStore.getState().deleteTask(id)
  })
})
