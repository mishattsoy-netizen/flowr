'use client'

import { create } from 'zustand'

/**
 * Chat tab that the user just switched to while its transcript is still loading from disk.
 * The header highlights this tab immediately (same instant active-state switch as note tabs)
 * while the chat store keeps showing the previous transcript until openChat swaps it in.
 */
interface ChatSwitchStore {
  pendingActiveId: string | null
  setPendingActiveId: (id: string | null) => void
}

export const useChatSwitchStore = create<ChatSwitchStore>()((set) => ({
  pendingActiveId: null,
  setPendingActiveId: (id) => set({ pendingActiveId: id }),
}))
