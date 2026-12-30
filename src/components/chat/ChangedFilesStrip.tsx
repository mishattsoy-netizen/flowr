'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, FileDiff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePaneStore } from '@/data/paneStore'
import type { UiToolCall } from '@/data/chatStore'
import { fileIconFor } from '@/lib/tabIcons'

/**
 * Changed-files strip shown under a finished reply, above the message action bar: the files the
 * agent wrote/edited in this turn (write_file / edit_file). Collapsed it shows the file count and
 * the summed +added / -removed diff; unfolded it lists each file with its name, directory, diff
 * stats and a button that opens the diff tab in the workspace pane (the 5m.8c diff viewer, which
 * compares the pre-edit snapshot with the current file).
 */

interface ChangedFile {
  /** Raw path argument used for fetching the diff. */
  path: string
  /** Display path from the diff API once loaded (falls back to the raw path). */
  display: string
  added: number | null
  removed: number | null
  loading: boolean
}

function baseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.pop() || p
}

function dirName(p: string): string {
  const norm = p.replace(/\\/g, '/')
  const idx = norm.lastIndexOf('/')
  return idx > 0 ? norm.slice(0, idx) : ''
}

/** Unique files the turn's successful write_file / edit_file calls touched, in order of appearance. */
function changedPaths(tools: UiToolCall[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of tools) {
    if (t.name !== 'write_file' && t.name !== 'edit_file') continue
    if (t.state !== 'ok') continue
    const args = (t.args && typeof t.args === 'object' ? t.args : {}) as { path?: unknown }
    const p = typeof args.path === 'string' ? args.path.trim() : ''
    if (!p) continue
    const key = p.replace(/\\/g, '/').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(p)
  }
  return out
}

export function ChangedFilesStrip({ tools }: { tools: UiToolCall[] }) {
  const paths = useMemo(() => changedPaths(tools), [tools])
  const pathsKey = paths.join('\n')
  const [open, setOpen] = useState(false)
  const [byPath, setByPath] = useState<Record<string, { display: string; added: number | null; removed: number | null; error?: boolean }>>({})

  useEffect(() => {
    if (!paths.length) return
    let alive = true
    const list = pathsKey ? pathsKey.split('\n') : []
    for (const p of list) {
      void fetch(`/api/files/diff?path=${encodeURIComponent(p)}`)
        .then(async (r) => ({ ok: r.ok, data: (await r.json().catch(() => null)) as { path?: string; stats?: { added: number; removed: number } | null } | null }))
        .then(({ ok, data }) => {
          if (!alive) return
          const display = ok && data && typeof data.path === 'string' ? data.path : p
          const stats = ok && data ? (data.stats ?? null) : null
          setByPath((m) => ({
            ...m,
            [p]: {
              display,
              added: stats ? stats.added : null,
              removed: stats ? stats.removed : null,
              ...(ok ? {} : { error: true }),
            },
          }))
        })
        .catch(() => {
          if (!alive) return
          setByPath((m) => ({ ...m, [p]: { display: p, added: null, removed: null, error: true } }))
        })
    }
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathsKey])

  if (!paths.length) return null

  const files: ChangedFile[] = paths.map((p) => {
    const f = byPath[p]
    return {
      path: p,
      display: f?.display ?? p,
      added: f?.added ?? null,
      removed: f?.removed ?? null,
      loading: !f,
    }
  })
  const allLoaded = files.every((f) => !f.loading)
  const totalAdded = files.reduce((n, f) => n + (f.added ?? 0), 0)
  const totalRemoved = files.reduce((n, f) => n + (f.removed ?? 0), 0)

  const openDiff = (f: ChangedFile) => {
    usePaneStore.getState().openTarget({ kind: 'diff', path: f.display, title: baseName(f.display) }, { keep: true })
  }

  return (
    <div className="flex max-w-full flex-col items-start">
      <div className="w-full max-w-[560px] overflow-hidden rounded-[10px] border border-[var(--bone-10)] bg-[var(--surface-card)]">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex h-9 w-full items-center gap-2 px-3 text-left transition-colors hover:bg-[var(--bone-3)]"
        >
          <FileDiff className="h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35" strokeWidth={2} />
          <span className="shrink-0 text-[12.5px] font-medium text-[var(--bone-70)]">
            {files.length} file{files.length === 1 ? '' : 's'} changed
          </span>
          <span className="flex min-w-0 shrink-0 items-center gap-1.5 text-[12px] tabular-nums leading-none">
            {allLoaded ? (
              <>
                <span className="text-emerald-400">+{totalAdded}</span>
                <span className="text-red-400">-{totalRemoved}</span>
              </>
            ) : (
              <span className="text-[var(--bone-35)]">…</span>
            )}
          </span>
          <span className="min-w-0 flex-1" />
          <ChevronRight
            className={cn('h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-35 transition-transform duration-200 ease-out', open && 'rotate-90')}
            strokeWidth={2}
          />
        </button>
        {open ? (
          <div className="border-t border-[var(--bone-6)]">
            {files.map((f) => {
              const name = baseName(f.display)
              const dir = dirName(f.display)
              const FileTypeIcon = fileIconFor(name)
              return (
                <div key={f.path} className="flex min-w-0 items-center gap-2 px-3 py-1.5">
                  <FileTypeIcon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-100)] opacity-60" strokeWidth={2} />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-[12.5px] font-medium text-[var(--bone-90)]">{name}</span>
                    {dir ? <span className="ml-1.5 font-mono text-[11.5px] text-[var(--bone-35)]">{dir}</span> : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] tabular-nums leading-none">
                    {f.loading ? (
                      <span className="text-[var(--bone-35)]">…</span>
                    ) : f.added === null && f.removed === null ? (
                      <span className="text-[var(--bone-35)]">no diff</span>
                    ) : (
                      <>
                        <span className="text-emerald-400">+{f.added ?? 0}</span>
                        <span className="text-red-400">-{f.removed ?? 0}</span>
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => openDiff(f)}
                    title="Open the diff in the workspace"
                    aria-label={`Review the diff for ${name} in the workspace`}
                    className="inline-flex h-[22px] shrink-0 items-center gap-[5px] rounded-[5px] bg-[var(--bone-6)] px-2 pt-[0.5px] text-[11px] font-medium leading-none text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
                  >
                    <FileDiff className="h-3 w-3" strokeWidth={2} />
                    Review
                  </button>
                </div>
              )
            })}
          </div>
        ) : null}
      </div>
    </div>
  )
}
