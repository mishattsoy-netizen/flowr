import { describe, it, expect } from 'vitest'
import { getAvailableSyncModes } from './syncModeOptions'

describe('getAvailableSyncModes', () => {
  it('desktop + paid tier: all three modes, in existing order', () => {
    expect(getAvailableSyncModes(true, true)).toEqual(['full-sync', 'local-only', 'cloud-only'])
  })

  it('desktop + free tier: only local-only', () => {
    expect(getAvailableSyncModes(true, false)).toEqual(['local-only'])
  })

  it('web + paid tier: full-sync and cloud-only, no local-only (existing web behavior)', () => {
    expect(getAvailableSyncModes(false, true)).toEqual(['full-sync', 'cloud-only'])
  })

  it('web + free tier: no modes at all', () => {
    expect(getAvailableSyncModes(false, false)).toEqual([])
  })
})
