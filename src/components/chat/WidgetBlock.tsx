'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, ExternalLink, Image as ImageIcon, Maximize2, MoreHorizontal, Save, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SandboxedFrame, useDesignTokens } from '@/components/pages/SandboxedFrame'
import { vaultClient } from '@/data/vaultClient'
import { hydrateFromVault } from '@/data/vaultSync'
import { useStore } from '@/data/store'
import type { UiWidget } from '@/data/chatStore'
import { WIDGET_WIDTH_PX, normalizeWidgetDisplay } from '@/lib/widgets/surface'
import { captureWidgetPng, downloadBlob } from '@/lib/widgets/capture'

function prettyTitle(raw: string): string {
  const t = (raw || 'visual').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.replace(/\b\w/g, (c) => c.toUpperCase())
}

function slug(raw: string): string {
  return (raw || 'widget').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'widget'
}

/** Wrap a widget fragment in the responsive Flowr page shell when saved as a page. */
function widgetAsPageHtml(title: string, code: string): string {
  if (/<html[\s>]/i.test(code)) return code
  const safeTitle = title.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] ?? c)
  return `<!DOCTYPE html>
<html lang="en" data-flowr-page="1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  html, body { margin: 0; padding: 0; background: transparent; }
  body { font-family: var(--font-sans, system-ui, -apple-system, "Segoe UI", sans-serif); color: var(--text-primary, #141414); }
  .flowr-page { max-width: 960px; margin: 0 auto; padding: 32px 24px 56px; }
  @media (max-width: 640px) { .flowr-page { padding: 20px 16px 40px; } }
</style>
</head>
<body>
<main class="flowr-page">
${code}
</main>
</body>
</html>`
}

