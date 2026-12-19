// src/lib/syncModeOptions.ts
//
// Which sync modes a user may select, given platform and tier. Pulled out
// of SpacePage.tsx's render so the decision logic is unit-testable without
// a DOM (this repo has no jsdom/React Testing Library).

export type SyncModeId = 'full-sync' | 'local-only' | 'cloud-only'

export function getAvailableSyncModes(desktop: boolean, canSync: boolean): SyncModeId[] {
  if (desktop) {
    return canSync ? ['full-sync', 'local-only', 'cloud-only'] : ['local-only']
  }
  return canSync ? ['full-sync', 'cloud-only'] : []
}
