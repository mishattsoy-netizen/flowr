'use client'

import { useRef, useState } from 'react'
import { Check, Copy, Download, ExternalLink, LayoutDashboard, Save, X } from 'lucide-react'
import { SandboxedFrame } from '@/components/pages/SandboxedFrame'
import { vaultClient } from '@/data/vaultClient'
import { hydrateFromVault } from '@/data/vaultSync'
import { useStore } from '@/data/store'
import type { UiWidget } from '@/data/chatStore'

function prettyTitle(raw: string): string {
  const t = (raw || 'visual').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.replace(/\b\w/g, (c) => c.toUpperCase())
}

/**
 * Inline chat widget card: one unified app-styled card (header with title + 22px icon actions,
 * sandboxed visual below). Saves to a vault page, copies code or downloads HTML.
 */
export function WidgetBlock({ widget, onSendPrompt }: { widget: UiWidget; onSendPrompt?: (text: string) => void }) {
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(widget.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      /* clipboard blocked */
    }
  }

  const download = () => {
    try {
      const blob = new Blob([widget.code], { type: 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(widget.title || 'widget').replace(/[^\w.-]+/g, '-')}.html`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      /* ignore */
    }
  }

  const startSave = () => {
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
      const page = await vaultClient.createPage({ title, code: widget.code })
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

  const iconBtn =
    'inline-flex h-[22px] w-[22px] items-center justify-center rounded-[5px] text-[var(--bone-55)] transition-colors duration-150 ease-out hover:bg-[var(--bone-8)] hover:text-[var(--bone-100)] disabled:opacity-40'

  return (
    <div className="w-full max-w-[720px] overflow-hidden rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-nested)]">
      <div className="flex h-9 items-center justify-between gap-2 border-b border-[var(--bone-8)] pl-3 pr-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-[var(--bone-40)]" strokeWidth={2} aria-hidden />
          <span className="truncate text-[12.5px] font-medium leading-none text-[var(--bone-85)]">{prettyTitle(widget.title)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {saved ? (
            <button type="button" onClick={openSaved} className={iconBtn} title={`Open page “${saved.title}”`} aria-label="Open saved page">
              <ExternalLink className="h-4 w-4" strokeWidth={2} />
            </button>
          ) : (
            <button type="button" onClick={startSave} disabled={saving} className={iconBtn} title="Save as a page in the vault" aria-label="Save as page">
              {saving ? <span className="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" /> : <Save className="h-4 w-4" strokeWidth={2} />}
            </button>
          )}
          <button type="button" onClick={() => void copy()} className={iconBtn} title={copied ? 'Copied' : 'Copy code'} aria-label="Copy code">
            {copied ? <Check className="h-4 w-4" strokeWidth={2} /> : <Copy className="h-4 w-4" strokeWidth={2} />}
          </button>
          <button type="button" onClick={download} className={iconBtn} title="Download as HTML" aria-label="Download HTML">
            <Download className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      </div>

      {naming ? (
        <div className="flex items-center gap-1.5 border-b border-[var(--bone-8)] bg-[var(--bone-3)] px-2.5 py-1.5">
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveAsPage()
              if (e.key === 'Escape') setNaming(false)
            }}
            placeholder="Page title"
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--bone-10)] bg-[var(--surface-nested)] px-2 text-[12px] text-[var(--bone-90)] outline-none placeholder:text-[var(--bone-35)] focus:border-[var(--bone-20)]"
          />
          <button
            type="button"
            onClick={() => void saveAsPage()}
            disabled={saving || !name.trim()}
            className="h-7 shrink-0 rounded-[6px] bg-[var(--brand-blue)] px-2.5 text-[11.5px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" onClick={() => setNaming(false)} className={iconBtn} title="Cancel" aria-label="Cancel save">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      ) : null}

      {saved && !naming ? (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--bone-8)] bg-[var(--bone-3)] px-3 py-1.5 text-[11.5px] text-[var(--bone-55)]">
          <span className="truncate">Saved as page “{saved.title}”</span>
          <button type="button" onClick={openSaved} className="shrink-0 font-medium text-[var(--brand-blue)] hover:brightness-110">
            Open
          </button>
        </div>
      ) : null}

      <SandboxedFrame code={widget.code} title={widget.title} mode="widget" onSendPrompt={onSendPrompt} />

      {saveError ? <div className="border-t border-[var(--bone-8)] px-3 py-1.5 text-[11.5px] text-danger">{saveError}</div> : null}
    </div>
  )
}
