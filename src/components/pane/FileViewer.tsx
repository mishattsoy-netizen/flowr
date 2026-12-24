'use client'

import { useEffect, useState } from 'react'
import { Code2, ExternalLink, File as FileIcon } from 'lucide-react'

interface FileInfo {
  name: string
  path: string
  kind: 'image' | 'pdf' | 'html' | 'audio' | 'video' | 'text' | 'unsupported'
  size: number
  mime: string
  inVault: boolean
  url: string
  text?: string
  truncated?: boolean
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`
}

async function openExternally(path: string, app: 'vscode' | 'default'): Promise<void> {
  try {
    await fetch('/api/files/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, app }),
    })
  } catch {
    /* best effort */
  }
}

/**
 * Read-only file viewer for the split pane (Slice 5m.7a): images, PDF, sandboxed HTML (no scripts),
 * audio/video and plain text/code. External files live under the allowed roots (vault + home).
 */
export function FileViewer({ path }: { path: string }) {
  const [state, setState] = useState<{ loading: boolean; info: FileInfo | null; error: string | null }>({
    loading: true,
    info: null,
    error: null,
  })

  useEffect(() => {
    let alive = true
    setState({ loading: true, info: null, error: null })
    void fetch(`/api/files/text?path=${encodeURIComponent(path)}`)
      .then(async (r) => ({ ok: r.ok, status: r.status, data: (await r.json().catch(() => null)) as (FileInfo & { error?: string }) | null }))
      .then(({ ok, data }) => {
        if (!alive) return
        if (ok && data && !('error' in data) ) setState({ loading: false, info: data, error: null })
        else setState({ loading: false, info: null, error: data?.error || 'Could not open this file.' })
      })
      .catch(() => {
        if (alive) setState({ loading: false, info: null, error: 'Could not open this file.' })
      })
    return () => {
      alive = false
    }
  }, [path])

  if (state.loading) {
    return <div className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-[var(--bone-35)]">Opening file…</div>
  }
  if (state.error || !state.info) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="text-[13.5px] text-[var(--bone-70)]">File not available</p>
        <p className="max-w-[420px] break-words text-[12.5px] text-[var(--bone-35)]">{state.error ?? path}</p>
      </div>
    )
  }
  const info = state.info
  const isTextish = info.kind === 'text'
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-[var(--bone-6)] px-3">
        <FileIcon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--bone-90)]" title={info.path}>
          {info.name}
        </span>
        <span className="shrink-0 text-[11.5px] text-[var(--bone-35)]">
          {formatSize(info.size)}
          {!info.inVault ? ' · outside vault' : ''}
        </span>
        {isTextish ? (
          <button
            type="button"
            onClick={() => void openExternally(path, 'vscode')}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
          >
            <Code2 className="h-3 w-3" strokeWidth={2} />
            VS Code
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void openExternally(path, 'default')}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
        >
          <ExternalLink className="h-3 w-3" strokeWidth={2} />
          Open
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {info.kind === 'image' ? (
          <div className="flex h-full w-full items-center justify-center overflow-auto p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={info.url} alt={info.name} className="max-h-full max-w-full object-contain" />
          </div>
        ) : info.kind === 'pdf' ? (
          <iframe src={info.url} title={info.name} className="h-full w-full border-0 bg-white" />
        ) : info.kind === 'html' ? (
          <iframe
            src={info.url}
            title={info.name}
            sandbox="allow-same-origin"
            className="h-full w-full border-0 bg-white"
          />
        ) : info.kind === 'audio' ? (
          <div className="flex h-full w-full items-center justify-center p-6">
            <audio controls src={info.url} className="w-full max-w-[460px]" />
          </div>
        ) : info.kind === 'video' ? (
          <div className="flex h-full w-full items-center justify-center overflow-auto bg-black p-2">
            <video controls src={info.url} className="max-h-full max-w-full" />
          </div>
        ) : info.kind === 'text' ? (
          <div className="h-full overflow-auto">
            <pre className="min-h-full whitespace-pre-wrap break-words px-4 py-3 font-mono text-[12.5px] leading-[1.6] text-[var(--bone-80)]">
              {info.text && info.text.length > 0 ? info.text : '(empty file)'}
              {info.truncated ? '\n\n… [truncated — file is too large to preview completely]' : ''}
            </pre>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center">
            <p className="text-[13.5px] text-[var(--bone-70)]">No preview for this file type</p>
            <p className="max-w-[320px] text-[12.5px] text-[var(--bone-35)]">Use “Open” to view it in its default app.</p>
          </div>
        )}
      </div>
    </div>
  )
}
