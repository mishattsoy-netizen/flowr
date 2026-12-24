import { describe, expect, it } from 'vitest'
import {
  buildHeaderOrder,
  chatHeaderKey,
  chatKeysFromHeaderOrder,
  docHeaderKey,
  docIdsFromHeaderOrder,
  moveHeaderKey,
  parseHeaderKey,
} from './headerTabs'

describe('header tab order (unified docs + chats)', () => {
  it('builds parsed keys', () => {
    expect(docHeaderKey('n1')).toBe('doc:n1')
    expect(chatHeaderKey('c1')).toBe('chat:c1')
    expect(parseHeaderKey('doc:n1')).toEqual({ kind: 'doc', id: 'n1' })
    expect(parseHeaderKey('chat:c1')).toEqual({ kind: 'chat', id: 'c1' })
    expect(parseHeaderKey('nope')).toBeNull()
  })

  it('appends unknown keys after stored order: docs first, then chats', () => {
    const stored = [chatHeaderKey('c2'), docHeaderKey('n2')]
    const order = buildHeaderOrder(stored, ['n1', 'n2', 'dashboard', 'n3'], ['c1', 'c2'])
    expect(order).toEqual(['chat:c2', 'doc:n2', 'doc:n1', 'doc:n3', 'chat:c1'])
  })

  it('prunes stale keys and duplicates', () => {
    const stored = ['doc:gone', 'chat:gone', 'doc:gone2', 'doc:n1', 'doc:n1']
    const order = buildHeaderOrder(stored, ['n1'], [])
    expect(order).toEqual(['doc:n1'])
  })

  it('appends chats after docs when stored is empty (legacy behaviour)', () => {
    const order = buildHeaderOrder([], ['n1', 'n2'], ['c1', 'c2'])
    expect(order).toEqual(['doc:n1', 'doc:n2', 'chat:c1', 'chat:c2'])
  })

  it('moves a key to another key position both ways', () => {
    const base = buildHeaderOrder([], ['a', 'b', 'c'], ['x'])
    expect(moveHeaderKey(base, 'doc:c', 'doc:a')).toEqual(['doc:c', 'doc:a', 'doc:b', 'chat:x'])
    expect(moveHeaderKey(base, 'doc:a', 'chat:x')).toEqual(['doc:b', 'doc:c', 'chat:x', 'doc:a'])
    expect(moveHeaderKey(base, 'doc:a', 'doc:a')).toEqual(base)
    expect(moveHeaderKey(base, 'doc:nope', 'doc:a')).toEqual(base)
  })

  it('derives relative doc and chat orders, preserving missing keys', () => {
    const order = ['chat:c2', 'doc:n2', 'chat:c1', 'doc:n1']
    expect(docIdsFromHeaderOrder(order, ['n1', 'n2'])).toEqual(['n2', 'n1'])
    expect(docIdsFromHeaderOrder(order, ['n1', 'n2', 'n3'])).toEqual(['n2', 'n1', 'n3'])
    expect(chatKeysFromHeaderOrder(order, ['c1', 'c2'])).toEqual(['c2', 'c1'])
  })
})
