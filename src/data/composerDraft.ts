import { create } from 'zustand'

/**
 * Bridge for pasting a prompt into the chat composer from other UI (e.g. the pane's missing-file
 * "Ask agent" action): sets the draft text and focuses the input WITHOUT sending it.
 */
interface ComposerDraftState {
  draft: string | null
  /** Increments on every request so repeated identical drafts still apply. */
  seq: number
  requestDraft: (text: string) => void
  consumeDraft: () => void
}

export const useComposerDraft = create<ComposerDraftState>()((set) => ({
  draft: null,
  seq: 0,
  requestDraft: (text: string) => set((s) => ({ draft: text, seq: s.seq + 1 })),
  consumeDraft: () => set({ draft: null }),
}))
