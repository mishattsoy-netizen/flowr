'use client'

import { useEffect, useState } from 'react'
import { GitBranch } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/layout/Tooltip'

interface GitInfo {
  isRepo: boolean
  branch: string | null
  dirty: number
  repoRoot?: string
}

/**
 * Real Git indicator for the Code workspace header: branch name + uncommitted change count.
 * Renders nothing when there is no project or the folder is not a Git repository.
 */
export function ProjectGitBadge({ root, refreshKey }: { root: string | null; refreshKey?: number }) {
  const [info, setInfo] = useState<GitInfo | null>(null)

  useEffect(() => {
    if (!root) {
      setInfo(null)
      return
    }
    let cancelled = false
    setInfo(null)
    const load = async () => {
      try {
        const res = await fetch(`/api/workspace/git?root=${encodeURIComponent(root)}`, { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as GitInfo
        if (!cancelled) setInfo(data)
      } catch {
        /* not fatal — the badge just stays hidden */
      }
    }
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
    }
  }, [root, refreshKey])

  if (!root || !info?.isRepo) return null

  const branch = info.branch || 'detached'
  const dirty = info.dirty
  const dirtyLabel = dirty > 0 ? `${dirty} ${dirty === 1 ? 'change' : 'changes'}` : 'clean'
  const tip = `${info.repoRoot || root} · ${branch} · ${dirty === 0 ? 'working tree clean' : `${dirty} uncommitted ${dirty === 1 ? 'change' : 'changes'}`}`

  return (
    <Tooltip content={tip} delay={400}>
      <div
        aria-label={`Git repository ${branch}, ${dirtyLabel}`}
        className="inline-flex h-8 max-w-[320px] items-center gap-2 rounded-[8px] bg-[var(--bone-6)] px-3 font-mono text-[11px] text-[var(--bone-70)]"
      >
        <GitBranch className="h-3.5 w-3.5 shrink-0 opacity-60" strokeWidth={2} />
        <span className="truncate">{branch}</span>
        <span className="shrink-0 opacity-35">·</span>
        <span className={cn('shrink-0', dirty > 0 ? 'text-[var(--bone-90)]' : 'opacity-55')}>{dirtyLabel}</span>
      </div>
    </Tooltip>
  )
}
