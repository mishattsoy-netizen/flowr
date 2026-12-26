'use client'

import { useState } from 'react'
import { Check, Copy, Download, Save } from 'lucide-react'
import { SandboxedFrame } from '@/components/pages/SandboxedFrame'
import { vaultClient } from '@/data/vaultClient'
import { hydrateFromVault } from '@/data/vaultSync'
import { useStore } from '@/data/store'
import type { UiWidget } from '@/data/chatStore'

/**
 * Inline chat widget card (Slice 5g.3): sandboxed render + toolbar
 * (Save as page, Copy code, Download HTML). Fallback is handled by SandboxedFrame.
 */
export function WidgetBlock({ widget, onSendPrompt }: { widget: UiWidget; onSendPrompt?: (text: string) => void }) {
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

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

  const saveAsPage = async () => {
    if (saving || saved) return
    const suggested = (widget.title || 'widget').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    const title = window.prompt('Save widget as page — title:', suggested)
    if (!title || !title.trim()) return
    setSaving(true)
    setSaveError(null)
    try {
      const page = await vaultClient.createPage({ title: title.trim(), code: widget.code })
      setSaved({ id: page.id, title: page.title })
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

  const btn =
    'inline-flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:opacity-50'

  return (
    <div className="group/widget flex w-full max-w-[720px] flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11.5px] font-medium tracking-wide text-[var(--bone-60)]">
          {widget.title.replace(/_/g, ' ')}
        </span>
        <div className="flex items-center gap-0.5">
          {saved ? (
            <button type="button" onClick={openSaved} className={btn} title={`Open page “${saved.title}”`}>
              <Check className="h-3 w-3" strokeWidth={2} />
              Open page
            </button>
          ) : (
            <button type="button" onClick={() => void saveAsPage()} disabled={saving} className={btn} title="Save as a page in the vault">
              <Save className="h-3 w-3" strokeWidth={2} />
              {saving ? 'Saving…' : 'Save as page'}
            </button>
          )}
          <button type="button" onClick={() => void copy()} className={btn} title="Copy code">
            {copied ? <Check className="h-3 w-3" strokeWidth={2} /> : <Copy className="h-3 w-3" strokeWidth={2} />}
            {copied ? 'Copied' : 'Copy code'}
          </button>
          <button type="button" onClick={download} className={btn} title="Download as HTML">
            <Download className="h-3 w-3" strokeWidth={2} />
            Download
          </button>
        </div>
      </div>
      <SandboxedFrame code={widget.code} title={widget.title} mode="widget" onSendPrompt={onSendPrompt} />
      {saveError ? <div className="text-[11.5px] text-danger">{saveError}</div> : null}
    </div>
  )
}
