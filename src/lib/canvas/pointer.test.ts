import { describe, expect, it } from 'vitest'
import { resolvePointerUpCoords } from './pointer'

describe('resolvePointerUpCoords', () => {
  it('uses the last pointermove position when a move happened (trackpad stale/zero pointerup)', () => {
    expect(resolvePointerUpCoords({ clientX: 0, clientY: 0 }, { x: 420, y: 310, moved: true })).toEqual({ x: 420, y: 310 })
    expect(resolvePointerUpCoords({ clientX: 10, clientY: 10 }, { x: 420, y: 310, moved: true })).toEqual({ x: 420, y: 310 })
  })
  it('falls back to the up event when no move happened (plain click)', () => {
    expect(resolvePointerUpCoords({ clientX: 100, clientY: 80 }, { x: 0, y: 0, moved: false })).toEqual({ x: 100, y: 80 })
  })
})
