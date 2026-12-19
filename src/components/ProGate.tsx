'use client'

import type { CSSProperties } from 'react'
import { useStore } from '@/data/store'

// The marketing site, not the app — this is the one place the app links out
// to it. Hardcoded because the app has no NEXT_PUBLIC_SITE_URL of its own.
export const PRICING_URL = 'https://flowr.website/pricing'



function LockBadge() {
  return (
    <span
      className="absolute -right-1 -bottom-1 flex h-[22px] w-[22px] items-center justify-center rounded-full"
      style={{ background: '#2A78D6', border: '2px solid var(--app-background)' }}
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
    </span>
  )
}

/**
 * Upsell shown to free-tier users on Pro surfaces (Chat, Brain).
 *
 * This is a nudge, not a security boundary — the server returns 403 for
 * free-tier callers regardless of what this component renders.
 */
export default function ProGate({
  headline,
  variant,
  onDismiss,
}: {
  headline: string
  variant: 'brain' | 'ai'
  onDismiss?: () => void
}) {
  const setActiveEntityId = useStore(state => state.setActiveEntityId)
  const openModal = useStore(state => state.openModal)

  // Default: leave the gated surface for Home. Overridden by callers that
  // are a dismissible overlay (e.g. BrainPanel passes its own onClose).
  const dismiss = onDismiss ?? (() => setActiveEntityId('dashboard'))

  return (
    <div className="flex flex-col h-full w-full items-center justify-center p-8">
      <div
        className="flex w-full max-w-[460px] flex-col items-center text-center"
        style={{
          background: 'var(--app-panel)',
          backdropFilter: 'blur(16px)',
          border: '1px solid var(--bone-10)',
          borderRadius: 32,
          padding: '44px 40px 36px',
          boxShadow: '0 24px 64px -12px var(--popup-shadow-color), 0 8px 24px -8px var(--popup-shadow-color)',
        }}
      >
        <div
          className="relative flex h-14 w-14 items-center justify-center rounded-full"
          style={{ background: 'var(--app-background)', border: '1px solid var(--bone-12)' }}
        >
          {variant === 'brain' ? (
            <img src="/Custom icons/brain.svg" alt="Brain" className="w-7 h-7 object-contain opacity-90" />
          ) : (
            <img src="/Main brand icons/Ai star.svg" alt="AI Star" className="w-7 h-7 object-contain opacity-90" />
          )}
          <LockBadge />
        </div>

        <h2
          className="mt-5"
          style={{ fontFamily: 'var(--font-display)', fontWeight: 400, letterSpacing: '-0.01em', fontSize: 32, lineHeight: 1.15, color: 'var(--bone-100)' }}
        >
          {headline}
        </h2>
        <p className="mt-3 max-w-[360px]" style={{ fontSize: 15, lineHeight: 1.6, color: 'var(--bone-60)' }}>
          Upgrade to bring Flowr AI and your Brain into your workspace — they think
          with your notes, tasks, and canvases.
        </p>

        <a
          href={PRICING_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-6 inline-flex items-center gap-2 rounded-[10px] transition-all hover:brightness-110 active:scale-[0.98]"
          style={{ background: '#2A78D6', color: '#fff', padding: '12px 20px', fontSize: 14, fontWeight: 600, boxShadow: '0 1px 0 rgba(255,255,255,0.18) inset' }}
        >
          See plans
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
        </a>

        <button onClick={dismiss} className="mt-4" style={{ fontSize: 12.5, color: 'var(--bone-50)' }}>
          Or{' '}
          <span style={{ color: 'var(--bone-80)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
            keep using the free plan
          </span>
        </button>
      </div>

      {variant === 'ai' && (
        <button 
          onClick={() => openModal({ kind: 'settings' })}
          className="mt-8 transition-opacity opacity-40 hover:opacity-100" 
          style={{ fontSize: 13, color: 'var(--bone-80)' }}
        >
          Hide this page from sidebar
        </button>
      )}
    </div>
  )
}
