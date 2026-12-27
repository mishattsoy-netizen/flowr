'use client'

import { useEffect, useState } from 'react'
import { BookOpen, Calendar, FilePlus2, Globe, LayoutDashboard, Sparkles } from 'lucide-react'
import { vaultClient } from '@/data/vaultClient'
import { SandboxedFrame } from './SandboxedFrame'
import { useStore } from '@/data/store'
import { useChatStore } from '@/data/chatStore'
import { hydrateFromVault } from '@/data/vaultSync'
import { PAGE_PRESETS, pageIsEmpty, type PagePreset } from '@/lib/pages/presets'

const PRESET_ICONS: Record<PagePreset['id'], typeof Sparkles> = {
  dashboard: LayoutDashboard,
  calendar: Calendar,
  landing: Globe,
  study: BookOpen,
  blank: FilePlus2,
}

/**
 * Interactive page view (Visuals v2): loads `.page.html` from the vault and renders it in the
 * shared sandboxed frame with the page bridge. A freshly created (empty) page shows the split
 * workspace start state — dim hint + preset cards; picking one writes a consistent starter
 * template the agent can refine afterwards.
 */
export function PageView({ entityId, title }: { entityId: string; title?: string }) {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error'; error: string }
    | { status: 'ready'; code: string; title: string; version: string }
  >({ status: 'loading' })
  const [picking, setPicking] = useState<string | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)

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

  // Live refresh: when the agent updates this page (create_page/update_page), reload it in place.
  useEffect(() => {
    const onPageUpdated = (ev: Event) => {
      const id = (ev as CustomEvent<{ id?: string | null }>).detail?.id
      if (id && id !== entityId) return
      void vaultClient
        .getPage(entityId)
        .then((page) => setState({ status: 'ready', code: page.code, title: page.title, version: page.version }))
        .catch(() => {})
    }
    window.addEventListener('flowr:page-updated', onPageUpdated)
    return () => window.removeEventListener('flowr:page-updated', onPageUpdated)
  }, [entityId])

  const applyPreset = async (preset: PagePreset) => {
    if (state.status !== 'ready' || picking) return
    setPicking(preset.id)
    setPickError(null)
    try {
      const page = await vaultClient.updatePage(entityId, {
        code: preset.code,
        title: preset.title,
        baseVersion: state.version,
      })
      setState({ status: 'ready', code: page.code, title: page.title, version: page.version })
      void hydrateFromVault().catch(() => {})
    } catch (e) {
      setPickError(e instanceof Error ? e.message : String(e))
    } finally {
      setPicking(null)
    }
  }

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

  if (pageIsEmpty(state.code)) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-10">
        <div className="w-full max-w-[640px]">
          <div className="mb-6 flex flex-col items-center text-center">
            <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-[12px] bg-[color-mix(in_srgb,#ffc46b_16%,transparent)] text-[#ffc46b]">
              <Sparkles className="h-5 w-5" strokeWidth={2} />
            </span>
            <div className="text-[15px] font-medium text-[var(--bone-90)]">Ask the agent to create anything</div>
            <p className="mt-1.5 max-w-[44ch] text-[12.5px] leading-relaxed text-[var(--bone-60)]">
              Describe what you want — a dashboard, a calendar, a study page — or start from one of the templates below.
              The agent builds it right here and edits it on request.
            </p>
          </div>

          <div className="mb-3 flex items-center justify-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--bone-35)]">
            <span className="h-px w-8 bg-[var(--bone-10)]" />
            or start from a template
            <span className="h-px w-8 bg-[var(--bone-10)]" />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PAGE_PRESETS.map((preset) => {
              const Icon = PRESET_ICONS[preset.id]
              const busy = picking === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!!picking}
                  onClick={() => void applyPreset(preset)}
                  className="group flex items-start gap-3 rounded-[12px] border border-[var(--bone-10)] bg-[var(--surface-nested)] p-3 pr-4 text-left transition-colors duration-150 ease-out hover:bg-[var(--hover-bg)] disabled:opacity-60"
                  style={preset.id === 'blank' ? { gridColumn: '1 / -1' } : undefined}
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[color-mix(in_srgb,#ffc46b_14%,transparent)] text-[#ffc46b]">
                    {busy ? (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border border-current border-t-transparent" />
                    ) : (
                      <Icon className="h-4 w-4" strokeWidth={2} />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-[var(--bone-90)]">{preset.label}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--bone-60)]">{preset.description}</span>
                  </span>
                </button>
              )
            })}
          </div>
          {pickError ? <div className="mt-3 text-center text-[11.5px] text-danger">{pickError}</div> : null}
          <div className="mt-5 text-center text-[11px] text-[var(--bone-30)]">
            Tip: after choosing, just type follow-ups in the chat — the agent sees this page and edits it in place.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <SandboxedFrame
        key={`${state.version}-${state.code.length}`}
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
