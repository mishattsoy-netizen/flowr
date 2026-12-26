import type { Entity } from './store.types'

/**
 * Update a workspace entity's title + description (max 500 chars).
 * Standalone so UI can call it without depending on a store action that may be
 * missing after HMR of a long-lived zustand persist instance.
 */
export function applyWorkspaceDescription(
  getEntities: () => Entity[],
  setEntities: (mapEntity: (e: Entity) => Entity) => void,
  id: string,
  title: string,
  description: string
): void {
  const trimmedTitle = title.trim()
  if (!trimmedTitle) return
  const desc = (description ?? '').slice(0, 500)
  const now = Date.now()

  setEntities(
    e =>
      e.id === id
        ? { ...e, title: trimmedTitle, description: desc, lastModified: now }
        : e
  )
}
