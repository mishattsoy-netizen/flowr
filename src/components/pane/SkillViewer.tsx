'use client'

import { useEffect, useState } from 'react'
import { FileText, Wand2 } from 'lucide-react'
import { ChatMarkdown } from '@/components/chat/ChatMarkdown'

interface SkillDetail {
  name: string
  description: string
  dir: string
  path: string
  source: 'bundled' | 'user' | 'agent'
  bundle: string | null
  enabled: boolean
  files: string[]
  body: string
}

const SOURCE_LABEL: Record<SkillDetail['source'], string> = {
  bundled: 'Bundled',
  user: 'Yours',
  agent: 'By Flowr',
}

/** Read-only skill view for the split pane (Slice 5m.7a): meta header + rendered body + reference files. */
export function SkillViewer({ name }: { name: string }) {
  const [state, setState] = useState<{ loading: boolean; skill: SkillDetail | null; error: string | null }>({
    loading: true,
    skill: null,
    error: null,
  })

  useEffect(() => {
    let alive = true
    setState({ loading: true, skill: null, error: null })
    void fetch(`/api/vault/skills/${encodeURIComponent(name)}`)
      .then(async (r) => ({ ok: r.ok, data: (await r.json().catch(() => null)) as { skill?: SkillDetail; error?: string } | null }))
      .then(({ ok, data }) => {
        if (!alive) return
        if (ok && data?.skill) setState({ loading: false, skill: data.skill, error: null })
        else setState({ loading: false, skill: null, error: data?.error || `Skill not found: ${name}` })
      })
      .catch(() => {
        if (alive) setState({ loading: false, skill: null, error: 'Could not load this skill.' })
      })
    return () => {
      alive = false
    }
  }, [name])

  if (state.loading) {
    return <div className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-[var(--bone-35)]">Loading skill…</div>
  }
  if (state.error || !state.skill) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-6 text-center">
        <p className="text-[13.5px] text-[var(--bone-70)]">Skill not available</p>
        <p className="text-[12.5px] text-[var(--bone-35)]">{state.error ?? `Skill not found: ${name}`}</p>
      </div>
    )
  }
  const skill = state.skill
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[720px] px-5 py-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--bone-6)]">
            <Wand2 className="h-4 w-4 text-[var(--bone-70)]" strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[19px] font-semibold leading-tight text-[var(--bone-100)]">{skill.name}</h1>
            <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--bone-60)]">{skill.description}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
              <span className="rounded-[6px] bg-[var(--bone-6)] px-1.5 py-0.5 font-medium text-[var(--bone-70)]">
                {SOURCE_LABEL[skill.source] ?? skill.source}
              </span>
              {skill.bundle ? (
                <span className="rounded-[6px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[var(--bone-60)]">{skill.bundle}</span>
              ) : null}
              <span
                className={
                  skill.enabled
                    ? 'rounded-[6px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[var(--bone-60)]'
                    : 'rounded-[6px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[var(--bone-35)]'
                }
              >
                {skill.enabled ? 'Enabled' : 'Disabled'}
              </span>
              <span className="truncate font-mono text-[11.5px] text-[var(--bone-35)]" title={skill.path}>
                {skill.path}
              </span>
            </div>
          </div>
        </div>

        {skill.files.length > 0 ? (
          <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] text-[var(--bone-35)]">Reference files:</span>
            {skill.files.map((f) => (
              <span
                key={f}
                className="inline-flex max-w-full items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-1.5 py-0.5 text-[11.5px] text-[var(--bone-70)]"
              >
                <FileText className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span className="truncate">{f}</span>
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-4 border-t border-[var(--bone-6)] pt-4">
          <ChatMarkdown text={skill.body} />
        </div>
      </div>
    </div>
  )
}
