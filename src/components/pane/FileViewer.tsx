'use client'

import { useEffect, useRef, useState } from 'react'
import { usePopupLayer } from '@/components/ui/menu';
import { Check, ChevronDown, Code2, Copy, ExternalLink, File as FileIcon, FileX, FolderOpen, MessageSquare, Search } from 'lucide-react'
import { Portal } from '@/components/layout/Portal'
import { isCodeFile } from '@/lib/files/codeFile'
import type { PptxDoc } from '@/lib/files/pptxPreview'
import { usePaneStore } from '@/data/paneStore'
import { useComposerDraft } from '@/data/composerDraft'
import { useChatStore } from '@/data/chatStore'
import { useStore } from '@/data/store'
import { PdfPreview } from './PdfPreview'
import { PptxPreview } from './PptxPreview'

interface FileInfo {
  name: string
  path: string
  kind: 'image' | 'pdf' | 'html' | 'docx' | 'pptx' | 'audio' | 'video' | 'text' | 'unsupported'
  size: number
  mime: string
  inVault: boolean
  url: string
  text?: string
  truncated?: boolean
}

type OfficePreview =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; html?: string; pptx?: PptxDoc }
  | { state: 'error'; error: string }

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`
}

async function openExternally(path: string, app: 'vscode' | 'default' | 'folder'): Promise<void> {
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

/** Wrap the mammoth HTML fragment in a clean, script-free reading sheet for the sandboxed frame. */
function docxPreviewDocument(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    :root { color-scheme: light; }
    body { margin: 0 auto; max-width: 760px; padding: 36px 44px 56px; font-family: Georgia, "Times New Roman", serif; font-size: 15px; line-height: 1.65; color: #1f1f1e; background: #fff; }
    h1, h2, h3 { font-family: "Segoe UI", system-ui, sans-serif; line-height: 1.25; margin: 1.4em 0 0.5em; }
    h1 { font-size: 26px; } h2 { font-size: 21px; } h3 { font-size: 17px; }
    p { margin: 0.6em 0; }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 14px; }
    th, td { border: 1px solid #d9d7d2; padding: 6px 10px; text-align: left; vertical-align: top; }
    th { background: #f5f4f0; font-family: "Segoe UI", system-ui, sans-serif; }
    blockquote { margin: 1em 0; padding: 0.2em 0 0.2em 14px; border-left: 3px solid #d9d7d2; color: #55534e; }
    ul, ol { padding-left: 22px; } li { margin: 0.25em 0; }
    code { font-family: Consolas, monospace; font-size: 13px; background: #f5f4f0; padding: 1px 4px; border-radius: 3px; }
    img { max-width: 100%; }
  </style></head><body>${html}</body></html>`
}

/**
 * Read-only file viewer for the split pane: images, PDF, sandboxed HTML (no scripts), Word (.docx)
 * and PowerPoint (.pptx) previews, audio/video and plain text/code. Header: Copy for text files and
 * an "Open with" menu (default app / VS Code / show in folder / copy path).
 */
