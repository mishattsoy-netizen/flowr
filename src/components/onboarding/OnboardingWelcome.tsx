// src/components/onboarding/OnboardingWelcome.tsx
'use client'

import { useState } from 'react'

type Intent = 'notes' | 'tasks' | 'canvas'

const INTENT_OPTIONS: { id: Intent; label: string; desc: string }[] = [
  { id: 'notes', label: 'Notes & writing', desc: 'Long-form pages, journals, drafts' },
  { id: 'tasks', label: 'Tasks & planning', desc: 'Kanban, priorities, daily plan' },
  { id: 'canvas', label: 'Canvas & thinking', desc: 'Boards, connections, research' },
]

/**
 * One-time welcome screen shown right after a new account's default
 * workspace is created. The intent choice (notes/tasks/canvas) has no
 * functional effect today — it's just a warm, low-friction first moment
 * before the guided tour starts. See docs/superpowers/specs/2026-07-31-first-run-onboarding-design.md.
 */
export default function OnboardingWelcome({ onOpen, onSkip }: { onOpen: () => void; onSkip: () => void }) {
  const [selected, setSelected] = useState<Intent | null>(null)

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center"
      style={{ background: '#141413', color: '#eeeee8', letterSpacing: '0.04em', fontFamily: 'var(--font-sans)' }}
    >
      <div className="w-full max-w-[440px] flex flex-col items-center text-center px-6">
        <h1
          className="m-0"
          style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', fontWeight: 400, fontSize: 40, lineHeight: 1.1 }}
        >
          Welcome
        </h1>
        <p className="mt-4" style={{ fontSize: 15.5, lineHeight: 1.6, color: 'rgba(233,233,226,0.55)' }}>
          One question before we open your workspace — what will you use Flowr for first?
        </p>

        <div
          className="mt-8 w-full flex flex-col"
          style={{
            gap: 10,
            background: 'rgba(27,27,26,0.82)',
            border: '1px solid rgba(233,233,226,0.10)',
            borderRadius: 16,
            padding: 22,
          }}
        >
          {INTENT_OPTIONS.map(opt => (
            <button
              key={opt.id}
              onClick={() => setSelected(opt.id)}
              className="flex items-center gap-3 text-left rounded-[10px] transition-colors"
              style={{
                padding: '12px 14px',
                background: selected === opt.id ? 'rgba(42,120,214,0.10)' : '#141413',
                border: selected === opt.id ? '1px solid rgba(42,120,214,0.45)' : '1px solid rgba(233,233,226,0.10)',
              }}
            >
              <div className="flex-1 min-w-0">
                <div style={{ fontSize: 13, fontWeight: 500 }}>{opt.label}</div>
                <div style={{ fontSize: 11.5, color: 'rgba(233,233,226,0.45)', marginTop: 2 }}>{opt.desc}</div>
              </div>
              <span
                className="shrink-0 rounded-full flex items-center justify-center"
                style={{ width: 16, height: 16, border: `1.5px solid ${selected === opt.id ? '#2A78D6' : 'rgba(233,233,226,0.22)'}` }}
              >
                {selected === opt.id && <span className="rounded-full" style={{ width: 8, height: 8, background: '#2A78D6' }} />}
              </span>
            </button>
          ))}

          <button
            onClick={onOpen}
            className="mt-1 flex items-center justify-center gap-2 rounded-[10px]"
            style={{ background: '#2A78D6', color: '#fff', padding: '13px 0', fontSize: 14.5, fontWeight: 600 }}
          >
            Open my workspace
          </button>
          <p style={{ fontSize: 11.5, color: 'rgba(233,233,226,0.35)', textAlign: 'center', margin: 0 }}>
            You can change this any time in Settings.
          </p>
        </div>

        <button onClick={onSkip} className="mt-6" style={{ fontSize: 12.5, color: 'rgba(233,233,226,0.35)' }}>
          Skip for now
        </button>
      </div>
    </div>
  )
}
