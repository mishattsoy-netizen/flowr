'use client'

import { useEffect, useState } from 'react'
import { vaultClient } from '@/data/vaultClient'
import { SandboxedFrame } from './SandboxedFrame'
import { useStore } from '@/data/store'
import { useChatStore } from '@/data/chatStore'

/**
 * Interactive page view (Slice 5g.4): loads `.page.html` from the vault and renders it in the
 * shared sandboxed frame with the page bridge (storage + read-only vault reads).
 */
export function PageView({ entityId, title }: { entityId: string; title?: string }) {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error'; error: string }
    | { status: 'ready'; code: string; title: string; version: string }
  >({ status: 'loading' })

  useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    vaultClient
      .getPage(entityId)
      .then((page) => {
        if (alive) setState({ status: 'ready', code: page.code, title: page.title, version: page.version })
      })
      .catch((e) => {
        if (alive) setState({ status: 'error', error: e instanceof Error ? e.message : String(e) })
      })
    return () => {
      alive = false
    }
  }, [entityId])

  if (state.status === 'loading') {
    return (
      <div className="flex h-full flex-1 items-center justify-center text-[13px] text-[var(--bone-60)]">Loading page…</div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="flex h-full flex-1 items-center justify-center px-6 text-center text-[13px] text-[var(--bone-60)]">
        Page unavailable{title ? ` (${title})` : ''} — {state.error}
      </div>
    )
  }
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <SandboxedFrame
        code={state.code}
        title={state.title}
        mode="page"
        pageId={entityId}
        className="min-h-0 flex-1"
        onSendPrompt={(text) => {
          // Page buttons can ask the agent: open the chat view and send the prompt.
          try {
            useStore.getState().addTab('chat')
            useStore.getState().setActiveEntityId('chat', { keepTabs: true })
            void useChatStore.getState().send(text)
          } catch {
            /* ignore */
          }
        }}
      />
    </div>
  )
}

export default PageView
