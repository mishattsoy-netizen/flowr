'use client'

import { useEffect, useMemo, useState } from 'react'
import { File as FileIcon, FileDiff } from 'lucide-react'
import { diffLines } from '@/lib/files/lineDiff'
import { usePaneStore } from '@/data/paneStore'

interface DiffInfo {
  path: string
  before: string | null
  after: string
  created: boolean
  snapshotAt: number | null
  truncated?: boolean
  stats: { added: number; removed: number } | null
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p
}

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

/**
 * Diff tab (Slice 5m.8c): the file's content before the agent's last write/edit (pre-edit snapshot)
 * vs now — unified rows with old/new line numbers, green additions, red deletions, gaps for
 * unchanged runs. Read-only; "Open file" switches to the file viewer tab.
 */
export function DiffViewer({ path }: { path: string }) {
  const [state, setState] = useState<{ loading: boolean; info: DiffInfo | null; error: string | null }>({
    loading: true,
    info: null,
    error: null,
  })

  useEffect(() => {
    let alive = true
    setState({ loading: true, info: null, error: null })
    void fetch(`/api/files/diff?path=${encodeURIComponent(path)}`)
      .then(async (r) => ({ ok: r.ok, data: (await r.json().catch(() => null)) as (DiffInfo & { error?: string }) | null }))
      .then(({ ok, data }) => {
        if (!alive) return
        if (ok && data && !('error' in data)) setState({ loading: false, info: data, error: null })
        else setState({ loading: false, info: null, error: data?.error || 'Could not load the diff.' })
      })
      .catch(() => {
        if (alive) setState({ loading: false, info: null, error: 'Could not load the diff.' })
      })
    return () => {
      alive = false
    }
  }, [path])

  const rows = useMemo(() => {
    const info = state.info
    if (!info || info.before === null) return []
    return diffLines(info.before, info.after)
  }, [state.info])

  if (state.loading) {
    return <div className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-[var(--bone-35)]">Loading diff…</div>
  }
  if (state.error || !state.info) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="text-[13.5px] text-[var(--bone-70)]">Diff not available</p>
        <p className="max-w-[420px] break-words text-[12.5px] text-[var(--bone-35)]">{state.error ?? path}</p>
      </div>
    )
  }
  const info = state.info
  const changed = rows.some((r) => r.type === 'add' || r.type === 'del')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-[var(--bone-6)] px-3">
        <FileDiff className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
        <span className="min-w-0 truncate text-[13px] font-medium text-[var(--bone-90)]" title={info.path}>
          {baseName(info.path)}
        </span>
        <span className="shrink-0 text-[11.5px] text-[var(--bone-35)]">
          {info.created ? 'new file' : info.snapshotAt ? `before edit · ${timeAgo(info.snapshotAt)}` : 'diff'}
        </span>
        <span className="min-w-0 flex-1" />
        {info.stats ? (
          <span className="shrink-0 whitespace-nowrap text-[12px] tabular-nums">
            {info.stats.added ? <span className="text-emerald-400">+{info.stats.added}</span> : null}
            {info.stats.added && info.stats.removed ? ' ' : null}
            {info.stats.removed ? <span className="text-red-400">−{info.stats.removed}</span> : null}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => usePaneStore.getState().openTarget({ kind: 'file', path: info.path, title: baseName(info.path) }, { keep: true })}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
        >
          <FileIcon className="h-3 w-3" strokeWidth={2} />
          Open file
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-[var(--bone-2)]">
        {info.before === null ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center">
            <p className="text-[13.5px] text-[var(--bone-70)]">No earlier version recorded</p>
            <p className="max-w-[360px] text-[12.5px] text-[var(--bone-35)]">
              This file has not been written or edited by the agent yet — the diff appears after the next edit.
            </p>
          </div>
        ) : !changed ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-[var(--bone-40)]">
            No changes since the last snapshot.
          </div>
        ) : (
          <div className="min-w-max py-1 font-mono text-[12px] leading-[19px]">
            {rows.map((row, i) => {
              if (row.type === 'gap') {
                return (
                  <div key={i} className="bg-[var(--bone-3)] px-3 py-1 text-[11px] text-[var(--bone-30)]">
                    … {row.count} unchanged {row.count === 1 ? 'line' : 'lines'}
                  </div>
                )
              }
              const isAdd = row.type === 'add'
              const isDel = row.type === 'del'
              return (
                <div
                  key={i}
                  className={
                    isAdd
                      ? 'bg-emerald-500/10'
                      : isDel
                        ? 'bg-red-500/10'
                        : undefined
                  }
                >
                  <span className="inline-block w-[3.6rem] select-none pr-1.5 text-right text-[11px] tabular-nums text-[var(--bone-25)]">
                    {'oldNo' in row ? row.oldNo : ''}
                  </span>
                  <span className="inline-block w-[3.6rem] select-none pr-2 text-right text-[11px] tabular-nums text-[var(--bone-25)]">
                    {'newNo' in row ? row.newNo : ''}
                  </span>
                  <span
                    className={
                      'inline-block w-4 select-none ' + (isAdd ? 'text-emerald-400' : isDel ? 'text-red-400' : 'text-[var(--bone-20)]')
                    }
                  >
                    {isAdd ? '+' : isDel ? '−' : ' '}
                  </span>
                  <span
                    className={
                      isAdd
                        ? 'whitespace-pre text-[var(--bone-90)]'
                        : isDel
                          ? 'whitespace-pre text-[var(--bone-55)]'
                          : 'whitespace-pre text-[var(--bone-50)]'
                    }
                  >
                    {row.text || ' '}
                  </span>
                </div>
              )
            })}
          </div>
        )}
        {info.truncated ? (
          <div className="border-t border-[var(--bone-6)] px-3 py-2 text-[11.5px] text-[var(--bone-35)]">
            Large file — the diff shows the first {Math.round(300_000 / 1000)}k characters only.
          </div>
        ) : null}
      </div>
    </div>
  )
}