export function FileViewer({ path }: { path: string }) {
  const [state, setState] = useState<{ loading: boolean; info: FileInfo | null; error: string | null }>({
    loading: true,
    info: null,
    error: null,
  })
  const [office, setOffice] = useState<OfficePreview>({ state: 'idle' })
  const [copied, setCopied] = useState(false)
  const [tick, setTick] = useState(0)
  const lastPathRef = useRef(path)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  usePopupLayer(menu !== null, () => setMenu(null))
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let alive = true
    // Only a path change resets to the loading state; re-checks (tick) keep the current view until
    // the file answers again, so a missing file that comes back appears without a flicker.
    if (lastPathRef.current !== path) {
      lastPathRef.current = path
      setState({ loading: true, info: null, error: null })
      setOffice({ state: 'idle' })
      setCopied(false)
    }
    void fetch(`/api/files/text?path=${encodeURIComponent(path)}`)
      .then(async (r) => ({ ok: r.ok, status: r.status, data: (await r.json().catch(() => null)) as (FileInfo & { error?: string }) | null }))
      .then(({ ok, data }) => {
        if (!alive) return
        if (ok && data && !('error' in data)) setState({ loading: false, info: data, error: null })
        else setState({ loading: false, info: null, error: data?.error || 'Could not open this file.' })
      })
      .catch(() => {
        if (alive) setState({ loading: false, info: null, error: 'Could not open this file.' })
      })
    return () => {
      alive = false
    }
  }, [path, tick])

  // While the file is missing, re-check every 2.5s (and when the window regains focus): if the
  // agent or the user recreates the file, the pane recovers on its own.
  useEffect(() => {
    if (!state.error) return
    const id = setInterval(() => setTick((t) => t + 1), 2500)
    const onFocus = () => setTick((t) => t + 1)
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', onFocus)
    }
  }, [state.error])

  const kind = state.info?.kind
  useEffect(() => {
    if (kind !== 'docx' && kind !== 'pptx') return
    let alive = true
    setOffice({ state: 'loading' })
    const url = `/api/files/${kind}?path=${encodeURIComponent(path)}`
    void fetch(url)
      .then(async (r) => ({ ok: r.ok, data: (await r.json().catch(() => null)) as Record<string, unknown> | null }))
      .then(({ ok, data }) => {
        if (!alive) return
        if (ok && data && typeof data.error !== 'string') {
          if (kind === 'docx') setOffice({ state: 'ready', html: String(data.html ?? '') })
          else setOffice({ state: 'ready', pptx: data as unknown as PptxDoc })
        } else {
          setOffice({ state: 'error', error: String(data?.error ?? 'Could not preview this file.') })
        }
      })
      .catch(() => {
        if (alive) setOffice({ state: 'error', error: 'Could not preview this file.' })
      })
    return () => {
      alive = false
    }
  }, [kind, path])

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => {
      // Clicks inside the menu must reach the item's onClick — only an outside mousedown closes it.
      if (e.target instanceof Node) {
        if (menuButtonRef.current?.contains(e.target)) return
        if (menuRef.current?.contains(e.target)) return
      }
      setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', () => setMenu(null), { once: true })
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current)
    },
    [],
  )

  if (state.loading) {
    return <div className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-[var(--bone-35)]">Opening file…</div>
  }
  if (state.error || !state.info) {
    return <MissingFile path={path} onRecheck={() => setTick((t) => t + 1)} />
  }
  const info = state.info
  const isTextish = info.kind === 'text'

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(info.text ?? '')
      setCopied(true)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard blocked — no visual change */
    }
  }

  const openMenu = () => {
    const r = menuButtonRef.current?.getBoundingClientRect()
    if (!r) return
    setMenu({ x: Math.max(8, Math.min(r.right - 208, window.innerWidth - 216)), y: r.bottom + 6 })
  }

  const menuItem = (label: string, icon: React.ReactNode, action: () => void) => (
    <button
      type="button"
      className="flowr-menu-item flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12.5px]"
      onClick={() => {
        setMenu(null)
        action()
      }}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-[var(--bone-6)] px-3">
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
            onClick={() => void copyText()}
            title={copied ? 'Copied' : 'Copy file content'}
            aria-label="Copy file content"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bone-6)] text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
          >
            {copied ? <Check className="h-3 w-3" strokeWidth={2.2} /> : <Copy className="h-3 w-3" strokeWidth={2} />}
          </button>
        ) : null}
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => (menu ? setMenu(null) : openMenu())}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-[var(--bone-6)] px-2 text-[11.5px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
        >
          <ExternalLink className="h-3 w-3" strokeWidth={2} />
          Open with
          <ChevronDown className="h-3 w-3" strokeWidth={2} />
        </button>
      </div>

      {menu ? (
        <Portal>
          <div
            ref={menuRef}
            role="menu"
            data-popup-state="open"
            data-popup-motion="down-right"
            className="flowr-menu fixed z-[200] w-[208px]"
            style={{ left: menu.x, top: menu.y }}
          >
            {menuItem('Open in default app', <ExternalLink className="h-3 w-3" strokeWidth={2} />, () => void openExternally(path, 'default'))}
            {info.kind === 'text' && isCodeFile(info.name)
              ? menuItem('Open in VS Code', <Code2 className="h-3 w-3" strokeWidth={2} />, () => void openExternally(path, 'vscode'))
              : null}
            {menuItem('Show in folder', <FolderOpen className="h-3 w-3" strokeWidth={2} />, () => void openExternally(path, 'folder'))}
            {menuItem('Copy path', <Copy className="h-3 w-3" strokeWidth={2} />, () => {
              void navigator.clipboard.writeText(info.path).catch(() => {})
            })}
          </div>
        </Portal>
      ) : null}

      <div className="min-h-0 flex-1 overflow-hidden">
        {info.kind === 'image' ? (
          <div className="flex h-full w-full items-center justify-center overflow-auto p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={info.url} alt={info.name} className="max-h-full max-w-full object-contain" />
          </div>
        ) : info.kind === 'pdf' ? (
          <PdfPreview url={info.url} name={info.name} />
        ) : info.kind === 'html' ? (
          <iframe
            src={info.url}
            title={info.name}
            sandbox="allow-same-origin"
            className="h-full w-full border-0 bg-white"
          />
        ) : info.kind === 'docx' ? (
          office.state === 'ready' && office.html !== undefined ? (
            <iframe
              title={info.name}
              sandbox=""
              srcDoc={docxPreviewDocument(office.html)}
              className="h-full w-full border-0 bg-white"
            />
          ) : (
            <PreviewMessage
              loading={office.state === 'loading'}
              error={office.state === 'error' ? office.error : null}
              loadingText="Preparing Word preview…"
            />
          )
        ) : info.kind === 'pptx' ? (
          office.state === 'ready' && office.pptx ? (
            <PptxPreview doc={office.pptx} name={info.name} />
          ) : (
            <PreviewMessage
              loading={office.state === 'loading'}
              error={office.state === 'error' ? office.error : null}
              loadingText="Preparing slide preview…"
            />
          )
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
            <p className="max-w-[320px] text-[12.5px] text-[var(--bone-35)]">Use “Open with” to view it in another app.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function PreviewMessage({ loading, error, loadingText }: { loading: boolean; error: string | null; loadingText: string }) {
  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-[13px] text-[var(--bone-35)]">{loadingText}</div>
    )
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center">
      <p className="text-[13.5px] text-[var(--bone-70)]">Could not preview this file</p>
      <p className="max-w-[360px] break-words text-[12.5px] text-[var(--bone-35)]">
        {error || 'Use “Open with” to view it in another app.'}
      </p>
    </div>
  )
}


interface LocateResult {
  name: string
  dirExists: boolean
  matches: string[]
}

/** Friendly "file not found" state: locate a file with the same name, show the folder, or ask the agent. */
function MissingFile({ path, onRecheck }: { path: string; onRecheck: () => void }) {
  const [loc, setLoc] = useState<{ state: 'idle' | 'loading' | 'ready' | 'error'; result?: LocateResult; error?: string }>({
    state: 'idle',
  })
  const [folderState, setFolderState] = useState<'idle' | 'missing'>('idle')

  const locate = async () => {
    setLoc({ state: 'loading' })
    try {
      const r = await fetch(`/api/files/locate?path=${encodeURIComponent(path)}`)
      const j = (await r.json().catch(() => null)) as (LocateResult & { error?: string }) | null
      if (!r.ok || !j || j.error) throw new Error(j?.error || 'Could not search for this file.')
      setLoc({ state: 'ready', result: { name: j.name, dirExists: !!j.dirExists, matches: j.matches ?? [] } })
    } catch (err) {
      setLoc({ state: 'error', error: err instanceof Error ? err.message : 'Could not search for this file.' })
    }
  }

  const showFolder = async () => {
    setFolderState('idle')
    try {
      const r = await fetch('/api/files/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path, app: 'folder' }),
      })
      if (!r.ok) setFolderState('missing')
    } catch {
      setFolderState('missing')
    }
  }

  // Paste a ready prompt into the chat composer — the user reviews and sends it, nothing runs yet.
  const askAgent = () => {
    useStore.getState().setActiveEntityId('chat')
    useComposerDraft
      .getState()
      .requestDraft(
        `The file ${path} that was open in the side pane is missing. Search the vault and the allowed folders for it by name and tell me what you found — do NOT recreate, move or change anything until I confirm. If you find it, open it in the side pane again and tell me the path.`,
      )
  }

  const openMatch = (match: string) => {
    if (match === path) {
      onRecheck()
      return
    }
    usePaneStore.getState().openTarget({ kind: 'file', path: match, title: match.split('/').pop() }, { keep: true })
  }

  const chip =
    'inline-flex h-7 items-center gap-1.5 rounded-[7px] bg-[var(--bone-6)] px-2.5 text-[12px] font-medium text-[var(--bone-70)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]'

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto px-6 py-8">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-4 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bone-6)]">
          <FileX className="h-[22px] w-[22px] text-[var(--bone-30)]" strokeWidth={1.7} />
        </div>
        <div className="flex flex-col items-center gap-2">
          <p className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--bone-90)]">This file isn&apos;t here anymore</p>
          <p className="max-w-full break-all rounded-[5px] bg-[var(--bone-6)] px-[5.5px] py-[1.5px] font-mono text-[12.5px] font-normal leading-relaxed text-[var(--bone-70)] [box-decoration-break:clone]">
            {path}
          </p>
          <p className="max-w-[360px] text-[12.5px] leading-relaxed text-[var(--bone-35)]">
            It may have been moved, renamed or deleted — the tab is kept until you close it.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" className={chip} onClick={() => void locate()} disabled={loc.state === 'loading'}>
            <Search className="h-3 w-3" strokeWidth={2} />
            {loc.state === 'loading' ? 'Searching…' : 'Locate file'}
          </button>
          <button type="button" className={chip} onClick={() => void showFolder()}>
            <FolderOpen className="h-3 w-3" strokeWidth={2} />
            Show folder
          </button>
          <button type="button" className={chip} onClick={askAgent}>
            <MessageSquare className="h-3 w-3" strokeWidth={2} />
            Ask agent
          </button>
        </div>

        {folderState === 'missing' ? (
          <p className="text-[12px] text-[var(--bone-35)]">The folder is gone too.</p>
        ) : null}

        {loc.state === 'error' ? <p className="text-[12px] text-[var(--bone-45)]">{loc.error}</p> : null}
        {loc.state === 'ready' && loc.result ? (
          loc.result.matches.length > 0 ? (
            <div className="flex w-full flex-col items-stretch gap-0.5 rounded-[10px] bg-[var(--color-panel)] p-2 text-left">
              <span className="px-2 pb-1 pt-0.5 text-[11.5px] font-medium text-[var(--bone-40)]">
                Same file name found in the vault
              </span>
              {loc.result.matches.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => openMatch(m)}
                  className="flowr-menu-item flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left font-mono text-[11.5px] text-[var(--bone-70)] hover:bg-[var(--bone-8)] hover:text-[var(--bone-100)]"
                >
                  <FileIcon className="h-3 w-3 shrink-0 text-[var(--bone-35)]" strokeWidth={2} />
                  <span className="min-w-0 flex-1 truncate">{m}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-[var(--bone-40)]">
              No file named <span className="font-mono">{loc.result.name}</span> exists in the vault anymore.
            </p>
          )
        ) : null}
      </div>
    </div>
  )
}
