'use client'

import { createContext, useContext, type ReactNode } from 'react'

/**
 * Which column/surface is rendering — used to scope per-surface UI memory (scroll positions) so
 * the same note open in the main column and in a split pane keeps two independent reading spots.
 */
export type SurfaceId = 'main' | 'left' | 'right'

const SurfaceContext = createContext<SurfaceId>('main')

export function SurfaceProvider({ id, children }: { id: SurfaceId; children: ReactNode }) {
  return <SurfaceContext.Provider value={id}>{children}</SurfaceContext.Provider>
}

export function useSurfaceId(): SurfaceId {
  return useContext(SurfaceContext)
}