/**
 * Inline chat widget block (Visuals v2): no forced header/box — the surface decides (framed card,
 * bare transparent diagram with zoom, fixed canvas). One hover/focus three-dot button top-right
 * opens the actions menu: Copy as image, Download PNG (+ transparent), Download HTML, Save as page,
 * Open as full page.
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
  const [menuOpen, setMenuOpen] = useState(false)
  const [busy, setBusy] = useState<'copy' | 'png' | 'png-clear' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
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

  const capture = async (mode: 'copy' | 'png' | 'png-clear') => {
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
        transparent: mode === 'png-clear',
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
        downloadBlob(blob, `${slug(widget.title)}${mode === 'png-clear' ? '-transparent' : ''}.png`)
      }
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Could not create the image')
    } finally {
      setBusy(null)
    }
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

  const startSave = () => {
    setMenuOpen(false)
    if (saving || saved) return
    setName(prettyTitle(widget.title))
    setNaming(true)
    setTimeout(() => {
      nameRef.current?.focus()
      nameRef.current?.select()
    }, 0)
  }

  const saveAsPage = async () => {
    const title = name.trim()
    if (!title || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      const page = await vaultClient.createPage({ title, code: widgetAsPageHtml(title, widget.code) })
      setSaved({ id: page.id, title: page.title })
      setNaming(false)
      await hydrateFromVault().catch(() => {})
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const openSaved = () => {
    if (!saved) return
    try {
      useStore.getState().addTab(saved.id)
      useStore.getState().setActiveEntityId(saved.id)
    } catch {
      /* ignore */
    }
  }

  const openAsFullPage = () => {
    setMenuOpen(false)
    if (!onSendPrompt) return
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
    onSendPrompt(brief.slice(0, 120_000))
  }

  const widthClass =
    display.width === 'compact' ? 'max-w-[380px]' : display.width === 'full' ? 'w-full' : 'max-w-[680px]'

  const item =
    'flex h-7 w-full items-center gap-2 rounded-[6px] px-2 text-left text-[12px] text-[var(--bone-85)] transition-colors hover:bg-[var(--bone-8)] disabled:opacity-40'

  return (
    <div className={cn('group/widget relative w-full', widthClass)}>
      <SandboxedFrame
        code={widget.code}
        title={widget.title}
        mode="widget"
        surface={display.surface}
        {...(display.height ? { fixedHeight: display.height } : {})}
        onSendPrompt={onSendPrompt}
      />

      <div ref={menuRef} className="absolute right-1.5 top-1.5 z-20">
        <button
          type="button"
          aria-label="Widget actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          className={cn(
            'flex h-[22px] w-[22px] items-center justify-center rounded-[6px] border border-[var(--bone-10)] bg-[var(--surface-nested)] text-[var(--bone-55)] transition-opacity duration-150 ease-out hover:text-[var(--bone-100)] focus-visible:opacity-100',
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

        {menuOpen ? (
          <div
            role="menu"
            className="absolute right-0 top-[26px] z-30 w-[208px] rounded-[10px] border border-[var(--bone-10)] bg-[var(--color-panel)] p-1"
          >
            <button type="button" role="menuitem" className={item} onClick={() => void capture('copy')}>
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--bone-50)]" strokeWidth={2} />
              Copy as image
            </button>
            <button type="button" role="menuitem" className={item} onClick={() => void capture('png')}>
              <Download className="h-3.5 w-3.5 shrink-0 text-[var(--bone-50)]" strokeWidth={2} />
              Download PNG
            </button>
            <button type="button" role="menuitem" className={item} onClick={() => void capture('png-clear')}>
              <Download className="h-3.5 w-3.5 shrink-0 text-[var(--bone-50)]" strokeWidth={2} />
              Download PNG (transparent)
            </button>
            <button type="button" role="menuitem" className={item} onClick={downloadHtml}>
              <Download className="h-3.5 w-3.5 shrink-0 text-[var(--bone-50)]" strokeWidth={2} />
              Download HTML
            </button>
            <div className="my-1 h-px bg-[var(--bone-8)]" />
            <button type="button" role="menuitem" className={item} onClick={startSave} disabled={saving}>
              <Save className="h-3.5 w-3.5 shrink-0 text-[var(--bone-50)]" strokeWidth={2} />
              {saved ? 'Saved as page' : 'Save as page'}
            </button>
            <button type="button" role="menuitem" className={item} onClick={openAsFullPage} disabled={!onSendPrompt}>
              <Maximize2 className="h-3.5 w-3.5 shrink-0 text-[var(--bone-50)]" strokeWidth={2} />
              Open as full page
            </button>
          </div>
        ) : null}
      </div>

      {naming ? (
        <div className="mt-1.5 flex items-center gap-1.5 rounded-[10px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-2 py-1.5">
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveAsPage()
              if (e.key === 'Escape') setNaming(false)
            }}
            placeholder="Page title"
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--bone-10)] bg-[var(--bone-5)] px-2 text-[12px] text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--bone-20)]"
          />
          <button
            type="button"
            onClick={() => void saveAsPage()}
            disabled={saving || !name.trim()}
            className="h-7 shrink-0 rounded-[6px] bg-[var(--brand-blue)] px-2.5 text-[11.5px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() => setNaming(false)}
            className="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] text-[var(--bone-55)] hover:bg-[var(--bone-8)] hover:text-[var(--bone-100)]"
            title="Cancel"
            aria-label="Cancel save"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      ) : null}

      {saved ? (
        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-[10px] border border-[var(--bone-10)] bg-[var(--bone-3)] px-3 py-1.5 text-[11.5px] text-[var(--bone-55)]">
          <span className="truncate">Saved as page “{saved.title}”</span>
          <button type="button" onClick={openSaved} className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--brand-blue)] hover:brightness-110">
            Open
            <ExternalLink className="h-3 w-3" strokeWidth={2} />
          </button>
        </div>
      ) : null}

      {notice ? <div className="mt-1.5 px-1 text-[11.5px] text-[var(--bone-55)]">{notice}</div> : null}
      {saveError ? <div className="mt-1.5 px-1 text-[11.5px] text-danger">{saveError}</div> : null}
    </div>
  )
}
