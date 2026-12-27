'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Check, Download, Image as ImageIcon, Maximize2, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SandboxedFrame, useDesignTokens } from '@/components/pages/SandboxedFrame'
import type { UiWidget } from '@/data/chatStore'
import { useChatStore } from '@/data/chatStore'
import { WIDGET_WIDTH_PX, normalizeWidgetDisplay } from '@/lib/widgets/surface'
import { captureWidgetPng, downloadBlob } from '@/lib/widgets/capture'

function prettyTitle(raw: string): string {
  const t = (raw || 'visual').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.replace(/\b\w/g, (c) => c.toUpperCase())
}

function slug(raw: string): string {
  return (raw || 'widget').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'widget'
}

/**
 * Inline chat widget block (Visuals v2): no forced header/box — the surface decides (framed card,
 * bare transparent diagram with zoom, fixed canvas). One hover/focus three-dot button top-right
 * opens the app-styled actions menu: Copy as image · Download PNG · Download HTML · Build as page.
 * "Build as page" runs as a hidden prompt (no giant HTML user bubble); the agent rebuilds the widget
 * with create_page and opens the page.
 */
export function WidgetBlock({ widget, onSendPrompt }: { widget: UiWidget; onSendPrompt?: (text: string) => void }) {
  const display = useMemo(
    () =>
      normalizeWidgetDisplay({
        surface: widget.surface,
        width: widget.width,
        height: widget.height,
        code: widget.code,
      }),
    [widget.surface, widget.width, widget.height, widget.code],
  )
  const tokensCss = useDesignTokens()
  const isDark = useMemo(() => {
    try {
      const html = document.documentElement
      const theme = html.getAttribute('data-theme') || html.className
      if (/dark/i.test(theme)) return true
      if (/light/i.test(theme)) return false
      const m = getComputedStyle(document.body).backgroundColor.match(/\d+(?:\.\d+)?/g)
      if (m && m.length >= 3) {
        const [r, g, b] = m.map(Number)
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5
      }
    } catch {
      /* default light */
    }
    return false
  }, [])
  // Bare surfaces have no container/background → their PNG is naturally transparent; framed/canvas
  // widgets already draw a card, so their PNG keeps the app surface colour.
  const transparent = display.surface === 'bare'
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null)
  const [busy, setBusy] = useState<'copy' | 'png' | 'build' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [resetNonce, setResetNonce] = useState(0)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const flash = (msg: string) => {
    setNotice(msg)
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 2600)
  }

  const toggleMenu = () => {
    if (menuOpen) {
      setMenuOpen(false)
      return
    }
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const W = 196
    const left = Math.max(8, Math.min(window.innerWidth - W - 8, r.right - W))
    const top = Math.min(window.innerHeight - 150, r.bottom + 6)
    setMenuPos({ left, top })
    setMenuOpen(true)
  }

  const capture = async (mode: 'copy' | 'png') => {
    if (busy) return
    setBusy(mode)
    setMenuOpen(false)
    try {
      const blob = await captureWidgetPng({
        code: widget.code,
        surface: display.surface,
        width: WIDGET_WIDTH_PX[display.width],
        dark: isDark,
        tokensCss,
        transparent,
        ...(display.height ? { fixedHeight: display.height } : {}),
      })
      if (mode === 'copy') {
        const CI = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem
        if (navigator.clipboard?.write && CI) {
          await navigator.clipboard.write([new CI({ 'image/png': blob })])
          setCopied(true)
          flash('Image copied to clipboard')
          setTimeout(() => setCopied(false), 1400)
        } else {
          downloadBlob(blob, `${slug(widget.title)}.png`)
        }
      } else {
        downloadBlob(blob, `${slug(widget.title)}.png`)
      }
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Could not create the image')
    } finally {
      setBusy(null)
    }
  }

  const resetState = async () => {
    setMenuOpen(false)
    try {
      await fetch(`/api/vault/widgets/${encodeURIComponent(widget.id)}/state`, { method: 'DELETE' })
    } catch {
      /* ignore */
    }
    setResetNonce((n) => n + 1)
    flash('Widget state reset')
  }

  const downloadHtml = () => {
    setMenuOpen(false)
    try {
      const blob = new Blob([widget.code], { type: 'text/html;charset=utf-8' })
      downloadBlob(blob, `${slug(widget.title)}.html`)
    } catch {
      /* ignore */
    }
  }

  const buildAsPage = () => {
    setMenuOpen(false)
    if (busy) return
    setBusy('build')
    // Sent as a hidden turn: the model gets the widget code + page brief, the chat shows no huge HTML bubble.
    const brief = [
      `Turn this chat widget into a full interactive page: call create_page with a responsive Flowr page shell (centered, max-width 960px, padding 24px, follows the app theme), keep the same content and polish it for narrow split panes and wide windows. Open the new page in split view when done.`,
      ``,
      `Widget title: ${prettyTitle(widget.title)}`,
      `Surface: ${display.surface}`,
      ``,
      '```html',
      widget.code,
      '```',
    ].join('\n')
    try {
      void useChatStore.getState().send(brief.slice(0, 120_000), { hideUser: true })
      flash('Building a page from this widget with the agent…')
    } catch {
      flash('Could not start the page build.')
    } finally {
      setTimeout(() => setBusy((b) => (b === 'build' ? null : b)), 4000)
    }
  }

  const widthClass =
    display.width === 'compact' ? 'max-w-[380px]' : display.width === 'full' ? 'w-full' : 'max-w-[680px]'

  return (
    <div className={cn('group/widget relative my-5 w-full', widthClass)}>
      <SandboxedFrame
        key={`${widget.id}-${resetNonce}`}
        code={widget.code}
        title={widget.title}
        mode="widget"
        widgetId={widget.id}
        surface={display.surface}
        {...(display.height ? { fixedHeight: display.height } : {})}
        onSendPrompt={onSendPrompt}
      />

      <button
        ref={btnRef}
        type="button"
        aria-label="Widget actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={toggleMenu}
        className={cn(
          'absolute right-1.5 top-1.5 z-20 flex h-[22px] w-[22px] items-center justify-center rounded-[6px] bg-transparent text-[var(--bone-60)] transition-opacity duration-150 ease-out hover:bg-[var(--bone-10)]/60 hover:text-[var(--bone-90)] focus-visible:opacity-100',
          menuOpen || busy ? 'opacity-100' : 'opacity-0 group-hover/widget:opacity-100',
        )}
      >
        {busy ? (
          <span className="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" />
        ) : copied ? (
          <Check className="h-4 w-4" strokeWidth={2} />
        ) : (
          <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
        )}
      </button>

      {menuOpen && menuPos && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              data-popup-state="open"
              data-popup-motion="down-right"
              className="flowr-menu fixed z-[9999] w-[196px] [-webkit-app-region:no-drag]"
              style={{ left: menuPos.left, top: menuPos.top, '--popup-origin': 'top right' } as CSSProperties}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button type="button" role="menuitem" className="flowr-menu-item" onClick={() => void capture('copy')}>
                <ImageIcon className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="min-w-0 flex-1 truncate">Copy as image</span>
              </button>
              <button type="button" role="menuitem" className="flowr-menu-item" onClick={() => void capture('png')}>
                <Download className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="min-w-0 flex-1 truncate">Download PNG</span>
              </button>
              <button type="button" role="menuitem" className="flowr-menu-item" onClick={downloadHtml}>
                <Download className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="min-w-0 flex-1 truncate">Download HTML</span>
              </button>
              {display.surface !== 'bare' ? (
                <button type="button" role="menuitem" className="flowr-menu-item" onClick={() => void resetState()}>
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>
                    <span className="h-2.5 w-2.5 rounded-full border border-current" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">Reset state</span>
                </button>
              ) : null}
              <button type="button" role="menuitem" className="flowr-menu-item" onClick={buildAsPage}>
                <Maximize2 className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="min-w-0 flex-1 truncate">Build as page</span>
              </button>
            </div>,
            document.body,
          )
        : null}

      {notice ? <div className="mt-1.5 px-1 text-[11.5px] text-[var(--bone-60)]">{notice}</div> : null}
    </div>
  )
}
